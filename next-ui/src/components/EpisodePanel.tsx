"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ClientApiError, getJson } from "@/lib/client";
import { dayLabel, formatAgo, formatClockSeconds, formatDateClock, formatFull, pacificYmd } from "@/lib/pacific";
import { deriveStatus, type HeadlineCount } from "@/lib/status";
import type { DailyLogRow, HeadlinesResponse } from "@/lib/types";
import { HeadlineCard, headlineCopyText } from "./HeadlineCard";
import { Icon } from "./icons";
import { DerivedStatusChip, StatusChip } from "./StatusChip";
import { TranscriptDialog } from "./TranscriptDialog";

type HeadlineState =
  | { status: "loading" }
  | { status: "error"; message: string; forbidden: boolean }
  | { status: "loaded"; data: HeadlinesResponse };

function httpUrl(v: string | null): string | null {
  if (!v) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function useNow(intervalMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}

function TimeCard({ label, instant, note, now }: { label: string; instant: Date | null; note?: string; now: Date }) {
  return (
    <div className="sw-timecard">
      <div className="sw-timecard-label">{label}</div>
      {instant ? (
        <>
          <div className="sw-timecard-value" title={formatFull(instant)}>
            {pacificYmd(instant) === pacificYmd(now) ? formatClockSeconds(instant) : formatDateClock(instant)}
          </div>
          <div className="sw-timecard-sub">
            {formatAgo(instant, now)}
            {note && <span title={note}> *</span>}
          </div>
        </>
      ) : (
        <>
          <div className="sw-timecard-value sw-dim">Not reported</div>
          <div className="sw-timecard-sub">No feed publish time</div>
        </>
      )}
    </div>
  );
}

/**
 * Right-side detail panel: episode header, times, pipeline state, editorial
 * review (labeled separately), generated headlines and source details.
 */
export function EpisodePanel({
  episode,
  count,
  onCount,
  onClose,
  expanded = false,
  onToggleExpanded,
}: {
  episode: DailyLogRow;
  /** The log's headline check for this row, used for the status until this panel's own request returns. */
  count?: HeadlineCount;
  onCount?: (c: HeadlineCount) => void;
  onClose: () => void;
  /** Wide reading mode; the Expand/Restore control shows only when onToggleExpanded is set. */
  expanded?: boolean;
  onToggleExpanded?: () => void;
}) {
  const [state, setState] = useState<HeadlineState>({ status: "loading" });
  const [copied, setCopied] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [showFullDescription, setShowFullDescription] = useState(false);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const onCountRef = useRef(onCount);
  onCountRef.current = onCount;
  const now = useNow(60_000);

  useEffect(() => {
    const ctrl = new AbortController();
    setState({ status: "loading" });
    getJson<HeadlinesResponse>(`/api/podcasts/episodes/${encodeURIComponent(episode.id)}/headlines`, ctrl.signal)
      .then((data) => {
        setState({ status: "loaded", data });
        onCountRef.current?.({ state: "known", count: data.headlines.length, source: data.source });
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === "AbortError") return;
        const err = e instanceof ClientApiError ? e : new ClientApiError(0, "upstream", String(e));
        setState({ status: "error", message: err.message, forbidden: err.status === 403 });
        if (err.kind !== "redirecting") onCountRef.current?.({ state: "error", message: err.message });
      });
    return () => ctrl.abort();
  }, [episode.id, attempt]);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      // Escape closes the transcript first, then the panel.
      if (transcriptOpen) setTranscriptOpen(false);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, transcriptOpen]);

  const copy = useCallback(async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(`${label} copied`);
    } catch {
      setCopied("Copy failed: clipboard not available");
    }
    window.setTimeout(() => setCopied(null), 2500);
  }, []);

  const headlines = state.status === "loaded" ? state.data.headlines : [];
  const youtube = episode.youtubeVideoId ? `https://www.youtube.com/watch?v=${encodeURIComponent(episode.youtubeVideoId)}` : null;
  const episodePage = httpUrl(episode.platformEpisodeUrl);
  const podcastName = episode.podcastName ?? "Unknown podcast";
  const title = episode.title ?? "Untitled episode";
  const arrived = new Date(episode.arrivedAt);
  const published = episode.publishedAt ? new Date(episode.publishedAt) : null;

  // The panel's own response is the freshest headline evidence.
  const panelCount: HeadlineCount | undefined =
    state.status === "loaded"
      ? { state: "known", count: headlines.length, source: state.data.source }
      : state.status === "error"
        ? { state: "error", message: state.message }
        : count;
  const derived = deriveStatus(episode, panelCount);

  function copyAll() {
    const lines = [`${podcastName}: ${title}`, ...headlines.map((h, i) => headlineCopyText(h, h.rank ?? i + 1))];
    void copy(lines.join("\n"), "All headlines");
  }

  const description = episode.description;
  const longDescription = (description?.length ?? 0) > 280;

  return (
    <aside className="sw-panel" aria-label="Episode detail">
      <header className="sw-panel-head">
        <div className="sw-panel-titles">
          <h2 className="sw-panel-podcast">{podcastName}</h2>
          <div className="sw-panel-title">{title}</div>
          <div className="sw-panel-metarow">
            <span>
              <Icon name="calendar" size={14} /> {dayLabel(pacificYmd(arrived))}
            </span>
            {(episode.platformType || episode.source) && (
              <span>
                <Icon name="podcasts" size={14} /> {[episode.platformType, episode.source].filter(Boolean).join(" / ")}
              </span>
            )}
            {episodePage && (
              <a href={episodePage} target="_blank" rel="noopener noreferrer">
                Episode page <Icon name="openInNew" size={14} />
              </a>
            )}
          </div>
        </div>
        <div className="sw-panel-actions">
          <button
            type="button"
            className="btn--icon sw-iconbtn"
            data-testid="view-transcript"
            onClick={() => setTranscriptOpen(true)}
            aria-label="View transcript"
            title="View transcript"
          >
            <Icon name="description" />
          </button>
          {onToggleExpanded && (
            <button
              type="button"
              className="sw-panel-size"
              data-testid="panel-size"
              onClick={onToggleExpanded}
              aria-label={expanded ? "Restore episode panel width" : "Expand episode panel"}
              title={expanded ? "Restore the default panel width" : "Widen the panel for reading"}
            >
              <Icon name={expanded ? "closeFullscreen" : "openInFull"} size={16} />
              {expanded ? "Restore" : "Expand"}
            </button>
          )}
          <button type="button" className="btn--icon sw-iconbtn" onClick={onClose} aria-label="Close episode detail" title="Close (Esc)">
            <Icon name="close" />
          </button>
        </div>
        {copied && (
          <div className="sw-toast" role="status">
            {copied}
          </div>
        )}
      </header>

      <div className="sw-panel-scroll">
        <div className="sw-timecards">
          <TimeCard label="Arrived" instant={arrived} now={now} note={episode.arrivalFromCreatedAt ? "Record created; detection time not recorded" : undefined} />
          <TimeCard label="Published" instant={published} now={now} />
        </div>

        <section className="sw-psection" aria-labelledby="sw-pipeline-h">
          <h3 id="sw-pipeline-h" className="sw-psection-title">
            Pipeline
          </h3>
          <div className="sw-pipeline">
            <DerivedStatusChip status={derived.status} reason={derived.reason} />
            <div className="sw-review" title="Editorial approval state; not whether headlines exist">
              <span className="sw-review-label">Headline review</span> <StatusChip status={episode.headlineStatus} />
              <span className="sw-review-note">Editorial approval, not headline availability</span>
            </div>
          </div>
          <p className="sw-pipeline-reason">{derived.reason}</p>
          <details className="sw-pipeline-more">
            <summary>
              <Icon name="expandMore" size={16} className="sw-pipeline-more-icon" /> Processing details
            </summary>
            <div className="sw-pipeline">
              <span className="sw-pipeline-item">
                Processing <StatusChip status={episode.processingStatus} />
              </span>
              <span className="sw-pipeline-item">
                Transcript <StatusChip status={episode.transcriptStatus} />
              </span>
            </div>
          </details>
        </section>

        <section className="sw-psection" aria-labelledby="sw-headlines-h">
          <div className="sw-psection-head">
            <h3 id="sw-headlines-h" className="sw-psection-title">
              Generated Headlines
            </h3>
            <span className="sw-psection-tools">
              <button type="button" className="sw-linkbtn" onClick={copyAll} disabled={headlines.length === 0}>
                Copy all <Icon name="copy" size={14} />
              </button>
              <span className="sw-badge" aria-live="polite">
                {state.status === "loaded" ? `${headlines.length} available` : state.status === "loading" ? "Checking..." : "Unavailable"}
              </span>
            </span>
          </div>

          {state.status === "loading" && (
            <div className="sw-emptybox">
              <div className="sw-spinner" aria-hidden="true" />
              <p className="sw-dim">Loading generated headlines...</p>
            </div>
          )}
          {state.status === "error" && (
            <div className="sw-emptybox" role="alert">
              <Icon name="error" size={36} className="sw-error-icon" />
              <h4>Could not load headlines</h4>
              <p className="sw-dim">{state.message}</p>
              <p className="sw-dim">
                {state.forbidden
                  ? "Headlines are restricted to StreamWatch admins."
                  : "No headline data was received; this does not mean the episode has no headlines."}
              </p>
              <button type="button" className="btn btn--secondary" onClick={() => setAttempt((a) => a + 1)}>
                Retry
              </button>
            </div>
          )}
          {state.status === "loaded" && (
            <>
              {state.data.sourceNote && <p className="sw-note">{state.data.sourceNote}</p>}
              {headlines.length === 0 ? (
                <div className="sw-emptybox">
                  <Icon name="description" size={36} className="sw-ghost" />
                  <h4>No generated headlines returned</h4>
                  <p className="sw-dim">
                    The {state.data.source} endpoint returned no headlines for this episode. Processing status:{" "}
                    {episode.processingStatus ?? "not reported"}.
                  </p>
                </div>
              ) : (
                <ol className="sw-hlist">
                  {headlines.map((h, i) => (
                    <li key={h.key}>
                      <HeadlineCard item={h} index={i} onCopy={copy} />
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}
        </section>

        <section className="sw-psection" aria-labelledby="sw-details-h">
          <h3 id="sw-details-h" className="sw-psection-title">
            Episode Details
          </h3>
          <dl className="sw-details">
            <div>
              <dt>Episode ID</dt>
              <dd className="sw-details-id">
                <span className="sw-mono">{episode.id}</span>
                <button type="button" className="btn--icon sw-iconbtn" onClick={() => void copy(episode.id, "Episode ID")} aria-label="Copy episode ID" title="Copy episode ID">
                  <Icon name="copy" size={14} />
                </button>
              </dd>
            </div>
            {episodePage && (
              <div>
                <dt>Source URL</dt>
                <dd>
                  <a href={episodePage} target="_blank" rel="noopener noreferrer" className="sw-details-link">
                    {episodePage} <Icon name="openInNew" size={14} />
                  </a>
                </dd>
              </div>
            )}
            {youtube && (
              <div>
                <dt>YouTube</dt>
                <dd>
                  <a href={youtube} target="_blank" rel="noopener noreferrer" className="sw-details-link">
                    {youtube} <Icon name="openInNew" size={14} />
                  </a>
                </dd>
              </div>
            )}
            {episode.guestNames.length > 0 && (
              <div>
                <dt>Guests</dt>
                <dd>{episode.guestNames.join(", ")}</dd>
              </div>
            )}
            {episode.notificationStatus && (
              <div>
                <dt>Notification</dt>
                <dd>
                  <StatusChip status={episode.notificationStatus} />
                </dd>
              </div>
            )}
            <div>
              <dt>Description</dt>
              <dd>
                {description ? (
                  <>
                    <p className={`sw-details-desc${longDescription && !showFullDescription ? " sw-details-desc--clamped" : ""}`}>{description}</p>
                    {longDescription && (
                      <button type="button" className="sw-linkbtn" onClick={() => setShowFullDescription((v) => !v)}>
                        {showFullDescription ? "Show less" : "Show more"}
                      </button>
                    )}
                  </>
                ) : (
                  <span className="sw-dim">No description</span>
                )}
              </dd>
            </div>
          </dl>
          {youtube && (
            <a className="btn btn--secondary sw-youtube" href={youtube} target="_blank" rel="noopener noreferrer">
              <Icon name="playArrow" size={20} /> Open on YouTube <Icon name="openInNew" size={16} />
            </a>
          )}
        </section>
      </div>
      {transcriptOpen && (
        <TranscriptDialog episodeId={episode.id} podcastName={podcastName} title={title} onClose={() => setTranscriptOpen(false)} />
      )}
    </aside>
  );
}
