import { describe, expect, it, vi } from "vitest";

import { loadTranscript, toSegments } from "@/lib/server/transcript";
import type { GetJson } from "@/lib/server/upstream";

const ID = "3f2b1c9e-8a7d-4e6f-9b1a-2c3d4e5f6a7b";

// Shape of a saved v2 row: punctuated text plus one {word, start, end} per token, in seconds.
function timed(text: string, startAt = 0, step = 0.5) {
  const tokens = text.split(" ");
  return tokens.map((t, i) => ({ word: t.toLowerCase().replace(/[^a-z']/g, ""), start: startAt + i * step, end: startAt + i * step + 0.4 }));
}

describe("toSegments", () => {
  it("starts each paragraph at its first word's real time, breaking at sentence ends", () => {
    const sentence = Array.from({ length: 59 }, (_, i) => `w${i}`).join(" ") + " end.";
    const text = `${sentence} ${sentence}`;
    const { segments, timed: isTimed } = toSegments(text, timed(text, 0, 1));
    expect(isTimed).toBe(true);
    expect(segments.map((s) => s.start)).toEqual(["0:00", "1:00"]);
    expect(segments.map((s) => s.text).join(" ")).toBe(text);
  });

  it("shows no times when the word list does not align with the text", () => {
    const { segments, timed: isTimed } = toSegments("Hello there. General remarks.", timed("Hello there.", 0));
    expect(isTimed).toBe(false);
    expect(segments).toEqual([{ start: null, text: "Hello there. General remarks." }]);
  });

  it("shows no times for text-only transcripts", () => {
    expect(toSegments("Only text.", null).segments).toEqual([{ start: null, text: "Only text." }]);
  });
});

describe("loadTranscript", () => {
  const getJson = (rows: unknown) => vi.fn(async () => rows) as unknown as GetJson & ReturnType<typeof vi.fn>;

  it("reads the episode's transcripts route and returns only segments", async () => {
    const text = "Hey. Welcome back to the show.";
    const g = getJson([{ id: "t1", episode_id: ID, variant: "deepgram_timed_v1", source_type: "deepgram", is_primary: false, text, transcript_json: timed(text, 65) }]);
    const res = await loadTranscript(ID, g);
    expect(g).toHaveBeenCalledWith(`/api/v1/podcast-episodes/${ID}/transcripts`);
    expect(res).toEqual({ episodeId: ID, variant: "deepgram_timed_v1", timed: true, wordCount: 6, segments: [{ start: "1:05", text }] });
    expect(JSON.stringify(res)).not.toContain("transcript_json");
  });

  it("prefers the primary row, then the timed v2 row", async () => {
    const res = await loadTranscript(
      ID,
      getJson([
        { id: "a", variant: "other", text: "Other text.", created_at: "2026-10-15T00:00:00Z" },
        { id: "b", variant: "deepgram_timed_v1", text: "Timed text.", transcript_json: timed("Timed text."), created_at: "2026-10-14T00:00:00Z" },
      ]),
    );
    expect(res.variant).toBe("deepgram_timed_v1");
  });

  it("is unavailable, not an error, when nothing is saved", async () => {
    expect(await loadTranscript(ID, getJson([]))).toMatchObject({ variant: null, segments: [] });
    expect(await loadTranscript(ID, getJson(null))).toMatchObject({ segments: [] });
  });

  it("propagates upstream errors and rejects bad ids before calling the API", async () => {
    const failing = vi.fn(async () => {
      throw Object.assign(new Error("admin access required"), { status: 403 });
    }) as unknown as GetJson;
    await expect(loadTranscript(ID, failing)).rejects.toMatchObject({ status: 403 });
    const g = getJson([]);
    await expect(loadTranscript("../x", g)).rejects.toMatchObject({ status: 400 });
    expect(g).not.toHaveBeenCalled();
  });
});
