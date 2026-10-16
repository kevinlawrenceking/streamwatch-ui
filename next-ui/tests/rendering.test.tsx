import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DailyLog } from "@/components/DailyLog";
import { EpisodePanel } from "@/components/EpisodePanel";
import type { DailyLogResponse, DailyLogRow, HeadlinesResponse } from "@/lib/types";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const row: DailyLogRow = {
  id: "3f2b1c9e-8a7d-4e6f-9b1a-2c3d4e5f6a7b",
  podcastId: "p1",
  podcastName: "Backstage Hour",
  title: "After the finale",
  description: "Cast reunion",
  arrivedAt: "2026-10-08T18:13:12.000Z",
  arrivalFromCreatedAt: false,
  publishedAt: "2026-10-08T18:12:12.000Z",
  processingStatus: "completed",
  transcriptStatus: "completed",
  headlineStatus: "pending",
  notificationStatus: null,
  source: "rss",
  platformType: "audio",
  youtubeVideoId: "abc123",
  platformEpisodeUrl: "javascript:alert(1)",
  guestNames: [],
};

const row2: DailyLogRow = {
  ...row,
  id: "11111111-2222-4333-8444-555555555555",
  podcastName: "On the Record",
  title: "The comeback",
  description: null,
  arrivedAt: "2026-10-08T17:41:12.000Z",
  publishedAt: "2026-10-07T21:05:00.000Z",
  processingStatus: "transcribed",
  guestNames: ["Dana Reyes", "Sam Ortiz"],
};

const twoHeadlines: HeadlinesResponse = {
  episodeId: row.id,
  source: "headline-board",
  sourceNote: null,
  headlines: [
    { key: "a", rank: 1, headline: "Actor reveals why he walked away", timecode: "12:42", heatBand: "red", signals: ["Direct Quote"], needsVerification: true, factStatement: null, quote: "I had to leave", status: null, speaker: null, sensitivity: null },
    { key: "b", rank: 2, headline: "The audition that almost ended his career", timecode: null, heatBand: "blue", signals: [], needsVerification: false, factStatement: "He nearly quit in 2019.", quote: null, status: null, speaker: null, sensitivity: null },
  ],
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const upstream500 = () => jsonResponse({ error: { status: 500, kind: "upstream", message: "Internal server error" } }, 500);

describe("EpisodePanel headline rendering", () => {
  it("renders the actual generated headlines and timecodes even when headline_status is pending", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(twoHeadlines)));
    render(<EpisodePanel episode={row} onClose={() => {}} />);

    expect(await screen.findByText("Actor reveals why he walked away")).toBeInTheDocument();
    expect(screen.getByText("2 available")).toBeInTheDocument();
    const cards = screen.getAllByRole("article");
    expect(within(cards[0]).getByTestId("timecode")).toHaveTextContent("12:42 approx start");
    expect(within(cards[0]).getByText("Needs Verification")).toBeInTheDocument();
    expect(within(cards[0]).getByText("Heat High")).toBeInTheDocument();
    expect(within(cards[1]).getByTestId("timecode")).toHaveTextContent("Timecode unavailable");
    expect(within(cards[1]).getByText("He nearly quit in 2019.")).toBeInTheDocument();
    // Editorial state is shown as review state, separately from headline existence.
    expect(screen.getByText("Headline review")).toBeInTheDocument();
    expect(screen.getByText("PENDING")).toBeInTheDocument();
    expect(screen.getByTestId("derived-status")).toHaveTextContent("Headlines Found");
  });

  it("links YouTube by matched video id, refuses non-http episode URLs, and does not report zero headlines as found", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ episodeId: row.id, source: "headline-board", sourceNote: null, headlines: [] })));
    render(<EpisodePanel episode={row} onClose={() => {}} />);
    await screen.findByText("No generated headlines returned");
    expect(screen.getByRole("link", { name: /Open on YouTube/ })).toHaveAttribute("href", "https://www.youtube.com/watch?v=abc123");
    expect(screen.queryByRole("link", { name: /Episode page/ })).toBeNull();
    expect(screen.getByText("0 available")).toBeInTheDocument();
    expect(screen.getByTestId("derived-status")).toHaveTextContent("Detected");
  });

  it("shows the fallback-source note for headline-candidates", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          episodeId: row.id,
          source: "headline-candidates",
          sourceNote: "This API has no headline-board route, so these are the raw generated candidates in creation order. Status is the editorial review state.",
          headlines: [{ key: "c1", rank: null, headline: "Generated but pending", timecode: "21:21", heatBand: null, signals: [], needsVerification: null, factStatement: null, quote: null, status: "pending", speaker: "Host", sensitivity: null }],
        }),
      ),
    );
    render(<EpisodePanel episode={row} onClose={() => {}} />);
    expect(await screen.findByText("Generated but pending")).toBeInTheDocument();
    expect(screen.getByText(/no headline-board route/)).toBeInTheDocument();
    expect(screen.getByTestId("timecode")).toHaveTextContent("21:21 approx start · Host");
    expect(screen.getByTestId("derived-status")).toHaveTextContent("Headlines Found");
  });

  it("shows an error, not 'no headlines', when the request fails", async () => {
    const onCount = vi.fn();
    vi.stubGlobal("fetch", vi.fn(async () => upstream500()));
    render(<EpisodePanel episode={row} onCount={onCount} onClose={() => {}} />);
    expect(await screen.findByText("Could not load headlines")).toBeInTheDocument();
    expect(screen.getByText("Internal server error")).toBeInTheDocument();
    expect(screen.getByText(/does not mean the episode has no headlines/)).toBeInTheDocument();
    expect(screen.queryByText("No generated headlines returned")).toBeNull();
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect(screen.getByTestId("derived-status")).not.toHaveTextContent("Headlines Found");
    expect(onCount).toHaveBeenCalledWith({ state: "error", message: "Internal server error" });
  });

  it("shows arrived and published times with relative age, the full title, guests and the episode id", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-08T20:00:00.000Z"));
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ ...twoHeadlines, episodeId: row2.id })));
    render(<EpisodePanel episode={row2} onClose={() => {}} />);
    await screen.findByText("2 available");
    expect(screen.getByText("10:41:12 AM")).toBeInTheDocument();
    expect(screen.getByText("2h 18m ago")).toBeInTheDocument();
    // Published on a different Pacific day shows the date.
    expect(screen.getByText("Oct 7, 2:05 PM")).toBeInTheDocument();
    expect(screen.getByText("The comeback")).toBeInTheDocument();
    expect(screen.getByText("Dana Reyes, Sam Ortiz")).toBeInTheDocument();
    expect(screen.getByText(row2.id)).toBeInTheDocument();
  });

  it("keeps the status and editorial review visible and tucks processing details into a collapsed section", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(twoHeadlines)));
    render(<EpisodePanel episode={row} onClose={() => {}} />);
    await screen.findByText("2 available");
    expect(screen.getByTestId("derived-status")).toHaveTextContent("Headlines Found");
    expect(screen.getByText("Headline review")).toBeVisible();
    expect(screen.getByText("Editorial approval, not headline availability")).toBeVisible();
    const details = screen.getByText("Processing details").closest("details");
    expect(details).not.toHaveAttribute("open");
    expect(within(details!).getByText("Processing")).toBeInTheDocument();
    expect(within(details!).getByText("Transcript")).toBeInTheDocument();
  });

  it("offers Expand and Restore from the keyboard only when the host can resize the panel", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(twoHeadlines)));
    const { rerender } = render(<EpisodePanel episode={row} onClose={() => {}} />);
    await screen.findByText("2 available");
    expect(screen.queryByTestId("panel-size")).toBeNull();

    const toggle = vi.fn();
    rerender(<EpisodePanel episode={row} onClose={() => {}} expanded={false} onToggleExpanded={toggle} />);
    const expand = screen.getByRole("button", { name: "Expand episode panel" });
    expect(expand).toHaveTextContent("Expand");
    expand.focus();
    await userEvent.keyboard("{Enter}");
    expect(toggle).toHaveBeenCalledTimes(1);

    rerender(<EpisodePanel episode={row} onClose={() => {}} expanded onToggleExpanded={toggle} />);
    const restore = screen.getByRole("button", { name: "Restore episode panel width" });
    expect(restore).toHaveTextContent("Restore");
    restore.focus();
    await userEvent.keyboard(" ");
    expect(toggle).toHaveBeenCalledTimes(2);
    // Resizing does not refetch or drop the loaded headlines.
    expect(screen.getByText("Actor reveals why he walked away")).toBeInTheDocument();
  });
});

describe("EpisodePanel transcript viewer", () => {
  it("loads the transcript only when opened, and Escape closes the viewer before the panel", async () => {
    const tx = { episodeId: row.id, variant: "deepgram_timed_v1", timed: true, wordCount: 5, segments: [{ start: "1:05", text: "Welcome back to the show." }] };
    const fetchMock = vi.fn(async (url: string) => jsonResponse(String(url).endsWith("/transcript") ? tx : twoHeadlines));
    vi.stubGlobal("fetch", fetchMock);
    const onClose = vi.fn();
    render(<EpisodePanel episode={row} onClose={onClose} />);
    await screen.findByText("2 available");
    const txCalls = () => fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/transcript")).length;
    expect(txCalls()).toBe(0);

    await userEvent.click(screen.getByRole("button", { name: "View transcript" }));
    const dialog = await screen.findByRole("dialog", { name: "Transcript" });
    expect(await within(dialog).findByText("Welcome back to the show.")).toBeInTheDocument();
    expect(within(dialog).getByText("1:05")).toBeInTheDocument();
    expect(within(dialog).getByText("After the finale")).toBeInTheDocument();
    expect(txCalls()).toBe(1);

    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    // Headlines are untouched by the viewer.
    expect(screen.getByText("Actor reveals why he walked away")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows unavailable and error states without inventing text", async () => {
    const empty = { episodeId: row.id, variant: null, timed: false, wordCount: 0, segments: [] };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (String(url).endsWith("/transcript") ? jsonResponse(empty) : jsonResponse(twoHeadlines))));
    const { unmount } = render(<EpisodePanel episode={row} onClose={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "View transcript" }));
    expect(await screen.findByText("No transcript saved")).toBeInTheDocument();
    unmount();

    vi.stubGlobal("fetch", vi.fn(async (url: string) => (String(url).endsWith("/transcript") ? jsonResponse({ error: { status: 403, kind: "forbidden", message: "admin access required" } }, 403) : jsonResponse(twoHeadlines))));
    render(<EpisodePanel episode={row} onClose={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "View transcript" }));
    expect(await screen.findByText("Transcript could not be loaded")).toBeInTheDocument();
    expect(screen.getByText("Transcripts are restricted to StreamWatch admins.")).toBeInTheDocument();
  });
});

describe("DailyLog view", () => {
  const loaded: DailyLogResponse = {
    day: "2026-10-08",
    dayStart: "2026-10-08T07:00:00.000Z",
    dayEnd: "2026-10-09T07:00:00.000Z",
    generatedAt: "2026-10-08T18:22:12.000Z",
    rows: [row, row2],
    coverage: { scanned: 300, total: 4210, exhausted: false, publishedFloor: "2026-10-01T12:00:00.000Z", publishedCeiling: null, pageLimit: 10 },
    podcastNamesError: null,
  };

  /** Daily log JSON, headlines per episode id; any other id gets a 500. */
  function api(headlines: Record<string, HeadlinesResponse | "fail">, log: DailyLogResponse = loaded) {
    return vi.fn(async (url: string) => {
      const m = /\/episodes\/([^/]+)\/headlines/.exec(url);
      if (m) {
        const h = headlines[decodeURIComponent(m[1])];
        return h && h !== "fail" ? jsonResponse(h) : upstream500();
      }
      return jsonResponse(log);
    });
  }

  const renderLog = () => render(<DailyLog initialDay="2026-10-08" initialEpisodeId={null} nowIso="2026-10-08T20:00:00.000Z" />);
  const bodyRows = () => screen.getAllByRole("row").slice(1);
  /** The summary renders only once the day has loaded (the heading also shows while loading). */
  const loadedLog = () => screen.findByTestId("stat-arrived");

  it("renders the five-column table with detection time, newest first", async () => {
    vi.stubGlobal("fetch", api({ [row.id]: twoHeadlines }));
    renderLog();
    await loadedLog();
    expect(screen.getByRole("heading", { name: "Daily Podcast Log" })).toBeInTheDocument();
    for (const name of ["Podcast", "Episode / People", "Time (PT)", "Status", "Headlines"]) {
      expect(screen.getByRole("columnheader", { name })).toBeInTheDocument();
    }
    expect(screen.queryByRole("columnheader", { name: /Published/ })).toBeNull();
    const rows = bodyRows();
    expect(within(rows[0]).getByTestId("time")).toHaveTextContent("11:13 AM");
    expect(within(rows[1]).getByTestId("time")).toHaveTextContent("10:41 AM");
    expect(within(rows[1]).getByText("Dana Reyes · Sam Ortiz")).toBeInTheDocument();
  });

  it("derives Headlines Found only from returned headlines and never shows an unknown count as zero", async () => {
    vi.stubGlobal("fetch", api({ [row.id]: twoHeadlines, [row2.id]: "fail" }));
    renderLog();
    await loadedLog();
    await waitFor(() => expect(within(bodyRows()[0]).getByTestId("headline-count")).toHaveTextContent("2"));
    await waitFor(() => expect(within(bodyRows()[1]).getByTestId("headline-count")).toHaveTextContent("—"));
    expect(within(bodyRows()[0]).getByTestId("derived-status")).toHaveTextContent("Headlines Found");
    // headline_status is "pending" on both rows; the failed check is not zero and not Headlines Found.
    expect(within(bodyRows()[1]).getByTestId("headline-count")).not.toHaveTextContent("0");
    expect(within(bodyRows()[1]).getByTestId("derived-status")).toHaveTextContent("Processing");
    expect(screen.getByTestId("stat-with-headlines")).toHaveTextContent("1With Headlines");
    expect(screen.getByTestId("stat-with-headlines")).toHaveTextContent("1 unknown");
    // The provisional label never claims readiness.
    expect(screen.queryByText(/\bReady\b/)).toBeNull();
    expect(screen.getByTestId("stat-arrived")).toHaveTextContent("2Arrived");
  });

  it("shows a known zero as 0 and keeps that episode out of Headlines Found", async () => {
    vi.stubGlobal("fetch", api({ [row.id]: { ...twoHeadlines, headlines: [] }, [row2.id]: { ...twoHeadlines, episodeId: row2.id } }));
    renderLog();
    await loadedLog();
    await waitFor(() => expect(within(bodyRows()[0]).getByTestId("headline-count")).toHaveTextContent("0"));
    expect(within(bodyRows()[0]).getByTestId("derived-status")).toHaveTextContent("Detected");
    await waitFor(() => expect(within(bodyRows()[1]).getByTestId("derived-status")).toHaveTextContent("Headlines Found"));
  });

  it("marks Expected and Late as unavailable instead of inventing schedule counts", async () => {
    vi.stubGlobal("fetch", api({}));
    renderLog();
    await loadedLog();
    expect(screen.getByTestId("stat-expected")).toHaveTextContent("—Expected");
    expect(screen.getByTestId("stat-expected")).toHaveTextContent("Schedule feed unavailable");
    expect(screen.getByTestId("stat-late")).toHaveTextContent("—Late");
    expect(screen.queryByText(/Awaiting/)).toBeNull();
  });

  it("condenses the coverage warning and expands the full statement", async () => {
    vi.stubGlobal("fetch", api({}));
    renderLog();
    await loadedLog();
    const coverage = screen.getByTestId("coverage");
    expect(coverage).toHaveTextContent("Coverage incomplete");
    expect(coverage).toHaveTextContent("Checked 300 of 4,210 most recently published");
    await userEvent.click(coverage);
    expect(screen.getByRole("region", { name: "Coverage details" })).toHaveTextContent(/Coverage incomplete: checked the 300 most recently published of 4210 episodes/);
  });

  it("filters rows by search across podcast, title, description and guest names", async () => {
    vi.stubGlobal("fetch", api({}));
    renderLog();
    await loadedLog();
    await userEvent.type(screen.getByRole("searchbox"), "reunion");
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(screen.getByText("After the finale")).toBeInTheDocument();
    await userEvent.clear(screen.getByRole("searchbox"));
    await userEvent.type(screen.getByRole("searchbox"), "ortiz");
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(screen.getByText("The comeback")).toBeInTheDocument();
    await userEvent.clear(screen.getByRole("searchbox"));
    await userEvent.type(screen.getByRole("searchbox"), "zzz");
    expect(screen.getByText(/No arrivals on this day match/)).toBeInTheDocument();
  });

  it("filters by derived status and reverses the time sort", async () => {
    vi.stubGlobal("fetch", api({ [row.id]: twoHeadlines, [row2.id]: { ...twoHeadlines, headlines: [] } }));
    renderLog();
    await loadedLog();
    await waitFor(() => expect(screen.getByRole("button", { name: "Headlines Found (1)" })).toBeInTheDocument());
    await userEvent.click(screen.getByRole("button", { name: "Headlines Found (1)" }));
    expect(bodyRows()).toHaveLength(1);
    expect(screen.getByText("After the finale")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "All (2)" }));
    await userEvent.click(screen.getByRole("button", { name: /Time \(PT\)/ }));
    expect(within(bodyRows()[0]).getByText("The comeback")).toBeInTheDocument();
  });

  it("shows an error state and no rows when the live request fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ error: { status: 502, kind: "network", message: "Unable to reach the StreamWatch API: fetch failed" } }, 502)));
    renderLog();
    expect(await screen.findByText("Could not load the episode log")).toBeInTheDocument();
    expect(screen.getByText(/not a monitoring result/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByTestId("stat-arrived")).toBeNull();
  });

  it("explains a 403 as an admin permission requirement", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ error: { status: 403, kind: "forbidden", message: "admin access required" } }, 403)));
    renderLog();
    expect(await screen.findByText("admin access required")).toBeInTheDocument();
    expect(screen.getByText(/restricted to StreamWatch admins/)).toBeInTheDocument();
  });

  it("keeps the last good data, labeled, when a refresh fails", async () => {
    let logCalls = 0;
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/headlines")) return jsonResponse(twoHeadlines);
      logCalls += 1;
      return logCalls === 1 ? jsonResponse(loaded) : jsonResponse({ error: { status: 500, kind: "upstream", message: "Failed to list episodes" } }, 500);
    });
    vi.stubGlobal("fetch", fetchMock);
    renderLog();
    await loadedLog();
    await userEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(screen.getByText(/Refresh failed: Failed to list episodes/)).toBeInTheDocument());
    expect(screen.getByText(/Showing results from 11:22 AM PDT/)).toBeInTheDocument();
    expect(screen.getByText("After the finale")).toBeInTheDocument();
  });

  it("opens the episode panel on row click", async () => {
    vi.stubGlobal("fetch", api({ [row.id]: { ...twoHeadlines, headlines: [] } }));
    renderLog();
    await loadedLog();
    await userEvent.click(screen.getByText("After the finale"));
    const panel = await screen.findByRole("complementary", { name: "Episode detail" });
    expect(await within(panel).findByText("No generated headlines returned")).toBeInTheDocument();
    expect(window.location.search).toContain(`episode=${row.id}`);
  });
  it("expands and restores the panel without losing the selected episode, its headlines or the deep link", async () => {
    const fetchMock = api({ [row.id]: twoHeadlines, [row2.id]: { ...twoHeadlines, episodeId: row2.id, headlines: [] } });
    vi.stubGlobal("fetch", fetchMock);
    const { container } = renderLog();
    await loadedLog();
    await userEvent.click(screen.getByText("After the finale"));
    const panel = await screen.findByRole("complementary", { name: "Episode detail" });
    await within(panel).findByText("Actor reveals why he walked away");
    const board = container.querySelector(".sw-board")!;
    expect(board).toHaveClass("sw-board--with-panel");
    expect(board).not.toHaveClass("sw-board--panel-expanded");
    const headlineCalls = () => fetchMock.mock.calls.filter(([u]) => String(u).includes(`/episodes/${row.id}/headlines`)).length;
    const callsBefore = headlineCalls();

    await userEvent.click(within(panel).getByRole("button", { name: "Expand episode panel" }));
    expect(board).toHaveClass("sw-board--panel-expanded");
    expect(within(panel).getByText("Actor reveals why he walked away")).toBeInTheDocument();
    expect(within(panel).getByText("2 available")).toBeInTheDocument();
    expect(within(bodyRows()[0]).getByText("After the finale").closest("tr")).toHaveAttribute("aria-selected", "true");
    expect(window.location.search).toContain(`episode=${row.id}`);
    expect(headlineCalls()).toBe(callsBefore);

    // The wider reading mode stays on when moving to another episode.
    await userEvent.click(screen.getByText("The comeback"));
    const next = await screen.findByRole("complementary", { name: "Episode detail" });
    expect(await within(next).findByText("No generated headlines returned")).toBeInTheDocument();
    expect(board).toHaveClass("sw-board--panel-expanded");
    expect(window.location.search).toContain(`episode=${row2.id}`);

    await userEvent.click(within(next).getByRole("button", { name: "Restore episode panel width" }));
    expect(board).toHaveClass("sw-board--with-panel");
    expect(board).not.toHaveClass("sw-board--panel-expanded");
    expect(within(next).getByText("The comeback")).toBeInTheDocument();
  });
});
