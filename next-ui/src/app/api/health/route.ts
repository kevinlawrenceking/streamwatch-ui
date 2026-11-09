import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Liveness for the load balancer and container health checks. It makes no
 * upstream call and reads no session, so an API outage cannot cycle tasks and
 * the check reveals nothing beyond "the server process is answering".
 */
export function GET() {
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
