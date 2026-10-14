import { redirect } from "next/navigation";

export default function Home() {
  redirect("/podcasts/daily-log");
}
