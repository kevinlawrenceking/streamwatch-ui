import { describe, expect, it, vi } from "vitest";

import {
  activateRosterPodcast,
  createRosterPodcast,
  deactivateRosterPodcast,
  listRoster,
  parseCreateInput,
  parseUpdateInput,
  rosterHistory,
  updateRosterPodcast,
} from "@/lib/server/roster";
import type { RawResponse, UpstreamFetch, UpstreamRequest } from "@/lib/server/upstream";

const ID = "3f2b1c9e-8a7d-4e6f-9b1a-2c3d4e5f6a7b";
const FEED = "https://feeds.example.com/backstage.xml";

const podcast = (over: Record<string, unknown> = {}) => ({
  id: ID,
  name: "Backstage Hour",
  is_active: true,
  rss_url: FEED,
  youtube_freshness_check: false,
  is_daily: false,
  weekend_excluded: false,
  created_at: "2026-10-01T10:00:00Z",
  updated_at: "2026-10-02T10:00:00Z",
  ...over,
});

const res = (status: number, body: unknown): RawResponse => ({ status, body: typeof body === "string" ? body : JSON.stringify(body) });

/** Fetcher that answers each call in order and records what was sent. */
function scripted(...answers: RawResponse[]) {
  const calls: { path: string; req: UpstreamRequest }[] = [];
  const fetcher: UpstreamFetch = vi.fn(async (path: string, req: UpstreamRequest = {}) => {
    calls.push({ path, req });
    const next = answers.shift();
    if (!next) throw new Error(`unexpected call ${path}`);
    return next;
  });
  return { fetcher, calls };
}

describe("roster list", () => {
  it("asks for inactive rows, the search and the page, and never returns null items", async () => {
    const { fetcher, calls } = scripted(res(200, { items: null, page: 2, page_size: 50, total: 51, total_pages: 2 }));
    const out = await listRoster(fetcher, "tok", { includeInactive: true, search: "  back ", page: 2 });
    expect(calls[0].path).toBe("/api/v1/podcasts");
    expect(calls[0].req).toMatchObject({ token: "tok", query: { include_inactive: "true", search: "back", sort: "name", page: "2", page_size: "50" } });
    expect(out).toEqual({ items: [], page: 2, pageSize: 50, total: 51, totalPages: 2 });
  });

  it("maps a podcast without rss_url to a null feed", async () => {
    const { fetcher } = scripted(res(200, { items: [podcast({ rss_url: undefined, is_active: false, deactivated_at: "2026-10-03T00:00:00Z" })], page: 1, page_size: 50, total: 1, total_pages: 1 }));
    const out = await listRoster(fetcher, null, { includeInactive: false, search: "", page: 1 });
    expect(out.items[0]).toMatchObject({ rssUrl: null, isActive: false, deactivatedAt: "2026-10-03T00:00:00Z" });
  });

  it("passes the admin-only 403 through", async () => {
    const { fetcher } = scripted(res(403, { code: "ERR_FORBIDDEN", message: "admin access required" }));
    await expect(listRoster(fetcher, "tok", { includeInactive: true, search: "", page: 1 })).rejects.toMatchObject({ status: 403, kind: "forbidden", message: "admin access required" });
  });
});

describe("roster create", () => {
  it("sends notes and rss_url, never description, and only contract fields", async () => {
    const { fetcher, calls } = scripted(res(201, podcast({ notes: "Weekly" })));
    const out = await createRosterPodcast(fetcher, "tok", { name: "Backstage Hour", notes: "Weekly", rssUrl: FEED, isActive: true });
    expect(calls[0].req.method).toBe("POST");
    expect(calls[0].req.json).toEqual({ name: "Backstage Hour", notes: "Weekly", rss_url: FEED, is_active: true });
    expect(out).toMatchObject({ feedNotSaved: false, podcast: { id: ID, rssUrl: FEED, notes: "Weekly" } });
  });

  it("omits empty optional fields and sends is_active false for an inactive add", async () => {
    const { fetcher, calls } = scripted(res(201, podcast({ rss_url: undefined, is_active: false })));
    await createRosterPodcast(fetcher, "tok", { name: "Draft show", isActive: false });
    expect(calls[0].req.json).toEqual({ name: "Draft show", is_active: false });
  });

  it("shows the duplicate-feed 409 message unchanged", async () => {
    const msg = `rss_url is already used by another podcast: Backstage Hour (inactive, id ${ID})`;
    const { fetcher } = scripted(res(409, { error: msg }));
    await expect(createRosterPodcast(fetcher, "tok", { name: "Copy", rssUrl: FEED, isActive: true })).rejects.toMatchObject({ status: 409, kind: "conflict", message: msg });
  });

  it("shows the active-without-feed 400 unchanged", async () => {
    const { fetcher } = scripted(res(400, { error: "rss_url is required for an active podcast" }));
    await expect(createRosterPodcast(fetcher, "tok", { name: "No feed", isActive: true })).rejects.toMatchObject({ status: 400, message: "rss_url is required for an active podcast" });
  });

  it("flags a feed the pre-WO-343 API silently dropped", async () => {
    // Production API 4bae7d1 decodes leniently and has no rss_url column: 201 without the feed.
    const { fetcher } = scripted(res(201, podcast({ rss_url: undefined })));
    const out = await createRosterPodcast(fetcher, "tok", { name: "Backstage Hour", rssUrl: FEED, isActive: true });
    expect(out.feedNotSaved).toBe(true);
  });
});

describe("roster edit", () => {
  it("PATCHes only the fields given", async () => {
    const { fetcher, calls } = scripted(res(200, podcast({ notes: "New" })));
    await updateRosterPodcast(fetcher, "tok", ID, { notes: "New" });
    expect(calls[0]).toMatchObject({ path: `/api/v1/podcasts/${ID}`, req: { method: "PATCH", json: { notes: "New" } } });
  });

  it("sends a changed feed as rss_url", async () => {
    const { fetcher, calls } = scripted(res(200, podcast({ rss_url: "https://feeds.example.com/new.xml" })));
    const out = await updateRosterPodcast(fetcher, "tok", ID, { rssUrl: "https://feeds.example.com/new.xml" });
    expect(calls[0].req.json).toEqual({ rss_url: "https://feeds.example.com/new.xml" });
    expect(out.feedNotSaved).toBe(false);
  });

  it("rejects a non-uuid id before calling the API", async () => {
    const { fetcher } = scripted();
    await expect(updateRosterPodcast(fetcher, "tok", "../jobs", { name: "x" })).rejects.toMatchObject({ status: 400 });
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("activate and deactivate", () => {
  it("re-reads the podcast after deactivate, whose reply is {id,status}", async () => {
    const { fetcher, calls } = scripted(res(200, { id: ID, status: "deactivated" }), res(200, podcast({ is_active: false, deactivated_at: "2026-10-28T12:00:00Z" })));
    const out = await deactivateRosterPodcast(fetcher, "tok", ID);
    expect(calls.map((c) => [c.req.method ?? "GET", c.path])).toEqual([
      ["POST", `/api/v1/podcasts/${ID}/deactivate`],
      ["GET", `/api/v1/podcasts/${ID}`],
    ]);
    expect(out).toMatchObject({ isActive: false, deactivatedAt: "2026-10-28T12:00:00Z" });
  });

  it("uses the Podcast that activate returns", async () => {
    const { fetcher, calls } = scripted(res(200, podcast()));
    expect(await activateRosterPodcast(fetcher, "tok", ID)).toMatchObject({ isActive: true });
    expect(calls).toHaveLength(1);
  });

  it("re-reads when activate answers only {status:activated}", async () => {
    const { fetcher, calls } = scripted(res(200, { status: "activated" }), res(200, podcast()));
    expect(await activateRosterPodcast(fetcher, "tok", ID)).toMatchObject({ isActive: true });
    expect(calls).toHaveLength(2);
  });

  it("shows the activation-without-feed 400 unchanged", async () => {
    const msg = "rss_url is required for an active podcast; set rss_url with PATCH, then activate";
    const { fetcher } = scripted(res(400, { error: msg }));
    await expect(activateRosterPodcast(fetcher, "tok", ID)).rejects.toMatchObject({ status: 400, message: msg });
  });
});

describe("history", () => {
  it("filters by podcast_source_id", async () => {
    const { fetcher, calls } = scripted(res(200, { items: [{ id: "e1", podcast_id: ID, title: "Ep 1", created_at: "x" }], page: 1, page_size: 25, total: 1, total_pages: 1 }));
    const out = await rosterHistory(fetcher, "tok", ID, 1);
    expect(calls[0].req.query).toEqual({ podcast_source_id: ID, page: "1", page_size: "25" });
    expect(out.items).toEqual([{ id: "e1", title: "Ep 1", publishedAt: null, discoveredAt: null, processingStatus: null, headlineStatus: null }]);
  });

  it("refuses to show another podcast's episodes as this one's history", async () => {
    const { fetcher } = scripted(res(200, { items: [{ id: "e9", podcast_id: "other", created_at: "x" }], page: 1, page_size: 25, total: 40165, total_pages: 1607 }));
    await expect(rosterHistory(fetcher, "tok", ID, 1)).rejects.toMatchObject({ status: 502, message: expect.stringMatching(/ignored the podcast filter/) });
  });
});

describe("browser body parsing", () => {
  it("rejects unknown keys such as description", () => {
    expect(() => parseCreateInput({ name: "A", description: "x" })).toThrow(/Unknown field "description"/);
    expect(() => parseUpdateInput({ is_active: true })).toThrow(/Unknown field "is_active"/);
  });

  it("requires a name and defaults a new podcast to active", () => {
    expect(() => parseCreateInput({ name: "  " })).toThrow(/name is required/);
    expect(parseCreateInput({ name: " A ", rssUrl: " ", notes: "" })).toEqual({ name: "A", notes: undefined, rssUrl: undefined, isActive: true });
  });

  it("keeps an explicit empty feed in an edit so the API can refuse it", () => {
    expect(parseUpdateInput({ rssUrl: "" })).toEqual({ name: undefined, notes: undefined, rssUrl: "" });
    expect(() => parseUpdateInput({})).toThrow(/No changes/);
  });
});
