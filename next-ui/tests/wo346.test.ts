import { describe, expect, it, vi } from "vitest";

import { V2_SHEET_NOTE, V2_STRUCTURED_NOTE, fromBoard, fromCandidates, loadHeadlines, parseV2Sheet, structuredNote } from "@/lib/server/headlines";
import type { RawResponse, UpstreamFetch } from "@/lib/server/upstream";
import { formatClock } from "@/lib/timecode";

// WO-346 / LSW-PODCAST-V2-HEADLINE-PERSIST-001: structured Podcast v2 rows take precedence,
// the delivered-sheet fallback stays, the two are never combined, unscored is explicit and
// real timecodes and stored evidence survive.

const ID = "3f2b1c9e-8a7d-4e6f-9b1a-2c3d4e5f6a7b";

function fetcher(routes: Record<string, RawResponse>) {
  const fn = vi.fn(async (path: string) => {
    const hit = Object.entries(routes).find(([suffix]) => path.endsWith(suffix));
    if (!hit) throw new Error(`unexpected ${path}`);
    return hit[1];
  });
  return fn as unknown as UpstreamFetch & typeof fn;
}

const v2Candidate = {
  id: "7c1d0a2e-0000-5000-8000-000000000001",
  episode_id: ID,
  headline_text: "Guest reveals the deal fell apart",
  status: "pending",
  timecode_start: "00:06:54",
  timecode_end: "00:07:02",
  origin: "podcast_v2",
  evidence_quote: "the deal fell apart",
  evidence_status: "available",
  provenance: { candidate_id: "c-01", grounding_source: "quote", timecode_source: "word_anchor" },
  created_at: "2026-10-17T14:02:49Z",
};

const recoveredCandidate = {
  ...v2Candidate,
  id: "7c1d0a2e-0000-5000-8000-000000000002",
  headline_text: "Host admits the show nearly ended",
  timecode_start: "01:02:03",
  timecode_end: null,
  evidence_quote: null,
  evidence_status: "unavailable",
};

describe("formatClock", () => {
  it("renders stored HH:MM:SS as the sheet's M:SS / H:MM:SS and never guesses", () => {
    expect(formatClock("00:06:54")).toBe("6:54");
    expect(formatClock("01:02:03")).toBe("1:02:03");
    expect(formatClock("00:00:00")).toBe("0:00");
    expect(formatClock("6:54")).toBeNull(); // only the stored HH:MM:SS form is accepted
    expect(formatClock("00:75:00")).toBeNull();
    expect(formatClock("")).toBeNull();
    expect(formatClock(null)).toBeNull();
    expect(formatClock(undefined)).toBeNull();
  });
});

describe("fromCandidates with WO-346 structured rows", () => {
  it("keeps the delivered timecode and stored evidence, and reports unscored explicitly", () => {
    const [a, b] = fromCandidates([v2Candidate, recoveredCandidate]);
    expect(a.timecode).toBe("6:54");
    expect(a.quote).toBe("the deal fell apart");
    expect(a.scored).toBe(false);
    expect(a.heatBand).toBeNull();
    expect(a.origin).toBe("podcast_v2");
    expect(a.evidenceStatus).toBe("available");
    expect(a.status).toBe("pending");
    expect(b.timecode).toBe("1:02:03");
    expect(b.quote).toBeNull(); // nothing invented for a recovered row
    expect(b.evidenceStatus).toBe("unavailable");
  });

  it("leaves legacy candidates on their fact offset, fact quote and frozen band", () => {
    const [h] = fromCandidates([
      { id: "c1", headline_text: "Legacy", status: "pending", timestamp_start_ms: 1_281_000, supporting_quote: "fact quote", heat_band: "RED" },
    ]);
    expect(h.timecode).toBe("21:21");
    expect(h.quote).toBe("fact quote");
    expect(h.heatBand).toBe("red");
    expect(h.scored).toBe(true);
    expect(h.origin).toBeNull();
  });

  it("marks a legacy candidate with no band or percentile as unscored", () => {
    const [h] = fromCandidates([{ id: "c2", headline_text: "Cold row", status: "pending" }]);
    expect(h.scored).toBe(false);
    expect(h.timecode).toBeNull();
  });
});

describe("fromBoard with WO-346 fields", () => {
  it("treats a null heat_score as unscored and falls back to the delivered timecode", () => {
    const [v2, legacy, old] = fromBoard([
      { rank: 1, headline: "V2 row", heat_score: null, heat_band: "blue", approx_start_time: null, timecode_start: "00:06:54", origin: "podcast_v2", evidence_status: "available", quote: "Quote unavailable" },
      { rank: 2, headline: "Legacy row", heat_score: 0.42, heat_band: "red", approx_start_time: "21:21" },
      { rank: 3, headline: "Older API row", heat_band: "blue", approx_start_time: "3:00" },
    ]);
    expect(v2.scored).toBe(false);
    expect(v2.timecode).toBe("6:54");
    expect(v2.origin).toBe("podcast_v2");
    expect(v2.quote).toBeNull();
    expect(legacy.scored).toBe(true);
    expect(legacy.timecode).toBe("21:21");
    expect(old.scored).toBe(false); // no number arrived
    expect(old.origin).toBeNull();
  });
});

describe("structuredNote", () => {
  it("labels an all-v2 set and leaves mixed or legacy sets on the default", () => {
    const v2 = fromCandidates([v2Candidate]);
    const legacy = fromCandidates([{ id: "c1", headline_text: "Legacy", status: "pending" }]);
    expect(structuredNote(v2, "default")).toBe(V2_STRUCTURED_NOTE);
    expect(structuredNote([...v2, ...legacy], "default")).toBe("default");
    expect(structuredNote(legacy, null)).toBeNull();
    expect(structuredNote([], "default")).toBe("default");
    expect(V2_STRUCTURED_NOTE).toMatch(/Unscored/);
    expect(V2_STRUCTURED_NOTE).not.toBe(V2_SHEET_NOTE);
  });
});

describe("loadHeadlines precedence (WO-346)", () => {
  const SHEET_BODY = ["Podcast: Stage A Show", "Episode: Stage A Episode", "", "6:54 — Guest reveals the deal fell apart", "1:02:03 — Host admits the show nearly ended", ""].join("\n");
  const notification = {
    id: "n1",
    episode_id: ID,
    channel: "ses",
    recipient: "RECIPIENT-SENTINEL",
    subject: "Streamwatch — Stage A Show — Stage A Episode",
    body: SHEET_BODY,
    status: "sent",
    sent_at: "2026-10-17T14:02:49Z",
    created_at: "2026-10-17T14:01:58Z",
  };

  it("uses structured v2 candidates and never consults the delivered sheet", async () => {
    const f = fetcher({
      "/headline-board": { status: 404, body: "404 page not found\n" },
      "/headline-candidates": { status: 200, body: JSON.stringify([v2Candidate, recoveredCandidate]) },
      "/notifications": { status: 200, body: JSON.stringify([notification]) },
    });
    const res = await loadHeadlines(ID, "tok", f);
    expect(res.source).toBe("headline-candidates");
    expect(res.sourceNote).toBe(V2_STRUCTURED_NOTE);
    expect(res.headlines.map((h) => [h.headline, h.timecode, h.scored])).toEqual([
      ["Guest reveals the deal fell apart", "6:54", false],
      ["Host admits the show nearly ended", "1:02:03", false],
    ]);
    expect(f.mock.calls.some(([path]) => String(path).endsWith("/notifications"))).toBe(false);
    expect(JSON.stringify(res)).not.toContain("RECIPIENT-SENTINEL");
  });

  it("uses the structured board when it carries the v2 rows", async () => {
    const f = fetcher({
      "/headline-board": {
        status: 200,
        body: JSON.stringify({ candidates: [{ rank: 1, headline: "Guest reveals the deal fell apart", heat_score: null, heat_band: "blue", timecode_start: "00:06:54", origin: "podcast_v2", evidence_status: "available" }] }),
      },
      "/notifications": { status: 200, body: JSON.stringify([notification]) },
    });
    const res = await loadHeadlines(ID, "tok", f);
    expect(res.source).toBe("headline-board");
    expect(res.sourceNote).toBe(V2_STRUCTURED_NOTE);
    expect(res.headlines).toHaveLength(1);
    expect(res.headlines[0].timecode).toBe("6:54");
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("falls back to the delivered sheet only when no structured row exists, with the same headlines", async () => {
    const f = fetcher({
      "/headline-board": { status: 200, body: JSON.stringify({ candidates: [] }) },
      "/notifications": { status: 200, body: JSON.stringify([notification]) },
    });
    const res = await loadHeadlines(ID, "tok", f);
    expect(res.source).toBe("v2-delivered-sheet");
    expect(res.sourceNote).toBe(V2_SHEET_NOTE);
    expect(res.headlines.map((h) => [h.headline, h.timecode, h.scored, h.origin, h.evidenceStatus])).toEqual([
      ["Guest reveals the deal fell apart", "6:54", false, "podcast_v2", "unavailable"],
      ["Host admits the show nearly ended", "1:02:03", false, "podcast_v2", "unavailable"],
    ]);
    // the structured rows and the sheet describe the same delivered headlines; one source, never both
    const structured = fromCandidates([v2Candidate, recoveredCandidate]).map((h) => [h.headline, h.timecode]);
    expect(res.headlines.map((h) => [h.headline, h.timecode])).toEqual(structured);
  });

  it("parseV2Sheet rows are explicitly unscored v2 items", () => {
    const items = parseV2Sheet(SHEET_BODY)!;
    expect(items.every((h) => h.scored === false && h.origin === "podcast_v2")).toBe(true);
  });
});
