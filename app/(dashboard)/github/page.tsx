import { createClient } from "@/lib/supabase/server";
import { GithubClient } from "./GithubClient";
import type { GithubConnectionRow, GithubTaskRunRow } from "@/types/database";

export default async function GithubPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [{ data: conn }, { data: runs }] = await Promise.all([
    supabase.from("github_connections").select("*").eq("user_id", user!.id).maybeSingle(),
    supabase
      .from("github_task_runs")
      .select("*")
      .eq("user_id", user!.id)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  return (
    <GithubClient
      initialConnection={conn as GithubConnectionRow | null}
      initialRuns={(runs ?? []) as GithubTaskRunRow[]}
    />
  );
}
