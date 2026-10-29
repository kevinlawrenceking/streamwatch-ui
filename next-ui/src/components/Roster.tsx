"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ClientApiError, getJson, sendJson } from "@/lib/client";
import { formatFull } from "@/lib/pacific";
import type { RosterHistoryResponse, RosterListResponse, RosterPodcast, RosterWriteResponse, SessionInfo } from "@/lib/types";
import { Icon } from "./icons";
import { Shell } from "./Shell";
import { StatusChip } from "./StatusChip";

// Roster control (WO-343). Every rule (a feed is required to be active, feed
// format, duplicate names and feeds) is enforced by the StreamWatch API; its
// messages are shown as sent. The screens never fall back to sample data.

type LoadState =
  | { status: "loading" }
  | { status: "loaded"; data: RosterListResponse }
  | { status: "error"; message: string; forbidden: boolean };

function asClientError(e: unknown): ClientApiError {
  return e instanceof ClientApiError ? e : new ClientApiError(0, "upstream", e instanceof Error ? e.message : String(e));
}

const FEED_NOT_SAVED =
  "The StreamWatch API accepted the change but did not save the RSS feed. It predates roster control (WO-343), so feeds cannot be set until that API is deployed.";

/** Roster membership as the poller sees it: active AND has a feed. */
export function rosterState(p: RosterPodcast): { label: string; tone: "success" | "warning" | "neutral"; reason: string } {
  if (!p.isActive) return { label: "Inactive", tone: "neutral", reason: "Deactivated: no new episodes are created. History is kept." };
  if (!p.rssUrl) return { label: "Active, no feed", tone: "warning", reason: "Active but not RSS-monitored: the poller only monitors active podcasts with a feed." };
  return { label: "Monitored", tone: "success", reason: "Active with a feed: the poller monitors it." };
}

function RosterStateChip({ podcast }: { podcast: RosterPodcast }) {
  const s = rosterState(podcast);
  return (
    <span className={`sw-chip sw-chip--${s.tone}`} title={s.reason} data-testid="roster-state">
      {s.label.toUpperCase()}
    </span>
  );
}

function when(iso: string | null): string {
  return iso ? formatFull(new Date(iso)) : "—";
}

function rosterUrl(opts: { includeInactive: boolean; search: string; page: number }): string {
  const qs = new URLSearchParams();
  if (opts.includeInactive) qs.set("include_inactive", "true");
  if (opts.search.trim()) qs.set("search", opts.search.trim());
  if (opts.page > 1) qs.set("page", String(opts.page));
  const s = qs.toString();
  return `/api/podcasts/roster${s ? `?${s}` : ""}`;
}

export function Roster({
  session,
  initialAddOpen = false,
  initialSelectedId = null,
}: {
  /** Renders inside the app shell when set; tests render the roster alone. */
  session?: SessionInfo;
  initialAddOpen?: boolean;
  initialSelectedId?: string | null;
}) {
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [includeInactive, setIncludeInactive] = useState(true);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId);
  const [addOpen, setAddOpen] = useState(initialAddOpen);
  const [notice, setNotice] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const seq = useRef(0);

  // Debounce typing into the API's name/display-name search.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(query);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    const mine = ++seq.current;
    const ctrl = new AbortController();
    setLoad((prev) => (prev.status === "loaded" ? prev : { status: "loading" }));
    getJson<RosterListResponse>(rosterUrl({ includeInactive, search, page }), ctrl.signal)
      .then((data) => {
        if (mine === seq.current) setLoad({ status: "loaded", data });
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === "AbortError") return;
        const err = asClientError(e);
        if (err.kind === "redirecting" || mine !== seq.current) return;
        setLoad({ status: "error", message: err.message, forbidden: err.status === 403 });
      });
    return () => ctrl.abort();
  }, [includeInactive, search, page, reloadKey]);

  useEffect(() => {
    const qs = new URLSearchParams();
    if (selectedId) qs.set("podcast", selectedId);
    if (addOpen) qs.set("add", "1");
    const s = qs.toString();
    window.history.replaceState(null, "", `/podcasts/roster${s ? `?${s}` : ""}`);
  }, [selectedId, addOpen]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  /** A write changed a podcast: show the notice and refresh the list from the API. */
  const onChanged = useCallback(
    (text: string, feedNotSaved = false) => {
      setNotice(feedNotSaved ? { tone: "warn", text: FEED_NOT_SAVED } : { tone: "ok", text });
      reload();
    },
    [reload],
  );

  const toolbar = (
    <>
      <div className="search-bar sw-search">
        <Icon name="search" className="search-bar-icon" />
        <input
          className="search-bar-input"
          type="search"
          placeholder="Search podcasts..."
          aria-label="Search podcasts by name"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <label className="sw-check">
        <input
          type="checkbox"
          checked={includeInactive}
          onChange={(e) => {
            setIncludeInactive(e.target.checked);
            setPage(1);
          }}
        />
        Show inactive
      </label>
      <button type="button" className="btn--icon sw-iconbtn sw-iconbtn--boxed" onClick={reload} aria-label="Refresh" title="Refresh">
        <Icon name="refresh" />
      </button>
      <button type="button" className="btn btn--primary sw-add" onClick={() => setAddOpen(true)}>
        <Icon name="addCircle" size={16} /> Add podcast
      </button>
    </>
  );

  const loaded = load.status === "loaded" ? load.data : null;

  const body = (
    <div className="sw-page">
      <div className={`sw-board${selectedId ? " sw-board--with-panel" : ""}`}>
        <section className="sw-board-main" aria-label="Podcast roster">
          <div className="sw-head">
            <div className="sw-heading">
              <h1 className="sw-title">Podcasts</h1>
              <p className="sw-caption">
                The poller monitors active podcasts that have an RSS feed. Deactivating stops new episodes and keeps history.
              </p>
            </div>
          </div>

          {notice && (
            <div className={`sw-banner sw-banner--${notice.tone}`} role="status">
              <Icon name={notice.tone === "warn" ? "warning" : "info"} size={18} />
              <div>{notice.text}</div>
              <button type="button" className="sw-linkbtn sw-banner-close" onClick={() => setNotice(null)} aria-label="Dismiss">
                <Icon name="close" size={16} />
              </button>
            </div>
          )}

          {load.status === "loading" && (
            <div className="sw-state" role="status">
              <div className="sw-spinner" aria-hidden="true" />
              <p className="sw-dim">Loading podcasts...</p>
            </div>
          )}

          {load.status === "error" && (
            <div className="sw-state" role="alert">
              <Icon name="error" size={56} className="sw-error-icon" />
              <h2 className="sw-state-title">Could not load the podcast roster</h2>
              <p className="sw-dim">{load.message}</p>
              {load.forbidden && <p className="sw-dim">Roster control is restricted to StreamWatch admins. Ask an admin for access.</p>}
              <button type="button" className="btn btn--primary" onClick={reload}>
                Retry
              </button>
            </div>
          )}

          {loaded && (
            <RosterTable
              data={loaded}
              search={search}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onPage={setPage}
            />
          )}
        </section>

        {selectedId && (
          <RosterPanel key={selectedId} podcastId={selectedId} onClose={() => setSelectedId(null)} onChanged={onChanged} />
        )}
      </div>

      {addOpen && (
        <AddPodcastDialog
          onClose={() => setAddOpen(false)}
          onCreated={(res) => {
            setAddOpen(false);
            setSelectedId(res.podcast.id);
            onChanged(`Added ${res.podcast.name}.`, res.feedNotSaved);
          }}
        />
      )}
    </div>
  );

  if (!session) {
    return (
      <>
        <div className="sw-toolbar-inline">{toolbar}</div>
        {body}
      </>
    );
  }
  return (
    <Shell session={session} section="roster" toolbar={toolbar}>
      {body}
    </Shell>
  );
}

function RosterTable({
  data,
  search,
  selectedId,
  onSelect,
  onPage,
}: {
  data: RosterListResponse;
  search: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onPage: (page: number) => void;
}) {
  if (data.items.length === 0) {
    return (
      <div className="sw-state" role="status">
        <Icon name="inbox" size={48} className="sw-dim" />
        <h2 className="sw-state-title">{search.trim() ? `No podcasts match "${search.trim()}"` : "No podcasts on the roster"}</h2>
      </div>
    );
  }
  return (
    <>
      <div className="sw-table-wrap">
        <table className="sw-table sw-roster-table">
          <thead>
            <tr>
              <th className="sw-col-podcast">Podcast</th>
              <th>RSS feed</th>
              <th className="sw-col-status">Status</th>
              <th className="sw-col-updated">Updated</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((p) => (
              <tr
                key={p.id}
                className={`sw-row${p.id === selectedId ? " sw-row--selected" : ""}${p.isActive ? "" : " sw-row--inactive"}`}
                onClick={() => onSelect(p.id)}
                aria-selected={p.id === selectedId}
              >
                <td className="sw-col-podcast">
                  <button type="button" className="sw-rowlink" onClick={() => onSelect(p.id)}>
                    {p.displayName ?? p.name}
                  </button>
                  {p.displayName && <div className="sw-ep-people">{p.name}</div>}
                </td>
                <td className="sw-feed">{p.rssUrl ?? <span className="sw-ghost">No feed</span>}</td>
                <td className="sw-col-status">
                  <RosterStateChip podcast={p} />
                </td>
                <td className="sw-col-updated sw-dim">{when(p.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="sw-pager">
        <span className="sw-dim">
          {data.total} podcast{data.total === 1 ? "" : "s"}
          {data.totalPages > 1 ? ` · page ${data.page} of ${data.totalPages}` : ""}
        </span>
        {data.totalPages > 1 && (
          <span className="sw-pager-buttons">
            <button type="button" className="btn btn--secondary" disabled={data.page <= 1} onClick={() => onPage(data.page - 1)}>
              Previous
            </button>
            <button type="button" className="btn btn--secondary" disabled={data.page >= data.totalPages} onClick={() => onPage(data.page + 1)}>
              Next
            </button>
          </span>
        )}
      </div>
    </>
  );
}

// --- Add podcast -------------------------------------------------------------

export function AddPodcastDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (res: RosterWriteResponse) => void }) {
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [rssUrl, setRssUrl] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string; conflict: boolean } | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError({ message: "Enter the podcast name.", conflict: false });
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await sendJson<RosterWriteResponse>("/api/podcasts/roster", "POST", {
        name: name.trim(),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        ...(rssUrl.trim() ? { rssUrl: rssUrl.trim() } : {}),
        isActive,
      });
      onCreated(res);
    } catch (err) {
      const c = asClientError(err);
      if (c.kind !== "redirecting") setError({ message: c.message, conflict: c.status === 409 });
      setSaving(false);
    }
  }

  return (
    <div className="sw-tx-backdrop" onClick={onClose}>
      <form className="sw-tx sw-form-dialog" role="dialog" aria-modal="true" aria-labelledby="sw-add-h" onClick={(e) => e.stopPropagation()} onSubmit={submit} noValidate>
        <header className="sw-tx-head">
          <h2 id="sw-add-h" className="sw-panel-title">
            Add podcast
          </h2>
          <button type="button" className="btn--icon sw-iconbtn" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </header>
        <div className="sw-tx-body sw-form">
          <div className="form-group">
            <label className="form-label" htmlFor="sw-add-name">
              Name
            </label>
            <input id="sw-add-name" ref={nameRef} className="form-input" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="sw-add-rss">
              RSS feed URL
            </label>
            <input
              id="sw-add-rss"
              className="form-input"
              type="url"
              inputMode="url"
              placeholder="https://"
              value={rssUrl}
              onChange={(e) => setRssUrl(e.target.value)}
            />
            <p className="sw-form-hint">Required for an active podcast. The poller monitors this feed.</p>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="sw-add-notes">
              Notes
            </label>
            <textarea id="sw-add-notes" className="form-textarea" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <label className="sw-check">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            Active: start monitoring now
          </label>
          {error && (
            <div className={`sw-banner sw-banner--${error.conflict ? "warn" : "error"}`} role="alert">
              <Icon name={error.conflict ? "warning" : "error"} size={18} />
              <div>
                <span>{error.message}</span>
                {error.conflict && <span className="sw-dim">Edit or reactivate the existing podcast instead of adding a copy.</span>}
              </div>
            </div>
          )}
          <div className="sw-form-actions">
            <button type="button" className="btn btn--secondary" onClick={onClose} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? "Adding..." : "Add podcast"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

// --- Detail panel: edit, activate/deactivate, history ----------------------------

type PanelState = { status: "loading" } | { status: "error"; message: string } | { status: "loaded"; podcast: RosterPodcast };

export function RosterPanel({
  podcastId,
  onClose,
  onChanged,
}: {
  podcastId: string;
  onClose: () => void;
  onChanged: (text: string, feedNotSaved?: boolean) => void;
}) {
  const [state, setState] = useState<PanelState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    setState({ status: "loading" });
    getJson<RosterPodcast>(`/api/podcasts/roster/${encodeURIComponent(podcastId)}`, ctrl.signal)
      .then((podcast) => setState({ status: "loaded", podcast }))
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === "AbortError") return;
        const err = asClientError(e);
        if (err.kind !== "redirecting") setState({ status: "error", message: err.message });
      });
    return () => ctrl.abort();
  }, [podcastId, attempt]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("[role=dialog]")) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const podcast = state.status === "loaded" ? state.podcast : null;

  return (
    <aside className="sw-panel" aria-label="Podcast detail">
      <header className="sw-panel-head">
        <div>
          <div className="sw-panel-podcast">{podcast ? rosterState(podcast).label : "Podcast"}</div>
          <h2 className="sw-panel-title">{podcast ? podcast.displayName ?? podcast.name : state.status === "error" ? "Could not load this podcast" : "Loading..."}</h2>
        </div>
        <div className="sw-panel-actions">
          <button type="button" className="btn--icon sw-iconbtn" onClick={onClose} aria-label="Close podcast detail">
            <Icon name="close" />
          </button>
        </div>
      </header>
      <div className="sw-panel-scroll">
        {state.status === "loading" && (
          <div className="sw-state sw-state--compact" role="status">
            <div className="sw-spinner" aria-hidden="true" />
          </div>
        )}
        {state.status === "error" && (
          <div className="sw-state sw-state--compact" role="alert">
            <p className="sw-dim">{state.message}</p>
            <button type="button" className="btn btn--secondary" onClick={() => setAttempt((a) => a + 1)}>
              Retry
            </button>
          </div>
        )}
        {podcast && (
          <>
            <ActivationSection
              podcast={podcast}
              onUpdated={(p, text) => {
                setState({ status: "loaded", podcast: p });
                onChanged(text);
              }}
            />
            <EditSection
              // Remount on each new server version so the form shows what was saved.
              key={`${podcast.updatedAt ?? ""}|${podcast.name}|${podcast.notes ?? ""}|${podcast.rssUrl ?? ""}`}
              podcast={podcast}
              onSaved={(res) => {
                setState({ status: "loaded", podcast: res.podcast });
                onChanged(`Saved ${res.podcast.name}.`, res.feedNotSaved);
              }}
            />
            <HistorySection podcastId={podcast.id} />
          </>
        )}
      </div>
    </aside>
  );
}

function ActivationSection({ podcast, onUpdated }: { podcast: RosterPodcast; onUpdated: (p: RosterPodcast, text: string) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const s = rosterState(podcast);

  async function run(action: "activate" | "deactivate") {
    setBusy(true);
    setError(null);
    try {
      // Both route handlers answer the re-read Podcast (deactivate's own reply is only {id,status}).
      const p = await sendJson<RosterPodcast>(`/api/podcasts/roster/${encodeURIComponent(podcast.id)}/${action}`, "POST");
      setConfirming(false);
      onUpdated(p, action === "activate" ? `Activated ${p.name}.` : `Deactivated ${p.name}. Its episodes and history are kept.`);
    } catch (e) {
      const c = asClientError(e);
      if (c.kind !== "redirecting") setError(c.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="sw-psection" aria-labelledby="sw-roster-status-h">
      <div className="sw-psection-head">
        <h3 id="sw-roster-status-h" className="sw-psection-title">
          Roster status
        </h3>
        <RosterStateChip podcast={podcast} />
      </div>
      <p className="sw-pipeline-reason">{s.reason}</p>
      {podcast.deactivatedAt && !podcast.isActive && <p className="sw-pipeline-reason">Deactivated {when(podcast.deactivatedAt)}</p>}
      <div className="sw-form-actions sw-form-actions--start">
        {podcast.isActive ? (
          confirming ? (
            <>
              <span className="sw-dim">Stop monitoring {podcast.name}? Episodes, transcripts and history are kept.</span>
              <button type="button" className="btn btn--primary" onClick={() => void run("deactivate")} disabled={busy}>
                {busy ? "Deactivating..." : "Deactivate"}
              </button>
              <button type="button" className="btn btn--secondary" onClick={() => setConfirming(false)} disabled={busy}>
                Cancel
              </button>
            </>
          ) : (
            <button type="button" className="btn btn--secondary" onClick={() => setConfirming(true)}>
              Deactivate
            </button>
          )
        ) : (
          <button type="button" className="btn btn--primary" onClick={() => void run("activate")} disabled={busy}>
            {busy ? "Activating..." : "Reactivate"}
          </button>
        )}
      </div>
      {!podcast.isActive && !podcast.rssUrl && <p className="sw-form-hint">Add an RSS feed below before reactivating.</p>}
      {error && (
        <div className="sw-banner sw-banner--error" role="alert">
          <Icon name="error" size={18} />
          <div>{error}</div>
        </div>
      )}
    </section>
  );
}

function EditSection({ podcast, onSaved }: { podcast: RosterPodcast; onSaved: (res: RosterWriteResponse) => void }) {
  const [name, setName] = useState(podcast.name);
  const [notes, setNotes] = useState(podcast.notes ?? "");
  const [rssUrl, setRssUrl] = useState(podcast.rssUrl ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string; conflict: boolean } | null>(null);

  // Only changed fields are sent; the contract says to send rss_url only when it changed.
  const changes: Record<string, string> = {};
  if (name.trim() !== podcast.name) changes.name = name.trim();
  if (notes.trim() !== (podcast.notes ?? "")) changes.notes = notes.trim();
  if (rssUrl.trim() !== (podcast.rssUrl ?? "")) changes.rssUrl = rssUrl.trim();
  const clearingFeed = podcast.rssUrl !== null && rssUrl.trim() === "";
  const dirty = Object.keys(changes).length > 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!dirty || clearingFeed) return;
    if (!name.trim()) {
      setError({ message: "The podcast name cannot be empty.", conflict: false });
      return;
    }
    setSaving(true);
    setError(null);
    try {
      onSaved(await sendJson<RosterWriteResponse>(`/api/podcasts/roster/${encodeURIComponent(podcast.id)}`, "PATCH", changes));
    } catch (err) {
      const c = asClientError(err);
      if (c.kind !== "redirecting") setError({ message: c.message, conflict: c.status === 409 });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="sw-psection" aria-labelledby="sw-roster-edit-h">
      <h3 id="sw-roster-edit-h" className="sw-psection-title">
        Details
      </h3>
      <form className="sw-form" onSubmit={submit} noValidate>
        <div className="form-group">
          <label className="form-label" htmlFor="sw-edit-name">
            Name
          </label>
          <input id="sw-edit-name" className="form-input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="sw-edit-rss">
            RSS feed URL
          </label>
          <input id="sw-edit-rss" className="form-input" type="url" inputMode="url" placeholder="https://" value={rssUrl} onChange={(e) => setRssUrl(e.target.value)} />
          {clearingFeed ? (
            <p className="sw-form-hint sw-form-hint--warn" role="alert">
              A feed cannot be removed. To stop monitoring, deactivate the podcast.
            </p>
          ) : (
            <p className="sw-form-hint">The poller picks up feed changes within about a minute.</p>
          )}
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="sw-edit-notes">
            Notes
          </label>
          <textarea id="sw-edit-notes" className="form-textarea" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        {error && (
          <div className={`sw-banner sw-banner--${error.conflict ? "warn" : "error"}`} role="alert">
            <Icon name={error.conflict ? "warning" : "error"} size={18} />
            <div>{error.message}</div>
          </div>
        )}
        <div className="sw-form-actions sw-form-actions--start">
          <button type="submit" className="btn btn--primary" disabled={!dirty || clearingFeed || saving}>
            {saving ? "Saving..." : "Save changes"}
          </button>
        </div>
        <dl className="sw-details">
          <div>
            <dt>Podcast ID</dt>
            <dd className="sw-mono">{podcast.id}</dd>
          </div>
          <div>
            <dt>Added</dt>
            <dd>{when(podcast.createdAt)}</dd>
          </div>
        </dl>
      </form>
    </section>
  );
}

type HistoryState = { status: "loading" } | { status: "error"; message: string } | { status: "loaded"; data: RosterHistoryResponse };

function HistorySection({ podcastId }: { podcastId: string }) {
  const [page, setPage] = useState(1);
  const [state, setState] = useState<HistoryState>({ status: "loading" });

  useEffect(() => {
    const ctrl = new AbortController();
    setState({ status: "loading" });
    getJson<RosterHistoryResponse>(`/api/podcasts/roster/${encodeURIComponent(podcastId)}/episodes?page=${page}`, ctrl.signal)
      .then((data) => setState({ status: "loaded", data }))
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === "AbortError") return;
        const err = asClientError(e);
        if (err.kind !== "redirecting") setState({ status: "error", message: err.message });
      });
    return () => ctrl.abort();
  }, [podcastId, page]);

  return (
    <section className="sw-psection" aria-labelledby="sw-roster-history-h">
      <div className="sw-psection-head">
        <h3 id="sw-roster-history-h" className="sw-psection-title">
          Episode history
        </h3>
        {state.status === "loaded" && <span className="sw-badge">{state.data.total}</span>}
      </div>
      {state.status === "loading" && <p className="sw-dim">Loading episodes...</p>}
      {state.status === "error" && (
        <p className="sw-text-failed" role="alert">
          {state.message}
        </p>
      )}
      {state.status === "loaded" && state.data.items.length === 0 && <p className="sw-dim">No episodes recorded for this podcast.</p>}
      {state.status === "loaded" && state.data.items.length > 0 && (
        <>
          <ul className="sw-history">
            {state.data.items.map((e) => (
              <li key={e.id}>
                <a href={`/podcasts/daily-log?episode=${encodeURIComponent(e.id)}`} className="sw-history-title">
                  {e.title ?? <span className="sw-ghost">Untitled episode</span>}
                </a>
                <div className="sw-history-meta">
                  <span>Published {when(e.publishedAt)}</span>
                  <StatusChip status={e.processingStatus} />
                </div>
              </li>
            ))}
          </ul>
          {state.data.totalPages > 1 && (
            <div className="sw-pager">
              <span className="sw-dim">
                Page {state.data.page} of {state.data.totalPages}
              </span>
              <span className="sw-pager-buttons">
                <button type="button" className="btn btn--secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Newer
                </button>
                <button type="button" className="btn btn--secondary" disabled={page >= state.data.totalPages} onClick={() => setPage((p) => p + 1)}>
                  Older
                </button>
              </span>
            </div>
          )}
        </>
      )}
    </section>
  );
}
