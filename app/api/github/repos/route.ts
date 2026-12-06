import { NextResponse } from 'next/server';
import { decryptSecret } from '@/lib/server/encryption';
import {
  GitHubApiError,
  listAccessibleRepos,
  redactGitHubToken,
} from '@/lib/server/github';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import type { GitHubRepoOption } from '@/lib/types/database';

export async function GET() {
  const { isConfigured } = getSupabasePublicConfig();
  if (!isConfigured) {
    return NextResponse.json(
      { error: 'Supabase is not configured.' },
      { status: 503 }
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { data: conn, error: connError } = await supabase
    .from('connections')
    .select('id, encrypted_token')
    .eq('user_id', user.id)
    .eq('provider', 'github')
    .maybeSingle();

  if (connError) {
    console.error('GET /api/github/repos (select connections):', {
      message: redactGitHubToken(connError.message ?? ''),
      code: connError.code ?? null,
      details: connError.details
        ? redactGitHubToken(connError.details)
        : null,
      hint: connError.hint ? redactGitHubToken(connError.hint) : null,
    });
    return NextResponse.json(
      {
        error: 'Failed to load GitHub connection.',
        detail: redactGitHubToken(connError.message ?? ''),
        code: connError.code ?? null,
      },
      { status: 500 }
    );
  }

  if (!conn) {
    return NextResponse.json(
      { error: 'GitHub is not connected.' },
      { status: 404 }
    );
  }

  let token: string;
  try {
    token = decryptSecret(conn.encrypted_token as string);
  } catch {
    return NextResponse.json(
      { error: 'Failed to decrypt stored GitHub token.' },
      { status: 500 }
    );
  }

  const { data: connectedRows, error: reposError } = await supabase
    .from('connected_repos')
    .select('full_name')
    .eq('user_id', user.id);

  if (reposError) {
    console.error('GET /api/github/repos (select connected_repos):', {
      message: redactGitHubToken(reposError.message ?? ''),
      code: reposError.code ?? null,
      details: reposError.details
        ? redactGitHubToken(reposError.details)
        : null,
      hint: reposError.hint ? redactGitHubToken(reposError.hint) : null,
    });
    return NextResponse.json(
      {
        error: 'Failed to load connected repositories.',
        detail: redactGitHubToken(reposError.message ?? ''),
        code: reposError.code ?? null,
      },
      { status: 500 }
    );
  }

  const connectedSet = new Set(
    (connectedRows ?? []).map((r) =>
      String((r as { full_name: string }).full_name).toLowerCase()
    )
  );

  try {
    const accessible = await listAccessibleRepos(token);
    const repos: GitHubRepoOption[] = accessible.map((repo) => ({
      ...repo,
      already_connected: connectedSet.has(repo.full_name.toLowerCase()),
    }));

    return NextResponse.json({ repos });
  } catch (err) {
    if (err instanceof GitHubApiError) {
      const status =
        err.code === 'invalid_token'
          ? 401
          : err.code === 'forbidden_or_rate_limited'
            ? 403
            : 502;
      return NextResponse.json(
        {
          error: redactGitHubToken(err.message, token),
          category: err.code,
        },
        { status }
      );
    }
    return NextResponse.json(
      { error: 'Failed to list GitHub repositories.' },
      { status: 502 }
    );
  }
}
