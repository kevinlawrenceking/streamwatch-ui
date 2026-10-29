import { redirect } from "next/navigation";

import { Roster } from "@/components/Roster";
import { checkSession } from "@/lib/server/session";

export const dynamic = "force-dynamic";

export default async function RosterPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const podcastParam = typeof params.podcast === "string" ? params.podcast : null;
  const addOpen = params.add === "1";

  const session = await checkSession();
  if (session.status === "signed_out") {
    const qs = new URLSearchParams();
    if (podcastParam) qs.set("podcast", podcastParam);
    if (addOpen) qs.set("add", "1");
    const here = `/podcasts/roster${qs.size ? `?${qs}` : ""}`;
    redirect(`/login?next=${encodeURIComponent(here)}`);
  }

  return <Roster session={session.info} initialAddOpen={addOpen} initialSelectedId={podcastParam} />;
}
