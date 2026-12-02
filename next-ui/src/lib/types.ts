// Shapes exchanged between this app's route handlers and its client
// components. Upstream StreamWatch API shapes live in lib/server/upstreamTypes.

export interface ApiErrorBody {
  error: {
    status: number;
    message: string;
    /** "session_expired" | "unauthenticated" | "forbidden" | "upstream" | "network" | "bad_request" | "conflict" */
    kind: string;
  };
}

export interface SessionInfo {
  /** False when the StreamWatch API is running without auth (AUTH_ENABLED=false). */
  authActive: boolean;
  profile: UserProfile | null;
}

export interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  role: string;
  isAdmin: boolean;
}

export interface DailyLogRow {
  id: string;
  podcastId: string;
  /** Null when the podcast id did not resolve to a known source. */
  podcastName: string | null;
  title: string | null;
  description: string | null;
  /** ISO instant: discovered_at, or created_at when discovered_at is absent. */
  arrivedAt: string;
  arrivalFromCreatedAt: boolean;
  publishedAt: string | null;
  processingStatus: string | null;
  transcriptStatus: string | null;
  /** Editorial approval state. Not an indicator of whether headlines exist. */
  headlineStatus: string | null;
  notificationStatus: string | null;
  source: string | null;
  platformType: string | null;
  youtubeVideoId: string | null;
  platformEpisodeUrl: string | null;
  /** guest_names from the episode record. Empty when absent or not an array of names. */
  guestNames: string[];
}

export interface DailyLogCoverage {
  /** Episodes fetched from the API before filtering by arrival day. */
  scanned: number;
  /** Total the API reported for the query that was paged. */
  total: number;
  /** True when every episode matching the query was fetched. */
  exhausted: boolean;
  /** Oldest published_at among fetched episodes when not exhausted (ISO). */
  publishedFloor: string | null;
  /**
   * Upper published_at bound sent to the API (ISO), or null when no bound was
   * applied. Episodes with a later or missing published_at are outside it.
   */
  publishedCeiling: string | null;
  pageLimit: number;
}

export interface DailyLogResponse {
  day: string;
  dayStart: string;
  dayEnd: string;
  generatedAt: string;
  rows: DailyLogRow[];
  coverage: DailyLogCoverage;
  /** Set when podcast names could not be loaded; rows still come from the API. */
  podcastNamesError: string | null;
}

export interface HeadlineItem {
  key: string;
  rank: number | null;
  headline: string;
  /** Display timecode as supplied (board) or formatted from milliseconds (candidates). */
  timecode: string | null;
  heatBand: string | null;
  signals: string[];
  needsVerification: boolean | null;
  factStatement: string | null;
  quote: string | null;
  /** Candidate review status (headline-candidates source only). */
  status: string | null;
  speaker: string | null;
  sensitivity: string | null;
  /**
   * WO-346. scored is false when no numeric score exists for the headline (pending is
   * not a score of zero); undefined when the source carries no score information at all.
   * origin is "podcast_v2" for a structured Podcast v2 row. evidenceStatus is the stored
   * "available" | "unavailable" marker of a v2 row.
   */
  scored?: boolean;
  /**
   * Stage B. The numeric heat (podcast_fact_scores.heat) when the source carries one;
   * null when it does not. Displayed beside the band; never shown for an unscored row.
   */
  heatScore?: number | null;
  origin?: string | null;
  evidenceStatus?: string | null;
}

export type HeadlineSource = "headline-board" | "headline-candidates" | "v2-delivered-sheet";

export interface HeadlinesResponse {
  episodeId: string;
  source: HeadlineSource;
  /** Why the fallback source was used, when it was. */
  sourceNote: string | null;
  headlines: HeadlineItem[];
}

export interface TranscriptSegment {
  /** Real start time of the paragraph's first word, or null when the transcript has no aligned timings. */
  start: string | null;
  text: string;
}

export interface TranscriptResponse {
  episodeId: string;
  /** Saved transcript variant (e.g. deepgram_timed_v1); null when no transcript is saved. */
  variant: string | null;
  timed: boolean;
  wordCount: number;
  segments: TranscriptSegment[];
}

// --- Roster control (WO-343) --------------------------------------------------

export interface RosterPodcast {
  id: string;
  name: string;
  displayName: string | null;
  isActive: boolean;
  /** The canonical feed the poller monitors. Null = not RSS-monitored. */
  rssUrl: string | null;
  notes: string | null;
  deactivatedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface RosterListResponse {
  items: RosterPodcast[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/**
 * Result of a roster write. feedNotSaved is true when a feed was sent but the
 * API's response does not carry it: an API older than WO-343 accepts the
 * request and drops rss_url without an error.
 */
export interface RosterWriteResponse {
  podcast: RosterPodcast;
  feedNotSaved: boolean;
}

export interface RosterEpisode {
  id: string;
  title: string | null;
  publishedAt: string | null;
  discoveredAt: string | null;
  processingStatus: string | null;
  headlineStatus: string | null;
}

export interface RosterHistoryResponse {
  podcastId: string;
  items: RosterEpisode[];
  page: number;
  total: number;
  totalPages: number;
}
