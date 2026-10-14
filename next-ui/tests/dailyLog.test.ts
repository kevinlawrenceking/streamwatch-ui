import { describe, expect, it, vi } from "vitest";

import { describeCoverage } from "@/lib/coverage";
import { scanDailyLog } from "@/lib/server/dailyLog";
import { UpstreamError, type GetJson } from "@/lib/server/upstream";
import type { PaginatedList, UpstreamEpisode, UpstreamPodcast } from "@/lib/server/upstreamTypes";

function ep(id: string, discovered: string | undefined, published?: string, extra: Partial<UpstreamEpisode> = {}): UpstreamEpisode {
  return {
    id,
    podcast_id: "p1",
    title: `Episode ${id}`,
    discovered_at: discovered,
    published_at: published,
    created_at: discovered ?? "2026-10-08T12:00:00Z",
    ...extra,
  };
}

function page<T>(items: T[] | null, pageNo: number, total: number, pageSize = 100): PaginatedList<T> {
  return { items, page: pageNo, page_size: pageSize, total, total_pages: Math.max(1, Math.ceil(total / pageSize)) };
}

const podcasts = page<UpstreamPodcast>([{ id: "p1", name: "backstage_hour", display_name: "Backstage Hour" }], 1, 1);

function fakeApi(episodePages: Record<number, PaginatedList<UpstreamEpisode> | Error>, podcastResult: PaginatedList<UpstreamPodcast> | Error = podcasts) {
  const calls: { path: string; query?: Record<string, string | undefined> }[] = [];
  const getJson = vi.fn(async (path: string, query?: Record<string, string | undefined>) => {
    calls.push({ path, query });
    if (path === "/api/v1/podcasts") {
      if (podcastResult instanceof Error) throw podcastResult;
      return podcastResult;
    }
    const p = Number(query?.page ?? "1");
    const result = episodePages[p];
    if (!result) throw new Error(`unexpected page ${p}`);
    if (result instanceof Error) throw result;
    return result;
  }) as unknown as GetJson;
  return { getJson, calls };
}

// Selected day 2026-10-08 (PDT): [07:00Z Oct 8, 07:00Z Oct 9)
const DAY = "2026-10-08";
const NOW_SAME_DAY = new Date("2026-10-08T20:00:00Z");

describe("scanDailyLog: day boundaries and ordering", () => {
  it("includes arrivals at the start instant and excludes the end instant", async () => {
    const { getJson } = fakeApi({
      1: page(
        [
          ep("next-day", "2026-10-09T07:00:00Z", "2026-10-09T06:00:00Z"),
          ep("last-ms", "2026-10-09T06:59:59.999Z", "2026-10-08T23:00:00Z"),
          ep("first", "2026-10-08T07:00:00Z", "2026-10-08T06:30:00Z"),
          ep("prev-day", "2026-10-08T06:59:59Z", "2026-10-08T06:00:00Z"),
        ],
        1,
        4,
      ),
    });
    const res = await scanDailyLog({ day: DAY, now: new Date("2026-10-09T08:00:00Z"), getJson });
    expect(res.rows.map((r) => r.id)).toEqual(["last-ms", "first"]);
  });

  it("orders newest arrival first regardless of published order", async () => {
    const { getJson } = fakeApi({
      1: page(
        [
          ep("pub-newest-arrived-early", "2026-10-08T15:00:00Z", "2026-10-08T14:00:00Z"),
          ep("pub-older-arrived-late", "2026-10-08T19:00:00Z", "2026-10-01T10:00:00Z"),
          ep("no-publish-time", "2026-10-08T17:00:00Z", undefined),
        ],
        1,
        3,
      ),
    });
    const res = await scanDailyLog({ day: DAY, now: NOW_SAME_DAY, getJson });
    expect(res.rows.map((r) => r.id)).toEqual(["pub-older-arrived-late", "no-publish-time", "pub-newest-arrived-early"]);
    expect(res.rows[0].podcastName).toBe("Backstage Hour");
    expect(res.rows[1].publishedAt).toBeNull();
  });

  it("falls back to created_at and flags it when discovered_at is absent", async () => {
    const { getJson } = fakeApi({ 1: page([ep("x", undefined, undefined, { created_at: "2026-10-08T16:00:00Z" })], 1, 1) });
    const res = await scanDailyLog({ day: DAY, now: NOW_SAME_DAY, getJson });
    expect(res.rows[0].arrivalFromCreatedAt).toBe(true);
    expect(res.rows[0].arrivedAt).toBe("2026-10-08T16:00:00.000Z");
  });

  it("handles a null items array as an empty page", async () => {
    const { getJson } = fakeApi({ 1: page<UpstreamEpisode>(null, 1, 0) });
    const res = await scanDailyLog({ day: DAY, now: NOW_SAME_DAY, getJson });
    expect(res.rows).toEqual([]);
    expect(res.coverage.exhausted).toBe(true);
  });

  it("uses the 23-hour DST-start day as the window", async () => {
    const { getJson } = fakeApi({
      1: page([ep("in", "2026-03-09T06:59:00Z", "2026-03-09T06:00:00Z"), ep("out", "2026-03-08T07:59:00Z", "2026-03-08T07:00:00Z")], 1, 2),
    });
    const res = await scanDailyLog({ day: "2026-03-08", now: new Date("2026-03-08T20:00:00Z"), getJson });
    expect(res.rows.map((r) => r.id)).toEqual(["in"]);
    expect(res.dayStart).toBe("2026-03-08T08:00:00.000Z");
  });
});

describe("scanDailyLog: truthful coverage", () => {
  it("reports partial coverage with the publish-time floor when pages run out", async () => {
    const pages: Record<number, PaginatedList<UpstreamEpisode>> = {};
    for (let p = 1; p <= 2; p++) {
      pages[p] = page(
        Array.from({ length: 100 }, (_, i) => ep(`p${p}-${i}`, "2026-10-08T10:00:00Z", new Date(Date.UTC(2026, 9, 8, 9, 0, 0) - (p * 100 + i) * 60000).toISOString())),
        p,
        950,
      );
    }
    const { getJson, calls } = fakeApi(pages);
    const res = await scanDailyLog({ day: DAY, now: NOW_SAME_DAY, getJson, maxPages: 2 });
    expect(res.coverage).toMatchObject({ scanned: 200, total: 950, exhausted: false, publishedCeiling: null, pageLimit: 2 });
    expect(res.coverage.publishedFloor).not.toBeNull();
    expect(calls.filter((c) => c.path === "/api/v1/podcast-episodes")).toHaveLength(2);
    const note = describeCoverage(res.coverage);
    expect(note.level).toBe("partial");
    expect(note.lines[0]).toMatch(/^Coverage incomplete: checked the 200 most recently published of 950 episodes/);
    expect(note.lines[0]).toMatch(/discovered on this day will not appear/);
  });

  it("bounds past days with published_to and says what the bound excludes", async () => {
    const { getJson, calls } = fakeApi({ 1: page([ep("a", "2026-10-08T10:00:00Z", "2026-10-08T09:00:00Z")], 1, 1) });
    const res = await scanDailyLog({ day: DAY, now: new Date("2026-10-15T00:00:00Z"), getJson });
    const q = calls.find((c) => c.path === "/api/v1/podcast-episodes")!.query!;
    // Day ends 2026-10-09T07:00Z; bound is 24 h later, RFC3339 without millis.
    expect(q.published_to).toBe("2026-10-10T07:00:00Z");
    expect(q.page_size).toBe("100");
    expect(res.coverage.publishedCeiling).toBe("2026-10-10T07:00:00.000Z");
    const note = describeCoverage(res.coverage);
    expect(note.level).toBe("partial");
    expect(note.lines[1]).toMatch(/no feed publish time, or one later than that bound, were not checked/);
  });

  it("drops the bound claim if the API ignored published_to", async () => {
    const { getJson } = fakeApi({ 1: page([ep("future", "2026-10-08T10:00:00Z", "2026-10-14T09:00:00Z")], 1, 1) });
    const res = await scanDailyLog({ day: DAY, now: new Date("2026-10-15T00:00:00Z"), getJson });
    expect(res.coverage.publishedCeiling).toBeNull();
  });

  it("reports complete coverage only when every episode was fetched with no bound", async () => {
    const { getJson } = fakeApi({ 1: page([ep("a", "2026-10-08T10:00:00Z")], 1, 1) });
    const res = await scanDailyLog({ day: DAY, now: NOW_SAME_DAY, getJson });
    expect(describeCoverage(res.coverage)).toEqual({ level: "complete", lines: ["Coverage: all 1 episode were checked."] });
  });
});

describe("scanDailyLog: API failures", () => {
  it("fails the whole load when any episode page fails (no partial log)", async () => {
    const { getJson } = fakeApi({
      1: page([ep("a", "2026-10-08T10:00:00Z")], 1, 250),
      2: page([ep("b", "2026-10-08T11:00:00Z")], 2, 250),
      3: new UpstreamError(500, "upstream", "Failed to list episodes"),
    });
    await expect(scanDailyLog({ day: DAY, now: NOW_SAME_DAY, getJson })).rejects.toMatchObject({ status: 500, message: "Failed to list episodes" });
  });

  it("propagates 403 admin-required from the first page", async () => {
    const { getJson } = fakeApi({ 1: new UpstreamError(403, "forbidden", "admin access required") });
    await expect(scanDailyLog({ day: DAY, now: NOW_SAME_DAY, getJson })).rejects.toMatchObject({ status: 403, kind: "forbidden" });
  });

  it("keeps episode rows and reports the error when podcast names fail", async () => {
    const { getJson } = fakeApi({ 1: page([ep("a", "2026-10-08T10:00:00Z")], 1, 1) }, new UpstreamError(503, "upstream", "Service unavailable"));
    const res = await scanDailyLog({ day: DAY, now: NOW_SAME_DAY, getJson });
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].podcastName).toBeNull();
    expect(res.podcastNamesError).toBe("Service unavailable");
  });
});
