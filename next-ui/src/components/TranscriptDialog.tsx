"use client";

import { useEffect, useRef, useState } from "react";

import { ClientApiError, getJson } from "@/lib/client";
import type { TranscriptResponse } from "@/lib/types";
import { Icon } from "./icons";

type TranscriptState =
  | { status: "loading" }
  | { status: "error"; message: string; forbidden: boolean }
  | { status: "loaded"; data: TranscriptResponse };

/**
 * The episode's saved transcript, fetched only while this dialog is open.
 * Escape is handled by the owning panel so it closes this dialog first.
 */
export function TranscriptDialog({
  episodeId,
  podcastName,
  title,
  onClose,
}: {
  episodeId: string;
  podcastName: string;
  title: string;
  onClose: () => void;
}) {
  const [state, setState] = useState<TranscriptState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    setState({ status: "loading" });
    getJson<TranscriptResponse>(`/api/podcasts/episodes/${encodeURIComponent(episodeId)}/transcript`, ctrl.signal)
      .then((data) => setState({ status: "loaded", data }))
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === "AbortError") return;
        const err = e instanceof ClientApiError ? e : new ClientApiError(0, "upstream", String(e));
        setState({ status: "error", message: err.message, forbidden: err.status === 403 });
      });
    return () => ctrl.abort();
  }, [episodeId, attempt]);

  return (
    <div className="sw-tx-backdrop" onClick={onClose}>
      <div
        className="sw-tx"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sw-tx-h"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="sw-tx-head">
          <div className="sw-tx-titles">
            <div className="sw-tx-podcast">{podcastName}</div>
            <div className="sw-tx-episode">{title}</div>
            <h2 id="sw-tx-h" className="sw-tx-h">
              Transcript
            </h2>
            {state.status === "loaded" && state.data.segments.length > 0 && (
              <div className="sw-tx-meta">
                {state.data.wordCount.toLocaleString()} words
                {state.data.timed ? " · times are each paragraph's first word" : " · no word timings saved"}
                {" · no speaker labels saved"}
              </div>
            )}
          </div>
          <button ref={closeRef} type="button" className="btn--icon sw-iconbtn" onClick={onClose} aria-label="Close transcript" title="Close (Esc)">
            <Icon name="close" />
          </button>
        </header>
        <div className="sw-tx-body">
          {state.status === "loading" && <p className="sw-dim">Loading transcript...</p>}
          {state.status === "error" && (
            <div className="sw-emptybox" role="alert">
              <Icon name="error" size={36} className="sw-ghost" />
              <h4>Transcript could not be loaded</h4>
              <p className="sw-dim">{state.message}</p>
              <p className="sw-dim">{state.forbidden ? "Transcripts are restricted to StreamWatch admins." : "This does not mean the episode has no transcript."}</p>
              <button type="button" className="btn btn--secondary" onClick={() => setAttempt((a) => a + 1)}>
                Retry
              </button>
            </div>
          )}
          {state.status === "loaded" && state.data.segments.length === 0 && (
            <div className="sw-emptybox">
              <Icon name="description" size={36} className="sw-ghost" />
              <h4>No transcript saved</h4>
              <p className="sw-dim">The StreamWatch API has no saved transcript text for this episode.</p>
            </div>
          )}
          {state.status === "loaded" &&
            state.data.segments.map((s, i) => (
              <p key={i} className="sw-tx-para">
                {s.start && <span className="sw-tx-time sw-mono">{s.start}</span>}
                {s.text}
              </p>
            ))}
        </div>
      </div>
    </div>
  );
}
