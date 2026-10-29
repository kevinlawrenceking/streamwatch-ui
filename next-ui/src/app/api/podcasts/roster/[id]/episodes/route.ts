import type { NextRequest } from "next/server";

import { rosterHistory } from "@/lib/server/roster";
import { withSession } from "@/lib/server/session";
import { upstreamFetch } from "@/lib/server/upstream";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const page = Math.max(1, Number.parseInt(req.nextUrl.searchParams.get("page") ?? "1", 10) || 1);
  return withSession((token) => rosterHistory(upstreamFetch, token, id, page));
}
