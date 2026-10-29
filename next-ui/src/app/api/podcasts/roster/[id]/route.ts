import type { NextRequest } from "next/server";

import { getRosterPodcast, parseUpdateInput, readBody, updateRosterPodcast } from "@/lib/server/roster";
import { withSession } from "@/lib/server/session";
import { upstreamFetch } from "@/lib/server/upstream";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return withSession((token) => getRosterPodcast(upstreamFetch, token, id));
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return withSession(async (token) => updateRosterPodcast(upstreamFetch, token, id, parseUpdateInput(await readBody(req))));
}
