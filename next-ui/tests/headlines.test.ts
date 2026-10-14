import { describe, expect, it, vi } from "vitest";

import { loadHeadlines } from "@/lib/server/headlines";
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
