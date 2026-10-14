import type { NextRequest } from "next/server";

import { loadEpisode } from "@/lib/server/episode";
import { withSession } from "@/lib/server/session";
import { makeGetJson, upstreamFetch } from "@/lib/server/upstream";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return withSession((token) => loadEpisode(id, makeGetJson(upstreamFetch, token)));
}
