import SettingsClient from '@/components/settings/SettingsClient';
import { getOrCreateAgentConfig } from '@/lib/ai/orchestrator';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return null;
  }

  const [config, githubRes] = await Promise.all([
    getOrCreateAgentConfig(supabase, user.id),
    supabase
      .from('github_connections')
      .select(
        'id, user_id, github_user_id, github_username, avatar_url, scopes, created_at, updated_at'
      )
      .eq('user_id', user.id)
      .maybeSingle(),
  ]);

  return (
    <SettingsClient
      initialConfig={config}
      initialGithubConnection={githubRes.data ?? null}
    />
  );
}
