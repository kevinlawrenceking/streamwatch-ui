import "server-only";

import type { RosterEpisode, RosterHistoryResponse, RosterListResponse, RosterPodcast, RosterWriteResponse } from "@/lib/types";
import { isEpisodeId } from "./headlines";
import { UpstreamError, parseJson, toUpstreamError, type RawResponse, type UpstreamFetch, type UpstreamRequest } from "./upstream";
import type { PaginatedList, UpstreamEpisode, UpstreamRosterPodcast } from "./upstreamTypes";

// Roster control against the WO-343 API contract
// (streamwatch-api docs/contracts/wo343_roster_control_api.md). The API is the
// authority for every rule (feed required to be active, feed format, duplicate
// names and feeds); its messages are shown to the admin unchanged. This module
// only shapes requests so that nothing outside the contract's field set is sent.

export const ROSTER_PAGE_SIZE = 50;
export const HISTORY_PAGE_SIZE = 25;

/** Fields the roster screens edit. BLUE's request models accept more; these are all GREEN sends. */
export interface RosterCreateInput {
  name: string;
  notes?: string;
  rssUrl?: string;
  isActive: boolean;
}

export interface RosterUpdateInput {
  name?: string;
  notes?: string;
  /** Present only when the admin changed the feed (contract: send rss_url only when it changed). */
  rssUrl?: string;
}

export function toRosterPodcast(p: UpstreamRosterPodcast): RosterPodcast {
  return {
    id: p.id,
    name: p.name,
    displayName: p.display_name?.trim() ? p.display_name : null,
    isActive: p.is_active === true,
    rssUrl: p.rss_url?.trim() ? p.rss_url : null,
    notes: p.notes?.trim() ? p.notes : null,
    deactivatedAt: p.deactivated_at ?? null,
    createdAt: p.created_at ?? null,
    updatedAt: p.updated_at ?? null,
  };
}

function podcastPath(id: string): string {
  if (!isEpisodeId(id)) throw new UpstreamError(400, "bad_request", "Invalid podcast id");
  return `/api/v1/podcasts/${encodeURIComponent(id)}`;
}

function isPodcast(v: unknown): v is UpstreamRosterPodcast {
  return !!v && typeof v === "object" && typeof (v as { id?: unknown }).id === "string" && typeof (v as { name?: unknown }).name === "string";
}

/** Calls the API and returns the body of an expected-status response; anything else throws. */
async function call(fetcher: UpstreamFetch, token: string | null, path: string, req: UpstreamRequest, ok: number[]): Promise<RawResponse> {
  const res = await fetcher(path, { ...req, token });
  if (!ok.includes(res.status)) throw toUpstreamError(res);
  return res;
}

function podcastFrom(res: RawResponse): UpstreamRosterPodcast {
  const body = parseJson<unknown>(res);
  if (!isPodcast(body)) throw new UpstreamError(502, "upstream", "Data format error: the StreamWatch API did not return a podcast");
  return body;
}

export async function listRoster(
  fetcher: UpstreamFetch,
  token: string | null,
  opts: { includeInactive: boolean; search: string; page: number },
): Promise<RosterListResponse> {
  const res = await call(
    fetcher,
    token,
    "/api/v1/podcasts",
    {
      query: {
        include_inactive: opts.includeInactive ? "true" : undefined,
        search: opts.search.trim() || undefined,
        sort: "name",
        page: String(opts.page),
        page_size: String(ROSTER_PAGE_SIZE),
      },
    },
    [200],
  );
  const body = parseJson<PaginatedList<UpstreamRosterPodcast>>(res);
  return {
    items: (body.items ?? []).filter(isPodcast).map(toRosterPodcast),
    page: body.page ?? opts.page,
    pageSize: body.page_size ?? ROSTER_PAGE_SIZE,
    total: body.total ?? 0,
    totalPages: body.total_pages ?? 0,
  };
}

export async function getRosterPodcast(fetcher: UpstreamFetch, token: string | null, id: string): Promise<RosterPodcast> {
  return toRosterPodcast(podcastFrom(await call(fetcher, token, podcastPath(id), {}, [200])));
}

function writeResult(sentFeed: string | undefined, p: UpstreamRosterPodcast): RosterWriteResponse {
  return { podcast: toRosterPodcast(p), feedNotSaved: sentFeed !== undefined && !p.rss_url };
}

export async function createRosterPodcast(fetcher: UpstreamFetch, token: string | null, input: RosterCreateInput): Promise<RosterWriteResponse> {
  const body: Record<string, unknown> = { name: input.name, is_active: input.isActive };
  if (input.notes) body.notes = input.notes;
  if (input.rssUrl) body.rss_url = input.rssUrl;
  // 201 per the contract; the pre-WO-343 API has also answered 200.
  const res = await call(fetcher, token, "/api/v1/podcasts", { method: "POST", json: body }, [200, 201]);
  return writeResult(input.rssUrl || undefined, podcastFrom(res));
}

export async function updateRosterPodcast(
  fetcher: UpstreamFetch,
  token: string | null,
  id: string,
  input: RosterUpdateInput,
): Promise<RosterWriteResponse> {
  const body: Record<string, unknown> = {};
  if (input.name !== undefined) body.name = input.name;
  if (input.notes !== undefined) body.notes = input.notes;
  if (input.rssUrl !== undefined) body.rss_url = input.rssUrl;
  const res = await call(fetcher, token, podcastPath(id), { method: "PATCH", json: body }, [200]);
  return writeResult(input.rssUrl, podcastFrom(res));
}

/** Deactivate answers {id,status}, not a Podcast, so the row is re-read. */
export async function deactivateRosterPodcast(fetcher: UpstreamFetch, token: string | null, id: string): Promise<RosterPodcast> {
  const path = podcastPath(id);
  await call(fetcher, token, `${path}/deactivate`, { method: "POST" }, [200]);
  return getRosterPodcast(fetcher, token, id);
}

/** Activate answers the Podcast, or {status:"activated"} when its re-read failed; the row is re-read then. */
export async function activateRosterPodcast(fetcher: UpstreamFetch, token: string | null, id: string): Promise<RosterPodcast> {
  const path = podcastPath(id);
  const res = await call(fetcher, token, `${path}/activate`, { method: "POST" }, [200]);
  const body = parseJson<unknown>(res);
  return isPodcast(body) ? toRosterPodcast(body) : getRosterPodcast(fetcher, token, id);
}

function toRosterEpisode(e: UpstreamEpisode): RosterEpisode {
  return {
    id: e.id,
    title: e.title?.trim() ? e.title : null,
    publishedAt: e.published_at ?? null,
    discoveredAt: e.discovered_at ?? null,
    processingStatus: e.processing_status ?? null,
    headlineStatus: e.headline_status ?? null,
  };
}

export async function rosterHistory(fetcher: UpstreamFetch, token: string | null, id: string, page: number): Promise<RosterHistoryResponse> {
  podcastPath(id);
  const res = await call(
    fetcher,
    token,
    "/api/v1/podcast-episodes",
    { query: { podcast_source_id: id, page: String(page), page_size: String(HISTORY_PAGE_SIZE) } },
    [200],
  );
  const body = parseJson<PaginatedList<UpstreamEpisode>>(res);
  const items = body.items ?? [];
  // The filter is the contract's podcast_source_id. Rows for another podcast
  // mean the filter was ignored; showing them would misattribute history.
  if (items.some((e) => e.podcast_id !== id)) {
    throw new UpstreamError(502, "upstream", "The StreamWatch API ignored the podcast filter, so this history cannot be shown");
  }
  return { podcastId: id, items: items.map(toRosterEpisode), page: body.page ?? page, total: body.total ?? 0, totalPages: body.total_pages ?? 0 };
}

// --- Request body parsing (browser -> route handler) ---------------------------

export async function readBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new UpstreamError(400, "bad_request", "Invalid request body");
  }
}

const CREATE_KEYS = new Set(["name", "notes", "rssUrl", "isActive"]);
const UPDATE_KEYS = new Set(["name", "notes", "rssUrl"]);

function optionalString(obj: Record<string, unknown>, key: string): string | undefined {
  const v = obj[key];
  if (v === undefined) return undefined;
  if (typeof v !== "string") throw new UpstreamError(400, "bad_request", `${key} must be a string`);
  return v.trim();
}

function objectBody(raw: unknown, allowed: Set<string>): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new UpstreamError(400, "bad_request", "Invalid request body");
  const obj = raw as Record<string, unknown>;
  const unknown = Object.keys(obj).find((k) => !allowed.has(k));
  if (unknown) throw new UpstreamError(400, "bad_request", `Unknown field "${unknown}"`);
  return obj;
}

export function parseCreateInput(raw: unknown): RosterCreateInput {
  const obj = objectBody(raw, CREATE_KEYS);
  const name = optionalString(obj, "name") ?? "";
  if (!name) throw new UpstreamError(400, "bad_request", "name is required");
  if (obj.isActive !== undefined && typeof obj.isActive !== "boolean") throw new UpstreamError(400, "bad_request", "isActive must be true or false");
  return {
    name,
    notes: optionalString(obj, "notes") || undefined,
    rssUrl: optionalString(obj, "rssUrl") || undefined,
    isActive: obj.isActive !== false,
  };
}

export function parseUpdateInput(raw: unknown): RosterUpdateInput {
  const obj = objectBody(raw, UPDATE_KEYS);
  const input: RosterUpdateInput = { name: optionalString(obj, "name"), notes: optionalString(obj, "notes"), rssUrl: optionalString(obj, "rssUrl") };
  if (input.name === undefined && input.notes === undefined && input.rssUrl === undefined) {
    throw new UpstreamError(400, "bad_request", "No changes to save");
  }
  return input;
}
