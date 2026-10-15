"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { ClientApiError, getJson } from "@/lib/client";
import { describeCoverage } from "@/lib/coverage";
import { addDays, dayLabel, dayTzAbbreviation, formatClock, formatFull, isValidYmd, pacificYmd, tzAbbreviation, type Ymd } from "@/lib/pacific";
import { ARRIVED_STATUSES, deriveStatus, headlineCountDisplay, summarize, type ArrivedStatus, type DaySummary } from "@/lib/status";
import type { DailyLogResponse, DailyLogRow, SessionInfo } from "@/lib/types";
import { useHeadlineCounts } from "@/lib/useHeadlineCounts";
import { EpisodePanel } from "./EpisodePanel";
import { Icon } from "./icons";
import { Shell } from "./Shell";
import { DerivedStatusChip } from "./StatusChip";

type LoadState =
  | { status: "loading" }
  | { status: "loaded"; data: DailyLogResponse }
  | { status: "error"; message: string; forbidden: boolean };

type Filter = "All" | ArrivedStatus;
type SortDir = "desc" | "asc";

/** Every whitespace-separated term must appear in podcast name, title, description or guest names. */
export function matchesSearch(row: DailyLogRow, query: string): boolean {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = [row.podcastName, row.title, row.description, ...row.guestNames].filter(Boolean).join(" ").toLowerCase();
  return terms.every((t) => haystack.includes(t));
}

function writeUrl(day: Ymd, today: Ymd, episodeId: string | null) {
  const params = new URLSearchParams();
  if (day !== today) params.set("date", day);
  if (episodeId) params.set("episode", episodeId);
  const qs = params.toString();
  window.history.replaceState(null, "", `/podcasts/daily-log${qs ? `?${qs}` : ""}`);
}

export function DailyLog({
  session,
  initialDay,
  initialEpisodeId,
  nowIso,
}: {
  /** Renders inside the app shell when set; tests render the log alone. */
  session?: SessionInfo;
  initialDay: Ymd;
  initialEpisodeId: string | null;
  nowIso: string;
}) {
  const [today, setToday] = useState<Ymd>(() => pacificYmd(new Date(nowIso)));
  const [day, setDay] = useState<Ymd>(initialDay);
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("All");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [selectedId, setSelectedId] = useState<string | null>(initialEpisodeId);
  // Panel width preference; kept across episode changes and closing the panel.
  const [panelExpanded, setPanelExpanded] = useState(false);
  const [deepLinked, setDeepLinked] = useState<DailyLogRow | null>(null);
  const [deepLinkError, setDeepLinkError] = useState<string | null>(null);
  const requestSeq = useRef(0);
  const dateInput = useRef<HTMLInputElement>(null);
  const dataDay = load.status === "loaded" ? load.data.day : null;

  const fetchDay = useCallback(async (target: Ymd, mode: "replace" | "refresh") => {
    const seq = ++requestSeq.current;
    setToday(pacificYmd(new Date()));
    if (mode === "replace") setLoad({ status: "loading" });
    else setRefreshing(true);
    setRefreshError(null);
    try {
      const data = await getJson<DailyLogResponse>(`/api/podcasts/daily-log?date=${target}`);
      if (seq !== requestSeq.current) return;
      setLoad({ status: "loaded", data });
    } catch (e) {
      if (seq !== requestSeq.current) return;
      const err = e instanceof ClientApiError ? e : new ClientApiError(0, "upstream", String(e));
      if (err.kind === "redirecting") return;
      // A failed refresh keeps the last good result on screen, labeled with
      // its time; a failed first load shows an error, never an empty log.
      if (mode === "refresh") setRefreshError(err.message);
      else setLoad({ status: "error", message: err.message, forbidden: err.status === 403 });
    } finally {
      if (seq === requestSeq.current) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchDay(day, "replace");
  }, [day, fetchDay]);

  useEffect(() => {
    writeUrl(day, today, selectedId);
  }, [day, today, selectedId]);

  const rows = useMemo(() => (load.status === "loaded" ? load.data.rows : []), [load]);
  const rowIds = useMemo(() => rows.map((r) => r.id), [rows]);
  const { counts, record } = useHeadlineCounts(rowIds, load.status === "loaded" ? load.data.generatedAt : null);
  const selectedRow = rows.find((r) => r.id === selectedId) ?? (deepLinked?.id === selectedId ? deepLinked : null);

  // Deep link to an episode that did not arrive on the loaded day.
  useEffect(() => {
    if (!selectedId || load.status !== "loaded" || rows.some((r) => r.id === selectedId) || deepLinked?.id === selectedId) return;
    const ctrl = new AbortController();
    setDeepLinkError(null);
    getJson<DailyLogRow>(`/api/podcasts/episodes/${encodeURIComponent(selectedId)}`, ctrl.signal)
      .then(setDeepLinked)
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === "AbortError") return;
        setDeepLinkError(e instanceof Error ? e.message : String(e));
      });
    return () => ctrl.abort();
  }, [selectedId, load.status, rows, deepLinked?.id]);

  const closePanel = useCallback(() => setSelectedId(null), []);
  const togglePanelSize = useCallback(() => setPanelExpanded((v) => !v), []);

  function goTo(target: Ymd) {
    if (!isValidYmd(target) || target > today) return;
    setSelectedId(null);
    setDay(target);
  }

  function openPicker() {
    const input = dateInput.current;
    if (!input) return;
    try {
      input.showPicker();
    } catch {
      input.focus();
    }
  }

  const busy = load.status === "loading" || refreshing;
  const tz = dayTzAbbreviation(day);
  const loaded = load.status === "loaded" && dataDay === day ? load.data : null;
  const summary = useMemo(() => summarize(rows, counts), [rows, counts]);

  const toolbar = (
    <>
      <div className="search-bar sw-search">
        <Icon name="search" className="search-bar-icon" />
        <input
          className="search-bar-input"
          type="search"
          placeholder="Search podcasts, episodes, or guests..."
          aria-label="Search this day's arrivals"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="sw-datebox" role="group" aria-label="Pacific date">
        <button type="button" className="btn--icon sw-iconbtn" onClick={() => goTo(addDays(day, -1))} disabled={busy} aria-label="Previous day" title="Previous day">
          <Icon name="chevronLeft" />
        </button>
        <div className="sw-date">
          <button type="button" className="sw-date-label" onClick={openPicker} disabled={busy} aria-label={`Choose Pacific date, currently ${dayLabel(day)}`}>
            <Icon name="calendar" size={16} className="sw-dim" />
            <span>{dayLabel(day)}</span>
            <span className="sw-date-tz">({tz})</span>
          </button>
          <input
            ref={dateInput}
            className="sw-date-input"
            type="date"
            value={day}
            max={today}
            onChange={(e) => goTo(e.target.value)}
            disabled={busy}
            aria-label="Pacific date"
            tabIndex={-1}
          />
        </div>
        <button type="button" className="btn--icon sw-iconbtn" onClick={() => goTo(addDays(day, 1))} disabled={busy || day >= today} aria-label="Next day" title="Next day">
          <Icon name="chevronRight" />
        </button>
      </div>
      {day !== today && (
        <button type="button" className="btn btn--ghost sw-today" onClick={() => goTo(today)} disabled={busy}>
          Today
        </button>
      )}
      <button
        type="button"
        className="btn--icon sw-iconbtn sw-iconbtn--boxed"
        onClick={() => void fetchDay(day, load.status === "loaded" ? "refresh" : "replace")}
        disabled={busy}
        aria-label="Refresh"
        title="Refresh"
      >
        <Icon name="refresh" className={refreshing ? "sw-spin" : undefined} />
      </button>
    </>
  );

  const body = (
    <div className="sw-page">
      {loaded && <SummaryRow data={loaded} summary={summary} />}

      <div className={`sw-board${selectedId ? ` sw-board--with-panel${panelExpanded ? " sw-board--panel-expanded" : ""}` : ""}`}>
        <section className="sw-board-main" aria-label="Daily podcast log">
          {load.status === "loading" && (
            <>
              <PageHeading day={day} />
              <div className="sw-state" role="status">
                <div className="sw-spinner" aria-hidden="true" />
                <p className="sw-dim">Loading episodes for {dayLabel(day)}...</p>
              </div>
            </>
          )}

          {load.status === "error" && (
            <>
              <PageHeading day={day} />
              <div className="sw-state" role="alert">
                <Icon name="error" size={56} className="sw-error-icon" />
                <h2 className="sw-state-title">Could not load the episode log</h2>
                <p className="sw-dim">{load.message}</p>
                <p className="sw-dim">
                  {load.forbidden
                    ? "Podcast episodes are restricted to StreamWatch admins. Ask an admin for access."
                    : "No episode data was received, so this is not a monitoring result."}
                </p>
                <button type="button" className="btn btn--primary" onClick={() => void fetchDay(day, "replace")}>
                  Retry
                </button>
              </div>
            </>
          )}

          {loaded && (
            <LoadedLog
              data={loaded}
              summary={summary}
              counts={counts}
              query={query}
              onClearQuery={() => setQuery("")}
              filter={filter}
              onFilter={setFilter}
              sortDir={sortDir}
              onToggleSort={() => setSortDir((d) => (d === "desc" ? "asc" : "desc"))}
              selectedId={selectedId}
              onSelect={setSelectedId}
              refreshError={refreshError}
              refreshing={refreshing}
            />
          )}
        </section>

        {selectedId && selectedRow && (
          <EpisodePanel
            key={selectedRow.id}
            episode={selectedRow}
            count={counts.get(selectedRow.id)}
            onCount={(c) => record(selectedRow.id, c)}
            onClose={closePanel}
            expanded={panelExpanded}
            onToggleExpanded={togglePanelSize}
          />
        )}
        {selectedId && !selectedRow && load.status === "loaded" && (
          <aside className="sw-panel" aria-label="Episode detail">
            <div className="sw-state sw-state--compact" role={deepLinkError ? "alert" : "status"}>
              {deepLinkError ? (
                <>
                  <h3>Could not load this episode</h3>
                  <p className="sw-dim">{deepLinkError}</p>
                </>
              ) : (
                <p className="sw-dim">Loading episode...</p>
              )}
              <button type="button" className="btn btn--secondary" onClick={closePanel}>
                Close
              </button>
            </div>
          </aside>
        )}
      </div>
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
    <Shell session={session} toolbar={toolbar}>
      {body}
    </Shell>
  );
}

function PageHeading({ day, children }: { day: Ymd; children?: ReactNode }) {
  return (
    <div className="sw-heading">
      <h1 className="sw-title">Daily Podcast Log</h1>
      {children ?? <p className="sw-subtitle">{dayLabel(day)} (Pacific)</p>}
    </div>
  );
}

function StatCard({ value, label, sub, tone, title, testId }: { value: string; label: string; sub: string; tone: string; title?: string; testId: string }) {
  return (
    <div className={`sw-stat sw-stat--${tone}`} title={title} data-testid={testId}>
      <div className="sw-stat-top">
        <span className="sw-stat-value">{value}</span>
        <span className="sw-stat-label">{label}</span>
      </div>
      <div className="sw-stat-sub">{sub}</div>
    </div>
  );
}

const NO_SCHEDULE =
  "The StreamWatch API has per-show schedule slots but no cross-show expected-today feed and no episode-to-schedule matching, so expected and late shows cannot be counted truthfully.";

function SummaryRow({ data, summary }: { data: DailyLogResponse; summary: DaySummary }) {
  const [open, setOpen] = useState(false);
  const coverage = describeCoverage(data.coverage);
  const partial = coverage.level !== "complete";
  const c = data.coverage;
  const checking = summary.unknown;

  return (
    <div className="sw-summary-wrap">
      <div className="sw-stats">
        <StatCard testId="stat-expected" value="—" label="Expected" sub="Schedule feed unavailable" tone="unavailable" title={NO_SCHEDULE} />
        <StatCard testId="stat-arrived" value={String(summary.arrived)} label="Arrived" sub={partial ? "Detected in checked slice" : "Episodes detected"} tone="arrived" />
        <StatCard
          testId="stat-with-headlines"
          value={String(summary.withHeadlines)}
          label="With Headlines"
          sub={checking > 0 ? `Headlines returned · ${checking} unknown` : "Headlines returned, not yet reviewed"}
          tone="with-headlines"
          title={`Episodes whose headline check returned one or more generated headlines. Not a usability or approval claim.${checking > 0 ? ` ${checking} ${checking === 1 ? "episode's" : "episodes'"} headline count is unknown (still checking or the check failed).` : ""}`}
        />
        <StatCard testId="stat-late" value="—" label="Late" sub="Schedule matching unavailable" tone="unavailable" title={NO_SCHEDULE} />
        <button
          type="button"
          className={`sw-coverage${partial ? " sw-coverage--warn" : ""}`}
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls="sw-coverage-details"
          data-testid="coverage"
        >
          {partial ? <Icon name="warning" size={22} /> : <Icon name="info" size={22} />}
          <span className="sw-coverage-text">
            <span className="sw-coverage-link">{open ? "Hide coverage details" : "View coverage details"}</span>
            <span className="sw-coverage-title">{partial ? "Coverage incomplete" : "Coverage complete"}</span>
            <span className="sw-coverage-sub">
              Checked {c.scanned.toLocaleString("en-US")} of {c.total.toLocaleString("en-US")} most recently published
            </span>
          </span>
          <Icon name={open ? "expandMore" : "chevronRight"} />
        </button>
      </div>
      {open && (
        <div id="sw-coverage-details" className={`sw-banner ${partial ? "sw-banner--warn" : "sw-banner--ok"}`} role="region" aria-label="Coverage details">
          <div>
            {coverage.lines.map((l) => (
              <div key={l}>{l}</div>
            ))}
            <div>Expected and Late: {NO_SCHEDULE}</div>
          </div>
        </div>
      )}
    </div>
  );
}

function LoadedLog({
  data,
  summary,
  counts,
  query,
  onClearQuery,
  filter,
  onFilter,
  sortDir,
  onToggleSort,
  selectedId,
  onSelect,
  refreshError,
  refreshing,
}: {
  data: DailyLogResponse;
  summary: DaySummary;
  counts: ReturnType<typeof useHeadlineCounts>["counts"];
  query: string;
  onClearQuery: () => void;
  filter: Filter;
  onFilter: (f: Filter) => void;
  sortDir: SortDir;
  onToggleSort: () => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  refreshError: string | null;
  refreshing: boolean;
}) {
  const generated = new Date(data.generatedAt);
  const n = data.rows.length;
  const anyFallback = data.rows.some((r) => r.arrivalFromCreatedAt);

  const derived = useMemo(() => new Map(data.rows.map((r) => [r.id, deriveStatus(r, counts.get(r.id))])), [data.rows, counts]);
  const visible = useMemo(() => {
    const list = data.rows.filter((r) => matchesSearch(r, query) && (filter === "All" || derived.get(r.id)?.status === filter));
    const dir = sortDir === "desc" ? -1 : 1;
    return [...list].sort((a, b) => dir * (Date.parse(a.arrivedAt) - Date.parse(b.arrivedAt)) || a.id.localeCompare(b.id));
  }, [data.rows, query, filter, derived, sortDir]);

  const filters: [Filter, number][] = [["All", n], ...ARRIVED_STATUSES.map((s) => [s, summary.byStatus[s]] as [Filter, number])];

  return (
    <>
      <div className="sw-head">
        <PageHeading day={data.day}>
          <p className="sw-subtitle">
            <strong>{n}</strong> arrived <span aria-hidden="true">•</span> <strong className="sw-text-headlines">{summary.withHeadlines}</strong> with headlines
            {summary.byStatus.Failed > 0 && (
              <>
                {" "}
                <span aria-hidden="true">•</span> <strong className="sw-text-failed">{summary.byStatus.Failed}</strong> failed
              </>
            )}
            {query.trim() && (
              <span className="sw-dim">
                {" "}
                · {visible.length} matching &ldquo;{query.trim()}&rdquo;
              </span>
            )}
          </p>
          <p className="sw-caption">
            {dayLabel(data.day)}. Times are Pacific; Time is when StreamWatch first detected the episode. Updated {formatClock(generated)} {tzAbbreviation(generated)}
            {refreshing ? " · Refreshing..." : ""}.{anyFallback && " * = detection time not recorded; record creation time shown."}
          </p>
        </PageHeading>
        <div className="sw-filters" role="group" aria-label="Filter by status">
          {filters.map(([f, count]) => (
            <button
              key={f}
              type="button"
              className={`sw-filter${filter === f ? " sw-filter--active" : ""}${f === "Failed" && count > 0 ? " sw-filter--alert" : ""}`}
              aria-pressed={filter === f}
              onClick={() => onFilter(f)}
            >
              {f} <span className="sw-filter-count">({count})</span>
            </button>
          ))}
        </div>
      </div>

      {refreshError && (
        <div className="sw-banner sw-banner--error" role="alert">
          <Icon name="error" size={16} /> Refresh failed: {refreshError}. Showing results from {formatClock(generated)} {tzAbbreviation(generated)}.
        </div>
      )}
      {data.podcastNamesError && (
        <div className="sw-banner sw-banner--warn" role="status">
          <Icon name="warning" size={16} /> Podcast names could not be loaded ({data.podcastNamesError}). Episodes are shown with &ldquo;Unknown podcast&rdquo;.
        </div>
      )}

      {n === 0 ? (
        <div className="sw-state">
          <Icon name="inbox" size={56} className="sw-ghost" />
          <h2 className="sw-state-title">No episodes recorded as arriving on {dayLabel(data.day)} (Pacific)</h2>
          <p className="sw-dim">{describeCoverage(data.coverage).lines[0]}</p>
        </div>
      ) : visible.length === 0 ? (
        <div className="sw-state">
          <Icon name="search" size={56} className="sw-ghost" />
          <h2 className="sw-state-title">
            {query.trim() ? <>No arrivals on this day match &ldquo;{query.trim()}&rdquo;</> : <>No episodes with status {filter} on this day</>}
            {query.trim() && filter !== "All" && <> with status {filter}</>}
          </h2>
          <p className="sw-dim">Search covers podcast name, episode title, description and guest names for the {n} loaded arrivals.</p>
          <div className="sw-state-actions">
            {query.trim() && (
              <button type="button" className="btn btn--secondary" onClick={onClearQuery}>
                Clear search
              </button>
            )}
            {filter !== "All" && (
              <button type="button" className="btn btn--secondary" onClick={() => onFilter("All")}>
                Show all
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="sw-table-wrap">
          <table className="tmz-table sw-table">
            <thead>
              <tr>
                <th className="sw-col-num">#</th>
                <th className="sw-col-podcast">Podcast</th>
                <th>Episode / People</th>
                <th className="sw-col-time" aria-sort={sortDir === "desc" ? "descending" : "ascending"}>
                  <button type="button" className="sw-sort" onClick={onToggleSort} title={sortDir === "desc" ? "Newest detected first" : "Oldest detected first"}>
                    Time (PT) <Icon name={sortDir === "desc" ? "arrowDownward" : "arrowUpward"} size={14} />
                  </button>
                </th>
                <th className="sw-col-status">Status</th>
                <th className="sw-col-count">Headlines</th>
                <th className="sw-col-open" aria-label="Open" />
              </tr>
            </thead>
            <tbody>
              {visible.map((r, i) => {
                const arrived = new Date(r.arrivedAt);
                const selected = r.id === selectedId;
                const status = derived.get(r.id)!;
                const shown = headlineCountDisplay(counts.get(r.id));
                return (
                  <tr
                    key={r.id}
                    className={selected ? "sw-row sw-row--selected" : "sw-row"}
                    onClick={() => onSelect(r.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelect(r.id);
                      }
                    }}
                    tabIndex={0}
                    aria-selected={selected}
                    aria-label={`${r.podcastName ?? "Unknown podcast"}: ${r.title ?? "Untitled episode"}`}
                  >
                    <td className="sw-col-num sw-dim">{i + 1}</td>
                    <td className="sw-col-podcast">
                      <span className="sw-clamp">{r.podcastName ?? <span className="sw-dim">Unknown podcast</span>}</span>
                    </td>
                    <td className="sw-col-episode">
                      <div className="sw-ep-title" title={r.title ?? undefined}>
                        {r.title ?? <span className="sw-dim">Untitled episode</span>}
                      </div>
                      {r.guestNames.length > 0 && (
                        <div className="sw-ep-people" title="Guests from the episode record">
                          {r.guestNames.join(" · ")}
                        </div>
                      )}
                    </td>
                    <td className="sw-col-time sw-mono" title={`Detected ${formatFull(arrived)}`} data-testid="time">
                      {formatClock(arrived)}
                      {r.arrivalFromCreatedAt && " *"}
                    </td>
                    <td className="sw-col-status">
                      <DerivedStatusChip status={status.status} reason={status.reason} />
                    </td>
                    <td className={`sw-col-count sw-mono${shown.known ? "" : " sw-dim"}`} title={shown.title} data-testid="headline-count">
                      {shown.text}
                    </td>
                    <td className="sw-col-open sw-dim">
                      <Icon name="chevronRight" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
