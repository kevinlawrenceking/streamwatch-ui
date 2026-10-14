import type { NextRequest } from "next/server";

import { loadHeadlines } from "@/lib/server/headlines";
import { withSession } from "@/lib/server/session";
import { upstreamFetch } from "@/lib/server/upstream";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return withSession((token) => loadHeadlines(id, token, upstreamFetch));
}
