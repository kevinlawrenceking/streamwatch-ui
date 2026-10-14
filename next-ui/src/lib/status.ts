// One derived status per Daily Log row, from verified signals only.
//
// - Headlines Found needs actual evidence: a headline endpoint returned one or
//   more nonblank generated headlines for the episode. It does not mean the
//   headlines are usable, valid or approved: the API does not expose candidate
//   validity (gatekeeper verdicts) on /headline-board or /headline-candidates. headline_status is the editorial
//   approval state ("pending" until an operator approves) and is never read as
//   proof that headlines do or do not exist.
// - Expected and Late need a cross-show schedule and episode matching, which
//   the API does not provide, so no row is ever derived as Expected or Late.

import type { DailyLogRow, HeadlineSource } from "./types";

export type HeadlineCount =
  | { state: "loading" }
  | { state: "known"; count: number; source: HeadlineSource }
  | { state: "error"; message: string };

export type ArrivedStatus = "Headlines Found" | "Failed" | "Processing" | "Detected";

export const ARRIVED_STATUSES: ArrivedStatus[] = ["Headlines Found", "Processing", "Detected", "Failed"];

/** CSS modifier for a status chip ("Headlines Found" -> "headlines-found"). */
export function statusSlug(status: ArrivedStatus): string {
  return status.toLowerCase().replaceAll(" ", "-");
}

export interface DerivedStatus {
  status: ArrivedStatus;
  /** Plain explanation of the signals behind the status (tooltip and panel). */
  reason: string;
}

// processing_status values between detection and completion (API
// EpisodeStatusOrder: detected, transcribed, reviewed, clip_requested, completed;
// v2 also writes transcript_ready).
const ACTIVE_PROCESSING = new Set(["transcribed", "transcript_ready", "reviewed", "clip_requested", "processing", "queued"]);
// transcript_status "pending" is also the not-started default, so it is not
// treated as activity.
const ACTIVE_TRANSCRIPT = new Set(["queued", "processing", "transcribing", "in_progress"]);

const isFailure = (v: string | null) => v !== null && /fail|error/i.test(v);
const norm = (v: string | null) => (v ?? "").toLowerCase();

function countNote(count: HeadlineCount | undefined): string {
  if (!count || count.state === "loading") return "Checking for generated headlines.";
  if (count.state === "error") return `Headline check failed (${count.message}); headline availability is unknown.`;
  return "The headline endpoint returned no generated headlines.";
}

export function deriveStatus(row: DailyLogRow, count: HeadlineCount | undefined): DerivedStatus {
  if (count?.state === "known" && count.count > 0) {
    const n = count.count;
    return {
      status: "Headlines Found",
      reason: `${n} generated ${n === 1 ? "headline" : "headlines"} returned by ${count.source}. Usability is not verified; review each headline.`,
    };
  }

  const failed = (
    [
      ["Processing", row.processingStatus],
      ["Transcript", row.transcriptStatus],
      ["Headline generation", row.headlineStatus],
    ] as const
  ).filter(([, v]) => isFailure(v));
  if (failed.length > 0) {
    return { status: "Failed", reason: `${failed.map(([k, v]) => `${k}: ${v}`).join("; ")}. ${countNote(count)}` };
  }

  const active: string[] = [];
  if (ACTIVE_PROCESSING.has(norm(row.processingStatus))) active.push(`processing ${row.processingStatus}`);
  if (ACTIVE_TRANSCRIPT.has(norm(row.transcriptStatus))) active.push(`transcript ${row.transcriptStatus}`);
  if (norm(row.headlineStatus) === "generating") active.push("headlines generating");
  if (active.length > 0) {
    return { status: "Processing", reason: `Pipeline in progress (${active.join(", ")}). ${countNote(count)}` };
  }

  const pipeline = row.processingStatus ? `Processing status: ${row.processingStatus}.` : "No processing status reported.";
  return { status: "Detected", reason: `Episode detected. ${pipeline} ${countNote(count)}` };
}

export interface HeadlineCountDisplay {
  text: string;
  title: string;
  known: boolean;
}

/** Headline column text. Unknown is never shown as zero. */
export function headlineCountDisplay(count: HeadlineCount | undefined): HeadlineCountDisplay {
  if (!count || count.state === "loading") return { text: "…", title: "Checking for generated headlines", known: false };
  if (count.state === "error") return { text: "—", title: `Unknown: ${count.message}`, known: false };
  return { text: String(count.count), title: `${count.count} returned by ${count.source}`, known: true };
}

export interface DaySummary {
  arrived: number;
  /** Rows whose headline check returned one or more headlines (not a usability claim). */
  withHeadlines: number;
  /** Rows whose headline count is still loading or failed to load. */
  unknown: number;
  byStatus: Record<ArrivedStatus, number>;
}

export function summarize(rows: DailyLogRow[], counts: ReadonlyMap<string, HeadlineCount>): DaySummary {
  const byStatus: Record<ArrivedStatus, number> = { "Headlines Found": 0, Processing: 0, Detected: 0, Failed: 0 };
  let unknown = 0;
  for (const r of rows) {
    const c = counts.get(r.id);
    if (!c || c.state !== "known") unknown += 1;
    byStatus[deriveStatus(r, c).status] += 1;
  }
  return { arrived: rows.length, withHeadlines: byStatus["Headlines Found"], unknown, byStatus };
}
