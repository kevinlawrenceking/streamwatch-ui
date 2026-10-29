// StreamWatch API shapes, as inspected in streamwatch-api-legacy
// (internal/data/models/podcast.go, internal/headline/normalize.go,
// handlers/podcast_headline_editorial.go). Go pointer fields carry
// `omitempty`, so absent keys are typed optional.

export interface PaginatedList<T> {
  items: T[] | null;
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

export interface UpstreamEpisode {
  id: string;
  podcast_id: string;
  youtube_video_id?: string;
  title?: string;
  published_at?: string;
  discovered_at?: string;
  source?: string;
  job_id?: string;
  processing_status?: string;
  transcript_status?: string;
  headline_status?: string;
  notification_status?: string;
  episode_description?: string;
  platform_episode_url?: string;
  platform_type?: string;
  /** JSONB, documented as "JSON array of guest names" (migration 20260329_podcast_v2_widen). */
  guest_names?: unknown;
  reviewed_at?: string;
  created_at: string;
  updated_at?: string;
}

export interface UpstreamPodcast {
  id: string;
  name: string;
  display_name?: string;
  is_active?: boolean;
}

export interface UpstreamMe {
  id?: string;
  username?: string;
  first_name?: string;
  last_name?: string;
  role?: string;
}

/** GET /api/v1/podcast-episodes/{id}/headline-board item (WO-234). */
export interface UpstreamBoardCandidate {
  rank?: number;
  headline?: string;
  fact_id?: string | null;
  fact_statement?: string | null;
  quote?: string;
  approx_start_time?: string | null;
  /** Number when scored; null (or absent on older APIs) when no score exists (WO-346). */
  heat_score?: number | null;
  heat_band?: string;
  score_signals_display?: string[] | null;
  needs_verification?: boolean;
  /** WO-346: "podcast_v2" for a delivered-sheet row; null/absent for a legacy candidate. */
  origin?: string | null;
  /** WO-346: stored "HH:MM:SS" anchors of a delivered v2 headline. */
  timecode_start?: string | null;
  timecode_end?: string | null;
  evidence_status?: string | null;
}

/** GET /api/v1/podcast-episodes/{id}/headline-candidates item. */
export interface UpstreamHeadlineCandidate {
  id: string;
  episode_id?: string;
  headline_text?: string | null;
  angle_headline?: string | null;
  status?: string;
  supporting_quote?: string | null;
  speaker_name?: string | null;
  timestamp_start_ms?: number | null;
  heat_band?: string | null;
  percentile_rank?: number | null;
  sensitivity_label?: string | null;
  created_at?: string;
  /** WO-346 Podcast v2 delivered-sheet fields (absent on legacy rows and older APIs). */
  timecode_start?: string | null;
  timecode_end?: string | null;
  origin?: string | null;
  evidence_quote?: string | null;
  evidence_status?: string | null;
}

/**
 * GET /api/v1/podcast-episodes/{id}/notifications item, reduced to the fields
 * this app reads. The upstream row also carries recipient data, which is never
 * typed, copied or forwarded here.
 */
export interface UpstreamNotification {
  episode_id?: string;
  channel?: string;
  subject?: string;
  body?: string;
  status?: string;
  sent_at?: string | null;
  created_at?: string;
}

/**
 * GET /api/v1/podcasts item as WO-343 serves it (models.Podcast, BLUE contract
 * docs/contracts/wo343_roster_control_api.md). rss_url is omitted when the
 * podcast has no feed, and APIs older than WO-343 never send it.
 */
export interface UpstreamRosterPodcast extends UpstreamPodcast {
  rss_url?: string;
  notes?: string;
  youtube_freshness_check?: boolean;
  deactivated_at?: string;
  created_at?: string;
  updated_at?: string;
}
