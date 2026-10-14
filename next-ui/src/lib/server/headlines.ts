import "server-only";

import { formatOffsetMs } from "@/lib/timecode";
import type { HeadlineItem, HeadlinesResponse } from "@/lib/types";
import { UpstreamError, parseJson, toUpstreamError, type UpstreamFetch } from "./upstream";
import type { UpstreamBoardCandidate, UpstreamHeadlineCandidate } from "./upstreamTypes";

// Generated headlines for one episode. headline_status on the episode is the
// editorial approval state and says nothing about whether headlines exist, so
// existence is decided only by what these endpoints return.
//
// Primary: GET /podcast-episodes/{id}/headline-board (WO-234, normalized,
// ranked, preformatted approx_start_time). That route is on feature branches
// but not on API origin/master. When the router reports it absent (a non-JSON
// 404), fall back to GET /podcast-episodes/{id}/headline-candidates and say so.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isEpisodeId(id: string): boolean {
  return UUID_RE.test(id);
}

function text(v: string | null | undefined): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/** True for the handler's JSON 404 ({"error":"Episode not found"}). */
function isEpisodeNotFound(body: string): boolean {
  try {
    const obj = JSON.parse(body) as { error?: unknown };
    return typeof obj?.error === "string";
  } catch {
    return false;
  }
}

export function fromBoard(items: UpstreamBoardCandidate[]): HeadlineItem[] {
  return items
    .map((c, i): HeadlineItem | null => {
      const headline = text(c.headline);
      if (!headline) return null;
      const quote = text(c.quote);
      return {
        key: `board-${c.rank ?? i}-${c.fact_id ?? i}`,
        rank: typeof c.rank === "number" ? c.rank : null,
        headline,
        timecode: text(c.approx_start_time),
        heatBand: text(c.heat_band),
        signals: Array.isArray(c.score_signals_display) ? c.score_signals_display.filter((s) => typeof s === "string") : [],
        needsVerification: typeof c.needs_verification === "boolean" ? c.needs_verification : null,
        factStatement: text(c.fact_statement),
        quote: quote === "Quote unavailable" ? null : quote,
        status: null,
        speaker: null,
        sensitivity: null,
      };
    })
    .filter((h): h is HeadlineItem => h !== null);
}

export function fromCandidates(items: UpstreamHeadlineCandidate[]): HeadlineItem[] {
  return items
    .map((c): HeadlineItem | null => {
      const headline = text(c.headline_text) ?? text(c.angle_headline);
      if (!headline) return null;
      return {
        key: `cand-${c.id}`,
        rank: null,
        headline,
        timecode: formatOffsetMs(c.timestamp_start_ms ?? null),
        heatBand: text(c.heat_band)?.toLowerCase() ?? null,
        signals: [],
        needsVerification: null,
        factStatement: null,
        quote: text(c.supporting_quote),
        status: text(c.status),
        speaker: text(c.speaker_name),
        sensitivity: text(c.sensitivity_label),
      };
    })
    .filter((h): h is HeadlineItem => h !== null);
}

export async function loadHeadlines(episodeId: string, token: string | null, fetcher: UpstreamFetch): Promise<HeadlinesResponse> {
  if (!isEpisodeId(episodeId)) throw new UpstreamError(400, "bad_request", "Invalid episode id");
  const base = `/api/v1/podcast-episodes/${encodeURIComponent(episodeId)}`;

  const board = await fetcher(`${base}/headline-board`, { token });
  if (board.status === 200) {
    const body = parseJson<{ candidates?: UpstreamBoardCandidate[] | null }>(board);
    return {
      episodeId,
      source: "headline-board",
      sourceNote: null,
      headlines: fromBoard(Array.isArray(body.candidates) ? body.candidates : []),
    };
  }
  if (board.status !== 404 || isEpisodeNotFound(board.body)) throw toUpstreamError(board);

  const cands = await fetcher(`${base}/headline-candidates`, { token });
  if (cands.status !== 200) throw toUpstreamError(cands);
  const list = parseJson<UpstreamHeadlineCandidate[] | null>(cands);
  return {
    episodeId,
    source: "headline-candidates",
    sourceNote:
      "This API has no headline-board route, so these are the raw generated candidates in creation order. " +
      "Status is the editorial review state.",
    headlines: fromCandidates(Array.isArray(list) ? list : []),
  };
}
