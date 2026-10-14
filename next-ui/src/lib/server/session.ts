import "server-only";

import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import type { ApiErrorBody, SessionInfo, UserProfile } from "@/lib/types";
import { serverConfig } from "./config";
import type { UpstreamMe } from "./upstreamTypes";
import { UpstreamError, parseJson, upstreamFetch, type ErrorKind } from "./upstream";

// The StreamWatch JWT lives only in this httpOnly cookie. Client JavaScript
// never sees it; route handlers attach it to upstream calls.
export const SESSION_COOKIE = "sw_session";

/** Refresh this long before expiry (the API rejects expired tokens outright). */
const REFRESH_WINDOW_MS = 10 * 60 * 1000;
/** Treat tokens as expired slightly early, as the Flutter client does (30 s). */
const EXPIRY_SKEW_MS = 30 * 1000;

export function tokenExpiry(token: string): number | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as { exp?: unknown };
    return typeof payload.exp === "number" ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

function isExpired(token: string, now = Date.now()): boolean {
  const exp = tokenExpiry(token);
  return exp === null || now >= exp - EXPIRY_SKEW_MS;
}

// --- Auth mode ---------------------------------------------------------------
// Mirrors the Flutter startup probe: an unauthenticated GET /api/v1/jobs that
// returns 401 means the API enforces auth. When the API answers 2xx it runs
// with AUTH_ENABLED=false and no sign-in exists.

let probeCache: { active: boolean; at: number } | null = null;
const PROBE_TTL_MS = 60 * 1000;

export async function authActive(): Promise<boolean> {
  if (!serverConfig().authRequired) return false;
  if (probeCache && Date.now() - probeCache.at < PROBE_TTL_MS) return probeCache.active;
  try {
    const res = await upstreamFetch("/api/v1/jobs", { query: { limit: "1" } });
    if (res.status === 401) {
      probeCache = { active: true, at: Date.now() };
      return true;
    }
    if (res.status >= 200 && res.status < 300) {
      probeCache = { active: false, at: Date.now() };
      return false;
    }
  } catch {
    // Unreachable API: keep requiring sign-in (the Flutter client would fall
    // back to an unauthenticated dev session here). Not cached.
  }
  return true;
}

// --- Cookie helpers (route handlers only) ------------------------------------

export async function writeSessionCookie(token: string): Promise<void> {
  const exp = tokenExpiry(token);
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: serverConfig().secureCookies,
    path: "/",
    ...(exp ? { expires: new Date(exp) } : {}),
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

async function readCookieToken(): Promise<string | null> {
  const store = await cookies();
  const value = store.get(SESSION_COOKIE)?.value;
  return value ? value : null;
}

async function refresh(token: string): Promise<string | null> {
  try {
    const res = await upstreamFetch("/api/v1/token", { token });
    if (res.status !== 200) return null;
    const body = parseJson<{ token?: unknown }>(res);
    return typeof body.token === "string" && body.token ? body.token : null;
  } catch {
    return null;
  }
}

// --- Route handler wrapper ---------------------------------------------------

export function errorResponse(status: number, kind: ErrorKind, message: string): NextResponse<ApiErrorBody> {
  return NextResponse.json({ error: { status, kind, message } }, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Resolves the caller's StreamWatch token (refreshing it near expiry), runs
 * [handler], and maps failures to JSON errors. An upstream 401 clears the
 * session so the client returns to sign-in; 403 is passed through as a
 * permission error.
 */
export async function withSession<T>(handler: (token: string | null) => Promise<T>): Promise<NextResponse> {
  let token: string | null = null;
  if (await authActive()) {
    token = await readCookieToken();
    if (!token) return errorResponse(401, "unauthenticated", "Sign in to StreamWatch to continue.");
    const exp = tokenExpiry(token);
    if (isExpired(token) || (exp !== null && exp - Date.now() < REFRESH_WINDOW_MS)) {
      const renewed = await refresh(token);
      if (renewed) {
        token = renewed;
        await writeSessionCookie(renewed);
      } else if (isExpired(token)) {
        await clearSessionCookie();
        return errorResponse(401, "session_expired", "Session expired, please login again");
      }
    }
  }
  try {
    const data = await handler(token);
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof UpstreamError) {
      if (e.status === 401) {
        await clearSessionCookie();
        return errorResponse(401, "session_expired", e.message);
      }
      return errorResponse(e.status, e.kind, e.message);
    }
    const message = e instanceof Error ? e.message : String(e);
    return errorResponse(500, "upstream", `Unexpected error: ${message}`);
  }
}

// --- Server component session check ------------------------------------------

export function profileFromMe(me: UpstreamMe): UserProfile {
  const role = me.role ?? "user";
  const full = `${me.first_name ?? ""} ${me.last_name ?? ""}`.trim();
  const username = me.username ?? "";
  return { id: me.id ?? "", username, displayName: full || username, role, isAdmin: role === "admin" };
}

export type SessionCheck =
  | { status: "signed_in"; info: SessionInfo }
  | { status: "signed_out" };

/**
 * Read-only session check for server components (cannot write cookies).
 * A token is valid when unexpired and GET /api/v1/me does not return 401.
 * Other /me failures keep the session with no profile, as the Flutter app
 * ignores profile load failures.
 */
export async function checkSession(): Promise<SessionCheck> {
  if (!(await authActive())) {
    return {
      status: "signed_in",
      info: {
        authActive: false,
        profile: { id: "", username: "", displayName: "API auth disabled", role: "admin", isAdmin: true },
      },
    };
  }
  const token = await readCookieToken();
  if (!token || isExpired(token)) return { status: "signed_out" };
  try {
    const res = await upstreamFetch("/api/v1/me", { token });
    if (res.status === 401) return { status: "signed_out" };
    const profile = res.status === 200 ? profileFromMe(parseJson<UpstreamMe>(res)) : null;
    return { status: "signed_in", info: { authActive: true, profile } };
  } catch {
    return { status: "signed_in", info: { authActive: true, profile: null } };
  }
}

/** Accepts only same-origin relative paths for post-login redirects. */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/podcasts/daily-log";
  if (next.startsWith("/login") || next.startsWith("/api/")) return "/podcasts/daily-log";
  return next;
}
