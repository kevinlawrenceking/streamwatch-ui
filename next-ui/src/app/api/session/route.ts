import { NextResponse, type NextRequest } from "next/server";

import { messageFromErrorBody } from "@/lib/httpFailure";
import {
  SESSION_COOKIE,
  authActive,
  clearSessionCookie,
  errorResponse,
  writeSessionCookie,
} from "@/lib/server/session";
import { UpstreamError, parseJson, upstreamFetch } from "@/lib/server/upstream";

export const dynamic = "force-dynamic";

/**
 * Sign in. Same contract as the Flutter client: POST /api/v1/auth with the
 * credentials in x-username / x-password headers, response {"token": "<jwt>"}.
 * The token is stored in an httpOnly cookie and never returned to the browser.
 */
export async function POST(req: NextRequest) {
  let username = "";
  let password = "";
  try {
    const body = (await req.json()) as { username?: unknown; password?: unknown };
    username = typeof body.username === "string" ? body.username.trim() : "";
    password = typeof body.password === "string" ? body.password : "";
  } catch {
    return errorResponse(400, "bad_request", "Invalid sign-in request");
  }
  if (!username) return errorResponse(400, "bad_request", "Please enter your username");
  if (!password) return errorResponse(400, "bad_request", "Please enter your password");

  if (!(await authActive())) return NextResponse.json({ ok: true, authActive: false });

  try {
    const res = await upstreamFetch("/api/v1/auth", {
      method: "POST",
      headers: { "x-username": username, "x-password": password },
    });
    if (res.status !== 200) {
      return errorResponse(res.status === 401 ? 401 : res.status, res.status === 401 ? "unauthenticated" : "upstream", messageFromErrorBody(res.status, res.body));
    }
    const { token } = parseJson<{ token?: unknown }>(res);
    if (typeof token !== "string" || !token) {
      return errorResponse(502, "upstream", "Sign-in response did not include a token");
    }
    await writeSessionCookie(token);
    return NextResponse.json({ ok: true, authActive: true });
  } catch (e) {
    if (e instanceof UpstreamError) return errorResponse(e.status, e.kind, `Login failed: ${e.message}`);
    throw e;
  }
}

/** Sign out: revoke the API session (best effort) and clear the cookie. */
export async function DELETE(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token) {
    try {
      await upstreamFetch("/api/v1/logout", { method: "POST", token });
    } catch {
      // The cookie is cleared regardless, as in the Flutter client.
    }
  }
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
