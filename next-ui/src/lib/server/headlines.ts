import "server-only";

import { formatClock, formatOffsetMs } from "@/lib/timecode";
import type { HeadlineItem, HeadlinesResponse } from "@/lib/types";
import { UpstreamError, parseJson, toUpstreamError, type UpstreamFetch } from "./upstream";
import type { UpstreamBoardCandidate, UpstreamHeadlineCandidate, UpstreamNotification } from "./upstreamTypes";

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
        // The board's own locator first; a WO-346 v2 row carries its delivered timecode.
        timecode: text(c.approx_start_time) ?? formatClock(c.timecode_start),
        heatBand: text(c.heat_band),
        signals: Array.isArray(c.score_signals_display) ? c.score_signals_display.filter((s) => typeof s === "string") : [],
        needsVerification: typeof c.needs_verification === "boolean" ? c.needs_verification : null,
        factStatement: text(c.fact_statement),
        quote: quote === "Quote unavailable" ? null : quote,
        status: null,
        speaker: null,
        sensitivity: null,
        // WO-346: the API sends heat_score null for an unscored row (older APIs sent 0 for
        // every row and are left as "scored" only when a number arrives).
        scored: typeof c.heat_score === "number",
        heatScore: typeof c.heat_score === "number" && Number.isFinite(c.heat_score) ? c.heat_score : null,
        origin: text(c.origin),
        evidenceStatus: text(c.evidence_status),
      };
    })
    .filter((h): h is HeadlineItem => h !== null);
}

export function fromCandidates(items: UpstreamHeadlineCandidate[]): HeadlineItem[] {
  return items
    .map((c): HeadlineItem | null => {
      const headline = text(c.headline_text) ?? text(c.angle_headline);
      if (!headline) return null;
      const heatBand = text(c.heat_band)?.toLowerCase() ?? null;
      return {
        key: `cand-${c.id}`,
        rank: null,
        headline,
        // WO-346: a v2 row's delivered "HH:MM:SS" anchor; legacy rows keep the fact offset.
        timecode: formatClock(c.timecode_start) ?? formatOffsetMs(c.timestamp_start_ms ?? null),
        heatBand,
        signals: [],
        needsVerification: null,
        factStatement: null,
        // WO-346: the engine's evidence quote when it was stored; legacy rows keep the fact quote.
        quote: text(c.evidence_quote) ?? text(c.supporting_quote),
        status: text(c.status),
        speaker: text(c.speaker_name),
        sensitivity: text(c.sensitivity_label),
        // The candidates route has no heat_score; a frozen band or percentile is the score evidence.
        scored: heatBand !== null || typeof c.percentile_rank === "number",
        origin: text(c.origin),
        evidenceStatus: text(c.evidence_status),
      };
    })
    .filter((h): h is HeadlineItem => h !== null);
}

export const V2_STRUCTURED_NOTE =
  "Structured Podcast v2 headlines, as delivered. Unscored until scoring runs; evidence is shown only where it was stored.";

/** WO-346: the note for a structured set that is entirely Podcast v2 rows, else the given default. */
export function structuredNote(items: HeadlineItem[], fallback: string | null): string | null {
  if (items.length > 0 && items.every((h) => h.origin === "podcast_v2")) return V2_STRUCTURED_NOTE;
  return fallback;
}

async function loadLegacyHeadlines(episodeId: string, token: string | null, fetcher: UpstreamFetch): Promise<HeadlinesResponse> {
  const base = `/api/v1/podcast-episodes/${encodeURIComponent(episodeId)}`;

  const board = await fetcher(`${base}/headline-board`, { token });
  if (board.status === 200) {
    const body = parseJson<{ candidates?: UpstreamBoardCandidate[] | null }>(board);
    const headlines = fromBoard(Array.isArray(body.candidates) ? body.candidates : []);
    return { episodeId, source: "headline-board", sourceNote: structuredNote(headlines, null), headlines };
  }
  if (board.status !== 404 || isEpisodeNotFound(board.body)) throw toUpstreamError(board);

  const cands = await fetcher(`${base}/headline-candidates`, { token });
  if (cands.status !== 200) throw toUpstreamError(cands);
  const list = parseJson<UpstreamHeadlineCandidate[] | null>(cands);
  const headlines = fromCandidates(Array.isArray(list) ? list : []);
  return {
    episodeId,
    source: "headline-candidates",
    sourceNote: structuredNote(
      headlines,
      "This API has no headline-board route, so these are the raw generated candidates in creation order. " +
        "Status is the editorial review state.",
    ),
    headlines,
  };
}

// Podcast v2 delivers its headlines as an emailed newsroom sheet and never writes them to the tables behind /headline-board or
// /headline-candidates. The only persisted copy is the body of the episode's
// sent notification, written by Writer Zero's build_newsroom_email:
//
//   Podcast: <show>
//   Episode: <title>              ("Episode ID: <id>" when both are missing)
//   <blank line>
//   M:SS — HEADLINE               (H:MM:SS at or past one hour)
//   HEADLINE                      (no anchor: no timecode is ever invented)
//
// The sheet carries no scores, quotes, facts or approval state, so none are set.
//
// v2 ownership is decided by the sheet itself, not by ingest_owner: the deployed
// GET /podcast-episodes/{id} does not select ingest_owner (it is always absent),
// and v2 also delivers for episodes the legacy detector created first, whose
// ingest_owner is NULL. Legacy alerts ("AI Watch Feed: ...") never match the
// subject or the body format, so they are never read as v2 headlines.

const V2_SHEET_SUBJECT_PREFIX = "Streamwatch — ";
const V2_SHEET_HEADER_RE = /^(Podcast|Episode|Episode ID): /;
const V2_SHEET_LINE_RE = /^(\d{1,2}:\d{2}(?::\d{2})?) — (.+)$/;

export const V2_SHEET_NOTE = "Delivered · Unscored. Headlines as emailed by Podcast v2, in episode order. No heat scores, quotes or review status exist for them.";

/** Headlines from a delivered v2 sheet body, or null when the body is not in the sheet format. */
export function parseV2Sheet(body: string): HeadlineItem[] | null {
  const lines = body.split(/\r?\n/);
  const blank = lines.findIndex((l) => l.trim() === "");
  if (blank < 1) return null;
  if (!lines.slice(0, blank).every((l) => V2_SHEET_HEADER_RE.test(l))) return null;
  const items: HeadlineItem[] = [];
  for (const line of lines.slice(blank + 1)) {
    const t = line.trim();
    if (!t) continue;
    const m = V2_SHEET_LINE_RE.exec(t);
    const headline = text(m ? m[2] : t);
    if (!headline) continue;
    items.push({
      key: `v2-${items.length}`,
      rank: null,
      headline,
      timecode: m ? m[1] : null,
      heatBand: null,
      signals: [],
      needsVerification: null,
      factStatement: null,
      quote: null,
      status: null,
      speaker: null,
      sensitivity: null,
      scored: false,
      origin: "podcast_v2",
      evidenceStatus: "unavailable",
    });
  }
  return items;
}

/** The newest sent v2 headline sheet for this episode among its notifications. */
export function latestV2Sheet(rows: UpstreamNotification[], episodeId: string): UpstreamNotification | null {
  const sheets = rows.filter(
    (n) =>
      n.episode_id === episodeId &&
      n.status === "sent" &&
      n.channel === "ses" &&
      typeof n.body === "string" &&
      (n.subject ?? "").startsWith(V2_SHEET_SUBJECT_PREFIX),
  );
  const at = (n: UpstreamNotification) => Date.parse(n.sent_at ?? n.created_at ?? "") || 0;
  sheets.sort((a, b) => at(b) - at(a));
  return sheets[0] ?? null;
}

async function getJson<T>(path: string, token: string | null, fetcher: UpstreamFetch): Promise<T> {
  const res = await fetcher(path, { token });
  if (res.status !== 200) throw toUpstreamError(res);
  return parseJson<T>(res);
}

export async function loadHeadlines(episodeId: string, token: string | null, fetcher: UpstreamFetch): Promise<HeadlinesResponse> {
  if (!isEpisodeId(episodeId)) throw new UpstreamError(400, "bad_request", "Invalid episode id");
  const legacy = await loadLegacyHeadlines(episodeId, token, fetcher);
  if (legacy.headlines.length > 0) return legacy;

  // Bounded to this episode's own notifications; a failure here is an error, never a zero.
  const rows = await getJson<UpstreamNotification[] | null>(
    `/api/v1/podcast-episodes/${encodeURIComponent(episodeId)}/notifications`,
    token,
    fetcher,
  );
  const sheet = latestV2Sheet(Array.isArray(rows) ? rows : [], episodeId);
  if (!sheet) return legacy;
  const headlines = parseV2Sheet(sheet.body!);
  if (headlines === null) {
    throw new UpstreamError(502, "upstream", "Data format error: the delivered v2 headline sheet is not in the expected format");
  }
  // Explicit allowlist: nothing from the notification row except parsed headline lines.
  return { episodeId, source: "v2-delivered-sheet", sourceNote: V2_SHEET_NOTE, headlines };
}
