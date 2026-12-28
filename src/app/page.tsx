import { redirect } from "next/navigation";
import { getOnboarding } from "@/lib/db/repo";

// The first-run flag lives in SQLite, so this page must be rendered per request.
export const dynamic = "force-dynamic";

export default function Home() {
  redirect(getOnboarding().completed ? "/projects" : "/setup");
}
