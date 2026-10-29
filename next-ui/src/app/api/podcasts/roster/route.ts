import type { NextRequest } from "next/server";

import { createRosterPodcast, listRoster, parseCreateInput, readBody } from "@/lib/server/roster";
import { withSession } from "@/lib/server/session";
import { upstreamFetch } from "@/lib/server/upstream";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
  return withSession((token) =>
    listRoster(upstreamFetch, token, { includeInactive: params.get("include_inactive") === "true", search: params.get("search") ?? "", page }),
  );
}

export async function POST(req: NextRequest) {
  return withSession(async (token) => createRosterPodcast(upstreamFetch, token, parseCreateInput(await readBody(req))));
}
