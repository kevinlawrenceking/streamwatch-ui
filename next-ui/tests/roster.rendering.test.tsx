import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AddPodcastDialog, Roster, RosterPanel, rosterState } from "@/components/Roster";
import type { RosterListResponse, RosterPodcast } from "@/lib/types";

afterEach(() => {
  vi.unstubAllGlobals();
});

const ID = "3f2b1c9e-8a7d-4e6f-9b1a-2c3d4e5f6a7b";
const ID2 = "11111111-2222-4333-8444-555555555555";

const monitored: RosterPodcast = {
  id: ID,
  name: "Backstage Hour",
  displayName: null,
  isActive: true,
  rssUrl: "https://feeds.example.com/backstage.xml",
  notes: null,
  deactivatedAt: null,
  createdAt: "2026-10-01T10:00:00Z",
  updatedAt: "2026-10-02T10:00:00Z",
};
const inactiveNoFeed: RosterPodcast = { ...monitored, id: ID2, name: "Old Show", isActive: false, rssUrl: null, deactivatedAt: "2026-10-03T00:00:00Z" };

const list = (items: RosterPodcast[]): RosterListResponse => ({ items, page: 1, pageSize: 50, total: items.length, totalPages: 1 });
const emptyHistory = { podcastId: ID, items: [], page: 1, total: 0, totalPages: 0 };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
const apiError = (status: number, message: string, kind = "bad_request") => json({ error: { status, kind, message } }, status);

type Route = (url: string, init?: RequestInit) => Response | undefined;
function stubFetch(route: Route) {
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const out = route(url, init);
    if (!out) throw new Error(`unrouted ${init?.method ?? "GET"} ${url}`);
    return out;
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}
const sent = (mock: ReturnType<typeof stubFetch>, method: string) =>
  mock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === method).map(([u, init]) => ({ url: String(u), body: (init as RequestInit).body ? JSON.parse(String((init as RequestInit).body)) : undefined }));

describe("roster state", () => {
  it("separates monitored, active-without-feed and inactive", () => {
    expect(rosterState(monitored).label).toBe("Monitored");
    expect(rosterState({ ...monitored, rssUrl: null }).label).toBe("Active, no feed");
    expect(rosterState(inactiveNoFeed).label).toBe("Inactive");
  });
});

describe("Roster list", () => {
  it("lists active and inactive podcasts with their feed and state", async () => {
    const mock = stubFetch((url) => (url.startsWith("/api/podcasts/roster?") ? json(list([monitored, inactiveNoFeed])) : undefined));
    render(<Roster />);
    const rows = await screen.findAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(within(rows[1]).getByText("https://feeds.example.com/backstage.xml")).toBeInTheDocument();
    expect(within(rows[1]).getByTestId("roster-state")).toHaveTextContent("MONITORED");
    expect(within(rows[2]).getByText("No feed")).toBeInTheDocument();
    expect(within(rows[2]).getByTestId("roster-state")).toHaveTextContent("INACTIVE");
    expect(String(mock.mock.calls[0][0])).toBe("/api/podcasts/roster?include_inactive=true");
  });

  it("shows a permission error for non-admins instead of an empty roster", async () => {
    stubFetch(() => apiError(403, "admin access required", "forbidden"));
    render(<Roster />);
    expect(await screen.findByText("Could not load the podcast roster")).toBeInTheDocument();
    expect(screen.getByText(/restricted to StreamWatch admins/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});

describe("Add podcast", () => {
  it("sends name, rssUrl, notes and isActive, never description", async () => {
    const mock = stubFetch((url, init) => (url === "/api/podcasts/roster" && init?.method === "POST" ? json({ podcast: monitored, feedNotSaved: false }, 200) : undefined));
    const onCreated = vi.fn();
    render(<AddPodcastDialog onClose={() => {}} onCreated={onCreated} />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Name"), " Backstage Hour ");
    await user.type(screen.getByLabelText("RSS feed URL"), "https://feeds.example.com/backstage.xml");
    await user.type(screen.getByLabelText("Notes"), "Weekly");
    await user.click(screen.getByRole("button", { name: "Add podcast" }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(sent(mock, "POST")[0].body).toEqual({ name: "Backstage Hour", rssUrl: "https://feeds.example.com/backstage.xml", notes: "Weekly", isActive: true });
  });

  it("shows the duplicate-feed conflict with the existing podcast named", async () => {
    const msg = `rss_url is already used by another podcast: Old Show (inactive, id ${ID2})`;
    stubFetch(() => apiError(409, msg, "conflict"));
    render(<AddPodcastDialog onClose={() => {}} onCreated={() => {}} />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Name"), "Copy");
    await user.type(screen.getByLabelText("RSS feed URL"), "https://feeds.example.com/old.xml");
    await user.click(screen.getByRole("button", { name: "Add podcast" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(msg);
    expect(alert).toHaveTextContent(/reactivate the existing podcast/);
  });

  it("shows the API's active-without-feed refusal", async () => {
    stubFetch(() => apiError(400, "rss_url is required for an active podcast"));
    render(<AddPodcastDialog onClose={() => {}} onCreated={() => {}} />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Name"), "No feed");
    await user.click(screen.getByRole("button", { name: "Add podcast" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("rss_url is required for an active podcast");
  });

  it("warns when the API dropped the feed (pre-WO-343 API)", async () => {
    stubFetch((url, init) => {
      if (url === "/api/podcasts/roster" && init?.method === "POST") return json({ podcast: { ...monitored, rssUrl: null }, feedNotSaved: true });
      if (url.startsWith("/api/podcasts/roster?")) return json(list([{ ...monitored, rssUrl: null }]));
      if (url === `/api/podcasts/roster/${ID}`) return json({ ...monitored, rssUrl: null });
      if (url.startsWith(`/api/podcasts/roster/${ID}/episodes`)) return json(emptyHistory);
      return undefined;
    });
    render(<Roster initialAddOpen />);
    const user = userEvent.setup();
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Name"), "Backstage Hour");
    await user.type(within(dialog).getByLabelText("RSS feed URL"), "https://feeds.example.com/backstage.xml");
    await user.click(within(dialog).getByRole("button", { name: "Add podcast" }));
    expect(await screen.findByText(/did not save the RSS feed/)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("Podcast panel", () => {
  function panelRoutes(podcast: RosterPodcast, extra: Route = () => undefined): Route {
    return (url, init) =>
      extra(url, init) ??
      (url === `/api/podcasts/roster/${podcast.id}` && !init?.method
        ? json(podcast)
        : url.startsWith(`/api/podcasts/roster/${podcast.id}/episodes`)
          ? json({ ...emptyHistory, podcastId: podcast.id })
          : undefined);
  }

  it("deactivates only after confirmation and shows the re-read state", async () => {
    const after: RosterPodcast = { ...monitored, isActive: false, deactivatedAt: "2026-10-28T19:00:00Z" };
    const mock = stubFetch(panelRoutes(monitored, (url, init) => (url.endsWith("/deactivate") && init?.method === "POST" ? json(after) : undefined)));
    const onChanged = vi.fn();
    render(<RosterPanel podcastId={ID} onClose={() => {}} onChanged={onChanged} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Deactivate" }));
    expect(sent(mock, "POST")).toHaveLength(0);
    expect(screen.getByText(/Episodes, transcripts and history are kept/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Deactivate" }));
    expect(await screen.findByRole("button", { name: "Reactivate" })).toBeInTheDocument();
    expect(sent(mock, "POST").map((c) => c.url)).toEqual([`/api/podcasts/roster/${ID}/deactivate`]);
    expect(onChanged).toHaveBeenCalledWith(expect.stringMatching(/Deactivated Backstage Hour/));
  });

  it("shows the activation-without-feed 400 and keeps the podcast inactive", async () => {
    const msg = "rss_url is required for an active podcast; set rss_url with PATCH, then activate";
    stubFetch(panelRoutes(inactiveNoFeed, (url, init) => (url.endsWith("/activate") && init?.method === "POST" ? apiError(400, msg) : undefined)));
    render(<RosterPanel podcastId={ID2} onClose={() => {}} onChanged={() => {}} />);
    const user = userEvent.setup();
    expect(await screen.findByText("Add an RSS feed below before reactivating.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reactivate" }));
    expect(await screen.findByText(msg)).toBeInTheDocument();
    expect(screen.getAllByTestId("roster-state")[0]).toHaveTextContent("INACTIVE");
  });

  it("PATCHes only changed fields", async () => {
    const mock = stubFetch(panelRoutes(monitored, (url, init) => (init?.method === "PATCH" ? json({ podcast: { ...monitored, notes: "Weekly" }, feedNotSaved: false }) : undefined)));
    render(<RosterPanel podcastId={ID} onClose={() => {}} onChanged={() => {}} />);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Notes"), "Weekly");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(sent(mock, "PATCH")).toHaveLength(1));
    expect(sent(mock, "PATCH")[0]).toEqual({ url: `/api/podcasts/roster/${ID}`, body: { notes: "Weekly" } });
  });

  it("does not offer to clear a feed", async () => {
    stubFetch(panelRoutes(monitored));
    render(<RosterPanel podcastId={ID} onClose={() => {}} onChanged={() => {}} />);
    const user = userEvent.setup();
    await user.clear(await screen.findByLabelText("RSS feed URL"));
    expect(screen.getByText(/A feed cannot be removed/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  it("shows a duplicate-feed conflict on edit", async () => {
    const msg = `rss_url is already used by another podcast: Old Show (inactive, id ${ID2})`;
    stubFetch(panelRoutes(monitored, (_url, init) => (init?.method === "PATCH" ? apiError(409, msg, "conflict") : undefined)));
    render(<RosterPanel podcastId={ID} onClose={() => {}} onChanged={() => {}} />);
    const user = userEvent.setup();
    const feed = await screen.findByLabelText("RSS feed URL");
    await user.clear(feed);
    await user.type(feed, "https://feeds.example.com/old.xml");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(msg)).toBeInTheDocument();
  });

  it("lists this podcast's episode history with links into the daily log", async () => {
    stubFetch(panelRoutes(monitored, (url) =>
      url.startsWith(`/api/podcasts/roster/${ID}/episodes`)
        ? json({ podcastId: ID, items: [{ id: "e1", title: "After the finale", publishedAt: "2026-10-08T18:12:12Z", discoveredAt: null, processingStatus: "completed", headlineStatus: null }], page: 1, total: 1, totalPages: 1 })
        : undefined,
    ));
    render(<RosterPanel podcastId={ID} onClose={() => {}} onChanged={() => {}} />);
    const link = await screen.findByRole("link", { name: "After the finale" });
    expect(link).toHaveAttribute("href", "/podcasts/daily-log?episode=e1");
  });
});
