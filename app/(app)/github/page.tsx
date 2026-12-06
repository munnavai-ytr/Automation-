import GithubClient from '@/components/github/GithubClient';
import { decryptSecret } from '@/lib/crypto';
import { listUserRepos } from '@/lib/github/client';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import type { GithubRepoItem } from '@/types/database';

export const dynamic = 'force-dynamic';

export default async function GithubPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return null;
  }

  const [connRes, tasksRes] = await Promise.all([
    supabase
      .from('github_connections')
      .select(
        'id, user_id, github_user_id, github_username, avatar_url, scopes, encrypted_token, created_at, updated_at'
      )
      .eq('user_id', user.id)
      .maybeSingle(),
    supabase
      .from('github_task_runs')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(20),
  ]);

  let initialRepos: GithubRepoItem[] = [];
  let publicConnection = null;

  if (connRes.data) {
    const { encrypted_token, ...rest } = connRes.data;
    publicConnection = rest;
    try {
      const token = decryptSecret(encrypted_token);
      initialRepos = await listUserRepos(token);
    } catch {
      initialRepos = [];
    }
  }

  return (
    <GithubClient
      initialConnection={publicConnection}
      initialRepos={initialRepos}
      initialTasks={tasksRes.data ?? []}
    />
  );
}
