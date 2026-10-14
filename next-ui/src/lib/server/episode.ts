import "server-only";

import type { DailyLogRow } from "@/lib/types";
import { toRow } from "./dailyLog";
import { isEpisodeId } from "./headlines";
import { UpstreamError, type GetJson } from "./upstream";
import type { UpstreamEpisode, UpstreamPodcast } from "./upstreamTypes";

/** One episode (for deep links to an episode outside the loaded day). */
export async function loadEpisode(episodeId: string, getJson: GetJson): Promise<DailyLogRow> {
  if (!isEpisodeId(episodeId)) throw new UpstreamError(400, "bad_request", "Invalid episode id");
  const episode = await getJson<UpstreamEpisode>(`/api/v1/podcast-episodes/${encodeURIComponent(episodeId)}`);
  const names = new Map<string, string>();
  try {
    const p = await getJson<UpstreamPodcast>(`/api/v1/podcasts/${encodeURIComponent(episode.podcast_id)}`);
    names.set(p.id, p.display_name?.trim() ? p.display_name : p.name);
  } catch {
    // Name is optional; the row shows "Unknown podcast".
  }
  return toRow(episode, names);
}
