import type { NextRequest } from "next/server";

import { isValidYmd, pacificYmd } from "@/lib/pacific";
import { scanDailyLog } from "@/lib/server/dailyLog";
import { errorResponse, withSession } from "@/lib/server/session";
import { makeGetJson, upstreamFetch } from "@/lib/server/upstream";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const now = new Date();
  const today = pacificYmd(now);
  const day = req.nextUrl.searchParams.get("date") ?? today;
  if (!isValidYmd(day)) return errorResponse(400, "bad_request", "date must be a Pacific calendar day (YYYY-MM-DD)");
  if (day > today) return errorResponse(400, "bad_request", "Future days have no arrivals to show");

  return withSession((token) => scanDailyLog({ day, now, getJson: makeGetJson(upstreamFetch, token) }));
}
