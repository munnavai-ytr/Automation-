import { createClient } from "@/lib/supabase/server";
import { SettingsClient } from "./SettingsClient";
import type { AgentConfigRow, GithubConnectionRow } from "@/types/database";

export default async function SettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let { data: config } = await supabase
    .from("agent_configs")
    .select("*")
    .eq("user_id", user!.id)
    .maybeSingle();

  if (!config) {
    const { data: created } = await supabase
      .from("agent_configs")
      .insert({ user_id: user!.id })
      .select("*")
      .single();
    config = created;
  }

  const { data: conn } = await supabase
    .from("github_connections")
    .select("*")
    .eq("user_id", user!.id)
    .maybeSingle();

  return (
    <SettingsClient
      initialConfig={config as AgentConfigRow}
      githubConnection={conn as GithubConnectionRow | null}
    />
  );
}
