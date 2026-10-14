import "server-only";

import { pacificDayBounds, type Ymd } from "@/lib/pacific";
import type { DailyLogResponse, DailyLogRow } from "@/lib/types";
import type { GetJson } from "./upstream";
import type { PaginatedList, UpstreamEpisode, UpstreamPodcast } from "./upstreamTypes";

// GET /api/v1/podcast-episodes has no discovery-time filter or sort: it orders
// by published_at DESC NULLS LAST and caps page_size at 100 (larger values
// silently fall back to 50). The log therefore pages newest-published first,
// keeps episodes whose arrival falls on the selected Pacific day, and reports
// exactly which slice was checked.

export const PAGE_SIZE = 100;
export const MAX_EPISODE_PAGES = 10;
const MAX_PODCAST_PAGES = 10;

/**
 * For a past day, episodes whose feed publish time is more than this long
 * after the end of the day are excluded server-side via published_to. Feeds
 * report publish times at or before discovery, so this bounds the scan
 * without dropping real arrivals; the bound is stated in the coverage note.
 */
export const PUBLISHED_AFTER_DAY_MARGIN_MS = 24 * 3600 * 1000;

/** RFC3339 without fractional seconds (the API ignores unparseable values). */
export function rfc3339(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function nonEmpty(v: string | undefined | null): string | null {
  return v && v.trim() ? v : null;
}

/**
 * Guest names only when the record holds a JSON array of names. Any other
 * shape yields none rather than a guess; names are never derived from titles.
 */
export function guestNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v !== "string") continue;
    const name = v.trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out;
}

export function toRow(e: UpstreamEpisode, names: Map<string, string>): DailyLogRow {
  const discovered = nonEmpty(e.discovered_at);
  return {
    id: e.id,
    podcastId: e.podcast_id,
    podcastName: names.get(e.podcast_id) ?? null,
    title: nonEmpty(e.title),
    description: nonEmpty(e.episode_description),
    arrivedAt: new Date(discovered ?? e.created_at).toISOString(),
    arrivalFromCreatedAt: discovered === null,
    publishedAt: nonEmpty(e.published_at) ? new Date(e.published_at!).toISOString() : null,
    processingStatus: nonEmpty(e.processing_status),
    transcriptStatus: nonEmpty(e.transcript_status),
    headlineStatus: nonEmpty(e.headline_status),
    notificationStatus: nonEmpty(e.notification_status),
    source: nonEmpty(e.source),
    platformType: nonEmpty(e.platform_type),
    youtubeVideoId: nonEmpty(e.youtube_video_id),
    platformEpisodeUrl: nonEmpty(e.platform_episode_url),
    guestNames: guestNames(e.guest_names),
  };
}

async function loadPodcastNames(getJson: GetJson): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const query = (page: number) => ({ page: String(page), page_size: String(PAGE_SIZE), include_inactive: "true" });
  const add = (list: PaginatedList<UpstreamPodcast>) => {
    for (const p of list.items ?? []) names.set(p.id, nonEmpty(p.display_name) ?? p.name);
  };
  const first = await getJson<PaginatedList<UpstreamPodcast>>("/api/v1/podcasts", query(1));
  add(first);
  const lastPage = Math.min(first.total_pages ?? 1, MAX_PODCAST_PAGES);
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, lastPage - 1) }, (_, i) =>
      getJson<PaginatedList<UpstreamPodcast>>("/api/v1/podcasts", query(i + 2)),
    ),
  );
  rest.forEach(add);
  return names;
}

export interface ScanOptions {
  day: Ymd;
  now: Date;
  getJson: GetJson;
  maxPages?: number;
}

export async function scanDailyLog({ day, now, getJson, maxPages = MAX_EPISODE_PAGES }: ScanOptions): Promise<DailyLogResponse> {
  const { start, end } = pacificDayBounds(day);

  const ceilingMs = end.getTime() + PUBLISHED_AFTER_DAY_MARGIN_MS;
  const ceiling = ceilingMs < now.getTime() ? new Date(ceilingMs) : null;

  const query = (page: number) => ({
    page: String(page),
    page_size: String(PAGE_SIZE),
    published_to: ceiling ? rfc3339(ceiling) : undefined,
  });

  // Names are best-effort: a failure is reported, never hidden, and never
  // blocks the episode rows the API did return.
  const namesPromise = loadPodcastNames(getJson).then(
    (names) => ({ names, error: null as string | null }),
    (e: unknown) => ({ names: new Map<string, string>(), error: e instanceof Error ? e.message : String(e) }),
  );

  // Any episode page failure fails the whole load: a partial scan presented
  // as a day's log would understate arrivals.
  const first = await getJson<PaginatedList<UpstreamEpisode>>("/api/v1/podcast-episodes", query(1));
  const lastPage = Math.min(first.total_pages ?? 1, maxPages);
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, lastPage - 1) }, (_, i) =>
      getJson<PaginatedList<UpstreamEpisode>>("/api/v1/podcast-episodes", query(i + 2)),
    ),
  );
  const episodes = [first, ...rest].flatMap((p) => p.items ?? []);
  const total = typeof first.total === "number" ? first.total : episodes.length;

  const { names, error: podcastNamesError } = await namesPromise;

  // The API drops an unparseable published_to without error. If any returned
  // episode lies past the bound, the bound was not applied: report no bound
  // rather than claim one.
  const boundApplied =
    ceiling === null ||
    episodes.every((e) => !e.published_at || Date.parse(e.published_at) < ceiling.getTime());
  const effectiveCeiling = boundApplied ? ceiling : null;

  const seen = new Set<string>();
  const rows = episodes
    .filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true)))
    .map((e) => toRow(e, names))
    .filter((r) => {
      const t = Date.parse(r.arrivedAt);
      return t >= start.getTime() && t < end.getTime();
    })
    .sort((a, b) => Date.parse(b.arrivedAt) - Date.parse(a.arrivedAt) || a.id.localeCompare(b.id));

  const exhausted = episodes.length >= total;
  let publishedFloor: string | null = null;
  if (!exhausted) {
    const times = episodes.map((e) => (e.published_at ? Date.parse(e.published_at) : NaN)).filter(Number.isFinite);
    if (times.length) publishedFloor = new Date(Math.min(...times)).toISOString();
  }

  return {
    day,
    dayStart: start.toISOString(),
    dayEnd: end.toISOString(),
    generatedAt: now.toISOString(),
    rows,
    coverage: {
      scanned: episodes.length,
      total,
      exhausted,
      publishedFloor,
      publishedCeiling: effectiveCeiling ? effectiveCeiling.toISOString() : null,
      pageLimit: maxPages,
    },
    podcastNamesError,
  };
}
