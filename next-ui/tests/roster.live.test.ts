// Live integration: next-ui route handlers -> a running StreamWatch API.
// Skipped unless ROSTER_IT_BASE_URL (this app, e.g. http://127.0.0.1:3343) is set.
// It creates and modifies podcasts, so point it ONLY at a disposable local API
// (AUTH_ENABLED=false, throwaway database). ROSTER_IT_API_URL (the API itself)
// enables the direct-API checks of the legacy Flutter create payload.
import { describe, expect, it } from "vitest";

const APP = process.env.ROSTER_IT_BASE_URL;
const API = process.env.ROSTER_IT_API_URL;
const run = `${Date.now().toString(36)}`;

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(`${APP}${path}`, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}

describe.skipIf(!APP)("roster control against a live local API", () => {
  const feed = `https://feeds.example.com/${run}-a.xml`;
  let id = "";
  let draftId = "";

  it("refuses an active podcast without a feed", async () => {
    const r = await call("POST", "/api/podcasts/roster", { name: `IT ${run} nofeed` });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toBe("rss_url is required for an active podcast");
  });

  it("refuses a non-public feed host", async () => {
    const r = await call("POST", "/api/podcasts/roster", { name: `IT ${run} private`, rssUrl: "http://10.0.0.5/feed.xml" });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/^rss_url must be an absolute http or https URL with a public host/);
  });

  it("adds an active podcast with a feed", async () => {
    const r = await call("POST", "/api/podcasts/roster", { name: `IT ${run} Alpha`, rssUrl: feed, notes: "integration" });
    expect(r.status).toBe(200);
    expect(r.body.feedNotSaved).toBe(false);
    expect(r.body.podcast).toMatchObject({ isActive: true, rssUrl: feed, notes: "integration" });
    id = r.body.podcast.id;
  });

  it("returns 409 for a duplicate name and for a duplicate feed (case-insensitive)", async () => {
    const name = await call("POST", "/api/podcasts/roster", { name: `it ${run} alpha`, rssUrl: `https://feeds.example.com/${run}-other.xml` });
    expect(name.status).toBe(409);
    expect(name.body.error).toMatchObject({ kind: "conflict", message: "A podcast with that name already exists" });
    const dup = await call("POST", "/api/podcasts/roster", { name: `IT ${run} Copy`, rssUrl: feed.toUpperCase().replace("HTTPS://", "https://") });
    expect(dup.status).toBe(409);
    expect(dup.body.error.message).toBe(`rss_url is already used by another podcast: IT ${run} Alpha (active, id ${id})`);
  });

  it("adds an inactive podcast without a feed, and refuses to activate it", async () => {
    const r = await call("POST", "/api/podcasts/roster", { name: `IT ${run} Draft`, isActive: false });
    expect(r.status).toBe(200);
    expect(r.body.podcast).toMatchObject({ isActive: false, rssUrl: null });
    expect(r.body.podcast.deactivatedAt).toBeTruthy();
    draftId = r.body.podcast.id;
    const act = await call("POST", `/api/podcasts/roster/${draftId}/activate`);
    expect(act.status).toBe(400);
    expect(act.body.error.message).toBe("rss_url is required for an active podcast; set rss_url with PATCH, then activate");
  });

  it("sets a feed with PATCH, then activates", async () => {
    const patch = await call("PATCH", `/api/podcasts/roster/${draftId}`, { rssUrl: `https://feeds.example.com/${run}-draft.xml` });
    expect(patch.status).toBe(200);
    expect(patch.body.podcast.rssUrl).toBe(`https://feeds.example.com/${run}-draft.xml`);
    const act = await call("POST", `/api/podcasts/roster/${draftId}/activate`);
    expect(act.status).toBe(200);
    expect(act.body).toMatchObject({ id: draftId, isActive: true, deactivatedAt: null });
  });

  it("refuses to clear a feed", async () => {
    const r = await call("PATCH", `/api/podcasts/roster/${id}`, { rssUrl: "" });
    expect(r.status).toBe(400);
  });

  it("refuses an edit that takes another podcast's feed", async () => {
    const r = await call("PATCH", `/api/podcasts/roster/${draftId}`, { rssUrl: feed });
    expect(r.status).toBe(409);
    expect(r.body.error.message).toMatch(/^rss_url is already used by another podcast: /);
  });

  it("deactivates (re-read row), is repeat-safe, and keeps the podcast listed as inactive", async () => {
    const first = await call("POST", `/api/podcasts/roster/${id}/deactivate`);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ id, isActive: false, rssUrl: feed });
    const again = await call("POST", `/api/podcasts/roster/${id}/deactivate`);
    expect(again.body.deactivatedAt).toBe(first.body.deactivatedAt);
    const active = await call("GET", `/api/podcasts/roster?search=${encodeURIComponent(`IT ${run}`)}`);
    expect(active.body.items.map((p: { id: string }) => p.id)).not.toContain(id);
    const all = await call("GET", `/api/podcasts/roster?include_inactive=true&search=${encodeURIComponent(`IT ${run}`)}`);
    expect(all.body.items.find((p: { id: string }) => p.id === id)).toMatchObject({ isActive: false });
  });

  it("reactivates a deactivated podcast that has a feed", async () => {
    const r = await call("POST", `/api/podcasts/roster/${id}/activate`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ isActive: true, deactivatedAt: null });
  });

  it("serves an empty, correctly filtered history", async () => {
    const r = await call("GET", `/api/podcasts/roster/${id}/episodes`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ podcastId: id, items: [], total: 0 });
  });

  it("rejects fields outside the contract before they reach the API", async () => {
    const r = await call("POST", "/api/podcasts/roster", { name: `IT ${run} desc`, description: "legacy" });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toBe('Unknown field "description"');
  });
});

describe.skipIf(!API)("legacy Flutter create payload against the WO-343 API", () => {
  async function post(body: unknown) {
    const res = await fetch(`${API}/api/v1/podcasts`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, text: await res.text() };
  }

  it("rejects the description key under the strict decoder", async () => {
    const r = await post({ name: `IT ${run} flutter desc`, description: "x" });
    expect(r.status).toBe(400);
    expect(r.text).toContain('unknown field \\"description\\"');
  });

  it("rejects a name-only create because new podcasts default to active", async () => {
    const r = await post({ name: `IT ${run} flutter plain` });
    expect(r.status).toBe(400);
    expect(r.text).toContain("rss_url is required for an active podcast");
  });

  it("accepts the smallest compatible legacy payload: notes plus is_active false", async () => {
    const r = await post({ name: `IT ${run} flutter compat`, notes: "x", is_active: false });
    expect(r.status).toBe(201);
  });
});
