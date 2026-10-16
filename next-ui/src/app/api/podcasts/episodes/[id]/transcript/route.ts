import type { NextRequest } from "next/server";

import { withSession } from "@/lib/server/session";
import { loadTranscript } from "@/lib/server/transcript";
import { makeGetJson, upstreamFetch } from "@/lib/server/upstream";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return withSession((token) => loadTranscript(id, makeGetJson(upstreamFetch, token)));
}
