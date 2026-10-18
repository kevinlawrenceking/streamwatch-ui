"use client";

import type { HeadlineItem } from "@/lib/types";
import { Icon } from "./icons";
import { StatusChip } from "./StatusChip";

const HEAT_LABEL: Record<string, string> = { red: "Heat High", orange: "Heat Medium", blue: "Heat Low" };

/** One line of copied text: headline, timecode and any verification warning. */
export function headlineCopyText(h: HeadlineItem, n: number): string {
  const tc = h.timecode ? ` [${h.timecode}]` : " [timecode unavailable]";
  const warn = h.needsVerification ? " (Needs verification)" : "";
  return `${n}. ${h.headline}${tc}${warn}`;
}

export function HeadlineCard({ item, index, onCopy }: { item: HeadlineItem; index: number; onCopy: (text: string, label: string) => void }) {
  const n = item.rank ?? index + 1;
  const band = item.heatBand?.toLowerCase() ?? "";
  return (
    <article className="sw-hcard" aria-label={`Headline ${n}`}>
      <div className={`sw-hcard-rank sw-band--${HEAT_LABEL[band] ? band : "none"}`}>{n}</div>
      <div className="sw-hcard-body">
        <div className="sw-hcard-top">
          <h3 className="sw-hcard-headline">{item.headline}</h3>
          <button
            type="button"
            className="btn--icon sw-iconbtn"
            onClick={() => onCopy(headlineCopyText(item, n), `Headline ${n}`)}
            aria-label={`Copy headline ${n}`}
            title="Copy headline"
          >
            <Icon name="copy" size={16} />
          </button>
        </div>
        <div className="sw-hcard-timecode" data-testid="timecode">
          {item.timecode ? (
            <>
              <span className="sw-mono">{item.timecode}</span>
              <span className="sw-dim"> approx start</span>
            </>
          ) : (
            <span className="sw-dim">Timecode unavailable</span>
          )}
          {item.speaker && <span className="sw-dim"> · {item.speaker}</span>}
        </div>
        <div className="sw-pills">
          {HEAT_LABEL[band] && <span className={`sw-pill sw-pill--band sw-band--${band}`}>{HEAT_LABEL[band]}</span>}
          {item.scored === false && (
            <span className="sw-pill" data-testid="unscored" title="No score exists for this headline yet; pending is not a score of zero">
              Unscored
            </span>
          )}
          {item.evidenceStatus === "unavailable" && item.origin === "podcast_v2" && (
            <span className="sw-pill" data-testid="evidence-unavailable" title="The stored record carries text and timecode only">
              Evidence unavailable
            </span>
          )}
          {item.signals.map((s) => (
            <span key={s} className="sw-pill">
              {s}
            </span>
          ))}
          {item.needsVerification && <span className="sw-pill sw-pill--warn">Needs Verification</span>}
          {item.sensitivity && <span className="sw-pill sw-pill--warn">{item.sensitivity.replaceAll("_", " ")}</span>}
          {item.status && (
            <span className="sw-pill-status">
              Review <StatusChip status={item.status} />
            </span>
          )}
        </div>
        {item.factStatement && <p className="sw-hcard-fact">{item.factStatement}</p>}
        {item.quote && <blockquote className="sw-hcard-quote">&ldquo;{item.quote}&rdquo;</blockquote>}
      </div>
    </article>
  );
}
