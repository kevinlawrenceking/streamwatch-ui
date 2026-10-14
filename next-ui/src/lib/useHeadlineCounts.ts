"use client";

import { useCallback, useEffect, useState } from "react";

import { ClientApiError, getJson } from "./client";
import type { HeadlineCount } from "./status";
import type { HeadlinesResponse } from "./types";

/** Parallel headline requests per load; keeps the per-row check gentle on the API. */
export const HEADLINE_COUNT_CONCURRENCY = 4;

/**
 * Generated-headline counts for the loaded rows, read through the same
 * /api/podcasts/episodes/{id}/headlines route the detail panel uses (board
 * first, candidates fallback). The API has no count field, so each row is
 * checked once per load. A failed check stays "error", never zero.
 */
export function useHeadlineCounts(ids: readonly string[], loadKey: string | null) {
  const [counts, setCounts] = useState<ReadonlyMap<string, HeadlineCount>>(new Map());

  useEffect(() => {
    if (loadKey === null) return;
    const ctrl = new AbortController();
    const queue = [...new Set(ids)];
    setCounts(new Map(queue.map((id) => [id, { state: "loading" } as const])));

    const put = (id: string, value: HeadlineCount) =>
      setCounts((prev) => {
        const next = new Map(prev);
        next.set(id, value);
        return next;
      });

    async function worker() {
      for (let id = queue.shift(); id !== undefined && !ctrl.signal.aborted; id = queue.shift()) {
        try {
          const data = await getJson<HeadlinesResponse>(`/api/podcasts/episodes/${encodeURIComponent(id)}/headlines`, ctrl.signal);
          if (!Array.isArray(data?.headlines)) throw new Error("Unexpected headline response");
          put(id, { state: "known", count: data.headlines.length, source: data.source });
        } catch (e) {
          if (ctrl.signal.aborted || (e instanceof DOMException && e.name === "AbortError")) return;
          if (e instanceof ClientApiError && e.kind === "redirecting") return;
          put(id, { state: "error", message: e instanceof Error ? e.message : String(e) });
        }
      }
    }

    void Promise.all(Array.from({ length: Math.min(HEADLINE_COUNT_CONCURRENCY, queue.length) }, worker));
    return () => ctrl.abort();
    // ids is derived from the load identified by loadKey, so it is not a dependency.
  }, [loadKey]);

  /** Record a fresher result, e.g. from the detail panel's own request. */
  const record = useCallback((id: string, value: HeadlineCount) => {
    setCounts((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Map(prev);
      next.set(id, value);
      return next;
    });
  }, []);

  return { counts, record };
}
