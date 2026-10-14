import { redirect } from "next/navigation";

import { checkSession, safeNextPath } from "@/lib/server/session";
import { LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const next = safeNextPath(typeof params.next === "string" ? params.next : null);

  // Like the Flutter login screen, continue straight on with a valid session.
  const session = await checkSession();
  if (session.status === "signed_in") redirect(next);

  return <LoginForm next={next} />;
}
