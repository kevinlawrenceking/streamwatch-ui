import "server-only";

import { formatOffsetMs } from "@/lib/timecode";
import type { TranscriptResponse, TranscriptSegment } from "@/lib/types";
import { isEpisodeId } from "./headlines";
import { UpstreamError, type GetJson } from "./upstream";

// GET /api/v1/podcast-episodes/{id}/transcripts returns every saved transcript
// row with its full text and, for the v2 Deepgram rows (variant
// deepgram_timed_v1), transcript_json: one {word, start, end} per word, in
// seconds, with no speaker field. The punctuated text and the word list are
// token-for-token aligned (checked on every v2 transcript), so paragraph start
// times come from the real word timings. When they do not align, the text is
// shown without times rather than guessed. Speakers are never shown: none are
// saved.

interface UpstreamTranscript {
  id: string;
  variant?: string;
  text?: string | null;
  transcript_json?: unknown;
  is_primary?: boolean;
  created_at?: string;
}

interface TimedWord {
  start: number;
}

const PARAGRAPH_MIN_WORDS = 60;
const PARAGRAPH_MAX_WORDS = 160;
const SENTENCE_END = /[.?!]["')\]]*$/;

function timedWords(raw: unknown): TimedWord[] | null {
  if (!Array.isArray(raw)) return null;
  for (const w of raw) {
    if (!w || typeof w !== "object" || typeof (w as TimedWord).start !== "number") return null;
  }
  return raw as TimedWord[];
}

/** Paragraphs of the saved text, each with its first word's real start time when available. */
export function toSegments(text: string, rawWords: unknown): { segments: TranscriptSegment[]; timed: boolean } {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  const words = timedWords(rawWords);
  const timed = words !== null && words.length === tokens.length && tokens.length > 0;
  const segments: TranscriptSegment[] = [];
  let first = 0;
  for (let i = 0; i < tokens.length; i++) {
    const len = i - first + 1;
    const end = i === tokens.length - 1 || (len >= PARAGRAPH_MIN_WORDS && SENTENCE_END.test(tokens[i])) || len >= PARAGRAPH_MAX_WORDS;
    if (!end) continue;
    segments.push({
      start: timed ? formatOffsetMs(Math.round(words![first].start * 1000)) : null,
      text: tokens.slice(first, i + 1).join(" "),
    });
    first = i + 1;
  }
  return { segments, timed };
}

function pick(rows: UpstreamTranscript[]): UpstreamTranscript | null {
  const usable = rows.filter((r) => typeof r.text === "string" && r.text.trim());
  const score = (r: UpstreamTranscript) => (r.is_primary ? 2 : 0) + (r.variant === "deepgram_timed_v1" ? 1 : 0);
  usable.sort((a, b) => score(b) - score(a) || Date.parse(b.created_at ?? "") - Date.parse(a.created_at ?? ""));
  return usable[0] ?? null;
}

export async function loadTranscript(episodeId: string, getJson: GetJson): Promise<TranscriptResponse> {
  if (!isEpisodeId(episodeId)) throw new UpstreamError(400, "bad_request", "Invalid episode id");
  const rows = await getJson<UpstreamTranscript[] | null>(`/api/v1/podcast-episodes/${encodeURIComponent(episodeId)}/transcripts`);
  const row = pick(Array.isArray(rows) ? rows : []);
  if (!row) return { episodeId, variant: null, timed: false, wordCount: 0, segments: [] };
  const { segments, timed } = toSegments(row.text!, row.transcript_json);
  return {
    episodeId,
    variant: row.variant ?? null,
    timed,
    wordCount: segments.reduce((n, s) => n + s.text.split(" ").length, 0),
    segments,
  };
}
