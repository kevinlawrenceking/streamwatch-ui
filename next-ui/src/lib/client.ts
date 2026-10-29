"use client";

import type { ApiErrorBody } from "./types";

export class ClientApiError extends Error {
  constructor(
    readonly status: number,
    readonly kind: string,
    message: string,
  ) {
    super(message);
    this.name = "ClientApiError";
  }
}

export function loginHref(next: string): string {
  return `/login?next=${encodeURIComponent(next)}`;
}

/**
 * GET one of this app's route handlers. A 401 (no session, expired or
 * revoked) sends the browser to sign-in and returns to the current page
 * afterwards. Every other failure is thrown for the caller to display.
 */
export async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  return requestJson<T>(url, { cache: "no-store", signal, headers: { Accept: "application/json" } });
}

/** POST or PATCH a JSON body to one of this app's route handlers; failures as for getJson. */
export async function sendJson<T>(url: string, method: "POST" | "PATCH", body?: unknown): Promise<T> {
  return requestJson<T>(url, {
    method,
    cache: "no-store",
    headers: { Accept: "application/json", ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function requestJson<T>(url: string, init: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ClientApiError(0, "network", "Network request failed: the app server could not be reached");
  }
  if (res.ok) return (await res.json()) as T;

  let body: ApiErrorBody | null = null;
  try {
    body = (await res.json()) as ApiErrorBody;
  } catch {
    // Non-JSON error page.
  }
  const kind = body?.error?.kind ?? "upstream";
  const message = body?.error?.message ?? `HTTP error ${res.status}`;
  if (res.status === 401) {
    window.location.assign(loginHref(window.location.pathname + window.location.search));
    throw new ClientApiError(401, "redirecting", "Session ended. Redirecting to sign-in...");
  }
  throw new ClientApiError(res.status, kind, message);
}
