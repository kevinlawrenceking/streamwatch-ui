import { redirect } from "next/navigation";

import { DailyLog } from "@/components/DailyLog";
import { isValidYmd, pacificYmd } from "@/lib/pacific";
import { checkSession } from "@/lib/server/session";

export const dynamic = "force-dynamic";

export default async function DailyLogPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const dateParam = typeof params.date === "string" ? params.date : null;
  const episodeParam = typeof params.episode === "string" ? params.episode : null;

  const session = await checkSession();
  if (session.status === "signed_out") {
    const qs = new URLSearchParams();
    if (dateParam) qs.set("date", dateParam);
    if (episodeParam) qs.set("episode", episodeParam);
    const here = `/podcasts/daily-log${qs.size ? `?${qs}` : ""}`;
    redirect(`/login?next=${encodeURIComponent(here)}`);
  }

  const now = new Date();
  const today = pacificYmd(now);
  const day = isValidYmd(dateParam) && dateParam <= today ? dateParam : today;

  return <DailyLog session={session.info} initialDay={day} initialEpisodeId={episodeParam} nowIso={now.toISOString()} />;
}
