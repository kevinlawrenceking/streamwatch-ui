import type { NextRequest } from "next/server";

import { activateRosterPodcast } from "@/lib/server/roster";
import { withSession } from "@/lib/server/session";
import { upstreamFetch } from "@/lib/server/upstream";

export const dynamic = "force-dynamic";

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return withSession((token) => activateRosterPodcast(upstreamFetch, token, id));
}
