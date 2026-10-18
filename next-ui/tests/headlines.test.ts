import { describe, expect, it, vi } from "vitest";

import { V2_SHEET_NOTE, latestV2Sheet, loadHeadlines, parseV2Sheet } from "@/lib/server/headlines";
import type { RawResponse, UpstreamFetch } from "@/lib/server/upstream";
import { formatOffsetMs } from "@/lib/timecode";

const ID = "3f2b1c9e-8a7d-4e6f-9b1a-2c3d4e5f6a7b";

function fetcher(routes: Record<string, RawResponse>) {
  const fn = vi.fn(async (path: string) => {
    const hit = Object.entries(routes).find(([suffix]) => path.endsWith(suffix));
    if (!hit) throw new Error(`unexpected ${path}`);
    return hit[1];
  });
  return fn as unknown as UpstreamFetch & typeof fn;
}

describe("formatOffsetMs", () => {
  it("matches the server's M:SS / H:MM:SS format", () => {
    expect(formatOffsetMs(0)).toBe("0:00");
    expect(formatOffsetMs(742_900)).toBe("12:22");
    expect(formatOffsetMs(3_725_000)).toBe("1:02:05");
    expect(formatOffsetMs(null)).toBeNull();
    expect(formatOffsetMs(-1)).toBeNull();
  });
});

describe("loadHeadlines", () => {
  it("uses headline-board items verbatim, including the preformatted timecode", async () => {
    const f = fetcher({
      "/headline-board": {
        status: 200,
        body: JSON.stringify({
          candidates: [
            { rank: 1, headline: "Actor reveals why he walked away", approx_start_time: "12:42", heat_band: "red", score_signals_display: ["Direct Quote"], needs_verification: true, quote: "I had to leave", fact_statement: null },
            { rank: 2, headline: "Second story", approx_start_time: "30:00 – 33:00", heat_band: "blue", score_signals_display: [], needs_verification: false, quote: "Quote unavailable" },
            { rank: 3, headline: "  ", approx_start_time: null },
          ],
        }),
      },
    });
    const res = await loadHeadlines(ID, "tok", f);
    expect(res.source).toBe("headline-board");
    expect(res.headlines.map((h) => [h.rank, h.headline, h.timecode])).toEqual([
      [1, "Actor reveals why he walked away", "12:42"],
      [2, "Second story", "30:00 – 33:00"],
    ]);
    expect(res.headlines[0].needsVerification).toBe(true);
    expect(res.headlines[1].quote).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("falls back to headline-candidates only when the board route is absent", async () => {
    const f = fetcher({
      "/headline-board": { status: 404, body: "404 page not found\n" },
      "/headline-candidates": {
        status: 200,
        body: JSON.stringify([
          { id: "c1", headline_text: "Generated but pending", status: "pending", timestamp_start_ms: 1_281_000, speaker_name: "Host" },
          { id: "c2", headline_text: null, angle_headline: "Angle text", status: "pending" },
          { id: "c3", headline_text: null, angle_headline: null, status: "pending" },
        ]),
      },
    });
    const res = await loadHeadlines(ID, "tok", f);
    expect(res.source).toBe("headline-candidates");
    expect(res.sourceNote).toMatch(/no headline-board route/);
    expect(res.headlines.map((h) => [h.headline, h.timecode, h.status])).toEqual([
      ["Generated but pending", "21:21", "pending"],
      ["Angle text", null, "pending"],
    ]);
  });

  it("does not fall back when the episode itself is not found", async () => {
    const f = fetcher({ "/headline-board": { status: 404, body: '{"error":"Episode not found"}' } });
    await expect(loadHeadlines(ID, "tok", f)).rejects.toMatchObject({ status: 404, message: "Episode not found" });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("surfaces 403 and 500 as errors, never as an empty headline list", async () => {
    await expect(loadHeadlines(ID, "tok", fetcher({ "/headline-board": { status: 403, body: '{"code":"ERR_FORBIDDEN","message":"admin access required"}' } }))).rejects.toMatchObject({ status: 403 });
    await expect(loadHeadlines(ID, "tok", fetcher({ "/headline-board": { status: 500, body: "" } }))).rejects.toMatchObject({ status: 500, message: "Internal server error" });
  });

  it("rejects malformed ids before calling the API", async () => {
    const f = fetcher({});
    await expect(loadHeadlines("../users", "tok", f)).rejects.toMatchObject({ status: 400 });
    expect(f).not.toHaveBeenCalled();
  });
});

// Body shape copied from real sent v2 sheets (Writer Zero build_newsroom_email);
// the headline lines here are made up. Recipient values are placeholders, never addresses.
const SHEET_BODY = [
  "Podcast: Therapuss",
  "Episode: Session 148: Daisy Edgar-Jones",
  "",
  "8:50 \u2014 Daisy Edgar-Jones Dreamed of a Regency Role",
  "11:57 \u2014 Daisy Edgar-Jones Woke Up in an Ambulance",
  "1:16:17 \u2014 Daisy Edgar-Jones Names Her Dream Role",
  "",
].join("\n");
const RECIPIENT_SENTINEL = "RECIPIENT-SENTINEL-DO-NOT-FORWARD";

function notification(over: Record<string, unknown> = {}) {
  return {
    id: "n1",
    episode_id: ID,
    channel: "ses",
    recipient: RECIPIENT_SENTINEL,
    subject: "Streamwatch \u2014 Therapuss \u2014 Session 148: Daisy Edgar-Jones",
    body: SHEET_BODY,
    status: "sent",
    sent_at: "2026-10-15T02:05:06Z",
    error_message: null,
    created_at: "2026-10-15T02:02:38Z",
    ...over,
  };
}

// Only the board and notifications routes exist: any other call (such as an
// episode lookup) makes the fetcher throw.
function v2Routes(notifications: unknown): Record<string, RawResponse> {
  return {
    "/headline-board": { status: 200, body: JSON.stringify({ candidates: [] }) },
    "/notifications": { status: 200, body: JSON.stringify(notifications) },
  };
}

describe("parseV2Sheet", () => {
  it("reads every headline line with its real anchor and skips the header", () => {
    const items = parseV2Sheet(SHEET_BODY)!;
    expect(items.map((h) => [h.timecode, h.headline])).toEqual([
      ["8:50", "Daisy Edgar-Jones Dreamed of a Regency Role"],
      ["11:57", "Daisy Edgar-Jones Woke Up in an Ambulance"],
      ["1:16:17", "Daisy Edgar-Jones Names Her Dream Role"],
    ]);
    for (const h of items) {
      expect([h.rank, h.heatBand, h.needsVerification, h.quote, h.factStatement, h.status]).toEqual([null, null, null, null, null, null]);
      expect(h.signals).toEqual([]);
    }
  });

  it("keeps an unanchored headline without inventing a timecode, and accepts CRLF", () => {
    const items = parseV2Sheet("Podcast: Show\r\nEpisode: Ep\r\n\r\n2:05 \u2014 First\r\nNo anchor here\r\n")!;
    expect(items.map((h) => [h.timecode, h.headline])).toEqual([
      ["2:05", "First"],
      [null, "No anchor here"],
    ]);
  });

  it("returns an empty list for a sheet with no headline lines", () => {
    expect(parseV2Sheet("Podcast: Show\nEpisode: Ep\n\n")).toEqual([]);
  });

  it("rejects bodies that are not in the sheet format", () => {
    expect(parseV2Sheet("[delivery reserved]")).toBeNull();
    expect(parseV2Sheet("Hello\n\n8:50 \u2014 Something")).toBeNull();
    expect(parseV2Sheet("")).toBeNull();
  });
});

describe("latestV2Sheet", () => {
  it("picks the newest sent SES sheet and ignores reservations, failures and other mail", () => {
    const pick = latestV2Sheet([
      notification({ id: "old", sent_at: "2026-10-14T00:00:00Z" }),
      notification({ id: "new", sent_at: "2026-10-15T03:00:00Z" }),
      notification({ id: "reserved", subject: "[delivery reserved]", body: "[delivery reserved]", status: "failed", sent_at: null }),
      notification({ id: "slack", channel: "slack", sent_at: "2026-10-16T00:00:00Z" }),
      notification({ id: "legacy", subject: "AI Watch Feed: Podcast alert", sent_at: "2026-10-16T00:00:00Z" }),
      notification({ id: "other-episode", episode_id: "aaaaaaaa-8a7d-4e6f-9b1a-2c3d4e5f6a7b", sent_at: "2026-10-16T00:00:00Z" }),
    ] as never, ID);
    expect((pick as { id?: string })?.id).toBe("new");
  });
});

describe("loadHeadlines v2 delivered sheet", () => {
  it("returns the delivered v2 headlines when the legacy paths are empty", async () => {
    const f = fetcher(v2Routes([notification()]));
    const res = await loadHeadlines(ID, "tok", f);
    expect(res.source).toBe("v2-delivered-sheet");
    expect(res.sourceNote).toBe(V2_SHEET_NOTE);
    expect(res.headlines).toHaveLength(3);
    expect((f.mock.calls as unknown as [string, { token?: string }][]).every(([, req]) => req.token === "tok")).toBe(true);
  });

  it("never serializes recipient, message ids or the raw notification", async () => {
    const res = await loadHeadlines(ID, "tok", fetcher(v2Routes([notification({ provider_message_id: "MSG-SENTINEL" })])));
    const json = JSON.stringify(res);
    expect(json).not.toContain(RECIPIENT_SENTINEL);
    expect(json).not.toContain("MSG-SENTINEL");
    expect(json).not.toMatch(/recipient|subject|"body"|notification_id|"n1"/);
    expect(Object.keys(res).sort()).toEqual(["episodeId", "headlines", "source", "sourceNote"]);
    expect(Object.keys(res.headlines[0]).sort()).toEqual(
      // WO-346 added the explicit scored / origin / evidenceStatus markers; still an allowlist.
      ["evidenceStatus", "factStatement", "headline", "heatBand", "key", "needsVerification", "origin", "quote", "rank", "scored", "sensitivity", "signals", "speaker", "status", "timecode"],
    );
  });

  it("regression: finds the sheet without ingest_owner, which the deployed episode route never returns", async () => {
    // Deployed GET /podcast-episodes/{id} omits ingest_owner; the old gate required it and
    // returned the empty legacy result for every v2 episode. No episode lookup is made now.
    const f = fetcher(v2Routes([notification()]));
    const res = await loadHeadlines(ID, "tok", f);
    expect(res.source).toBe("v2-delivered-sheet");
    expect(res.headlines.map((h) => h.timecode)).toEqual(["8:50", "11:57", "1:16:17"]);
    expect(f.mock.calls.map(([p]) => String(p).split("/").pop())).toEqual(["headline-board", "notifications"]);
  });

  it("stays a genuine zero when there is no sent sheet for the episode", async () => {
    const res = await loadHeadlines(ID, "tok", fetcher(v2Routes([notification({ status: "failed", subject: "[delivery reserved]", body: "[delivery reserved]" })])));
    expect(res).toMatchObject({ source: "headline-board", sourceNote: null, headlines: [] });
  });

  it("ignores a sheet that belongs to a different episode", async () => {
    const res = await loadHeadlines(ID, "tok", fetcher(v2Routes([notification({ episode_id: "aaaaaaaa-8a7d-4e6f-9b1a-2c3d4e5f6a7b" })])));
    expect(res).toMatchObject({ source: "headline-board", headlines: [] });
  });

  it("surfaces an unavailable notifications route as an error, not zero", async () => {
    const routes = v2Routes([]);
    routes["/notifications"] = { status: 500, body: "" };
    await expect(loadHeadlines(ID, "tok", fetcher(routes))).rejects.toMatchObject({ status: 500 });
    routes["/notifications"] = { status: 403, body: '{"message":"admin access required"}' };
    await expect(loadHeadlines(ID, "tok", fetcher(routes))).rejects.toMatchObject({ status: 403 });
  });

  it("surfaces a malformed sent sheet as a data format error, not zero", async () => {
    const f = fetcher(v2Routes([notification({ body: "unexpected body" })]));
    await expect(loadHeadlines(ID, "tok", f)).rejects.toMatchObject({ status: 502, kind: "upstream" });
  });

  it("never reads legacy AI Watch Feed alerts as v2 headlines", async () => {
    const legacyAlert = notification({ subject: "AI Watch Feed: Show - Episode", body: "<html>alert</html>", channel: "ses" });
    const res = await loadHeadlines(ID, "tok", fetcher(v2Routes([legacyAlert, { ...legacyAlert, channel: "slack" }])));
    expect(res).toMatchObject({ source: "headline-board", sourceNote: null, headlines: [] });
  });

  it("does not look up v2 data when the legacy path already has headlines", async () => {
    const routes = v2Routes([notification()]);
    routes["/headline-board"] = { status: 200, body: JSON.stringify({ candidates: [{ rank: 1, headline: "Legacy headline" }] }) };
    const f = fetcher(routes);
    const res = await loadHeadlines(ID, "tok", f);
    expect(res.source).toBe("headline-board");
    expect(f).toHaveBeenCalledTimes(1);
  });
});
