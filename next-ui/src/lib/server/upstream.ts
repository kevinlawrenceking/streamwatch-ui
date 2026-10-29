import "server-only";

import { messageFromErrorBody } from "@/lib/httpFailure";
import { serverConfig } from "./config";

export type ErrorKind =
  | "session_expired"
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "upstream"
  | "network"
  | "bad_request"
  | "conflict";

export class UpstreamError extends Error {
  constructor(
    readonly status: number,
    readonly kind: ErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "UpstreamError";
  }
}

export interface RawResponse {
  status: number;
  body: string;
}

export interface UpstreamRequest {
  method?: "GET" | "POST" | "PATCH";
  query?: Record<string, string | undefined>;
  token?: string | null;
  headers?: Record<string, string>;
  /** JSON request body; sent with Content-Type: application/json. */
  json?: unknown;
}

/** Low-level call to the StreamWatch API. Throws only for network failures. */
export type UpstreamFetch = (path: string, req?: UpstreamRequest) => Promise<RawResponse>;

const TIMEOUT_MS = 20000;

export const upstreamFetch: UpstreamFetch = async (path, req = {}) => {
  const { apiBaseUrl } = serverConfig();
  const url = new URL(apiBaseUrl + path);
  for (const [k, v] of Object.entries(req.query ?? {})) {
    if (v !== undefined) url.searchParams.set(k, v);
  }
  const headers: Record<string, string> = { Accept: "application/json", ...req.headers };
  if (req.token) headers.Authorization = `Bearer ${req.token}`;
  if (req.json !== undefined) headers["Content-Type"] = "application/json";
  try {
    const res = await fetch(url, {
      method: req.method ?? "GET",
      headers,
      ...(req.json !== undefined ? { body: JSON.stringify(req.json) } : {}),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { status: res.status, body: await res.text() };
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    throw new UpstreamError(502, "network", `Unable to reach the StreamWatch API: ${reason}`);
  }
};

export function kindForStatus(status: number): ErrorKind {
  if (status === 401) return "unauthenticated";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 400) return "bad_request";
  if (status === 409) return "conflict";
  return "upstream";
}

/** Converts a non-200 upstream response into an UpstreamError. */
export function toUpstreamError(res: RawResponse): UpstreamError {
  return new UpstreamError(res.status, kindForStatus(res.status), messageFromErrorBody(res.status, res.body));
}

export function parseJson<T>(res: RawResponse): T {
  try {
    return JSON.parse(res.body) as T;
  } catch {
    throw new UpstreamError(502, "upstream", "Data format error: the StreamWatch API returned a non-JSON response");
  }
}

/** GET returning parsed JSON; any status other than 200 throws. */
export type GetJson = <T>(path: string, query?: Record<string, string | undefined>) => Promise<T>;

export function makeGetJson(fetcher: UpstreamFetch, token: string | null): GetJson {
  return async <T>(path: string, query?: Record<string, string | undefined>) => {
    const res = await fetcher(path, { query, token });
    if (res.status !== 200) throw toUpstreamError(res);
    return parseJson<T>(res);
  };
}
