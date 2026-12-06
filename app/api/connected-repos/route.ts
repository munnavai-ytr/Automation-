import { NextRequest, NextResponse } from 'next/server';
import { decryptSecret } from '@/lib/server/encryption';
import {
  GitHubApiError,
  isValidRepoFullName,
  listAccessibleRepos,
  redactGitHubToken,
} from '@/lib/server/github';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import type { ConnectedRepoRecord, RepoAccessMode } from '@/lib/types/database';

const SAFE_CONNECTED_REPO_COLUMNS =
  'id, user_id, connection_id, full_name, default_branch, is_private, access_mode, enabled, created_at';

const VALID_ACCESS_MODES: readonly RepoAccessMode[] = [
  'read_only',
  'branch_pr',
  'direct',
];

function isValidAccessMode(value: unknown): value is RepoAccessMode {
  return (
    typeof value === 'string' &&
    (VALID_ACCESS_MODES as readonly string[]).includes(value)
  );
}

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

  const { data, error } = await supabase
    .from('connected_repos')
    .select(SAFE_CONNECTED_REPO_COLUMNS)
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('GET /api/connected-repos (select connected_repos):', {
      message: redactGitHubToken(error.message ?? ''),
      code: error.code ?? null,
      details: error.details ? redactGitHubToken(error.details) : null,
      hint: error.hint ? redactGitHubToken(error.hint) : null,
    });
    return NextResponse.json(
      {
        error: 'Failed to load connected repositories.',
        detail: redactGitHubToken(error.message ?? ''),
        code: error.code ?? null,
      },
      { status: 500 }
    );
  }

  return NextResponse.json({
    repos: (data ?? []) as ConnectedRepoRecord[],
  });
}

export async function POST(request: NextRequest) {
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  if (!body || typeof body !== 'object') {
    return NextResponse.json(
      { error: 'Invalid request body.' },
      { status: 400 }
    );
  }

  const payload = body as Record<string, unknown>;
  const fullName =
    typeof payload.full_name === 'string' ? payload.full_name.trim() : '';

  if (!isValidRepoFullName(fullName)) {
    return NextResponse.json(
      { error: 'A valid repository name (owner/name) is required.' },
      { status: 400 }
    );
  }

  let accessMode: RepoAccessMode = 'branch_pr';
  if (payload.access_mode !== undefined) {
    if (!isValidAccessMode(payload.access_mode)) {
      return NextResponse.json(
        { error: 'Invalid access_mode value.' },
        { status: 400 }
      );
    }
    accessMode = payload.access_mode;
  }

  const { data: conn, error: connError } = await supabase
    .from('connections')
    .select('id, encrypted_token')
    .eq('user_id', user.id)
    .eq('provider', 'github')
    .maybeSingle();

  if (connError) {
    console.error('POST /api/connected-repos (select connections):', {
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
      { error: 'Connect GitHub before adding repositories.' },
      { status: 400 }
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

  let matchedRepo;
  try {
    const accessible = await listAccessibleRepos(token);
    matchedRepo = accessible.find(
      (r) => r.full_name.toLowerCase() === fullName.toLowerCase()
    );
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
      { error: 'Failed to verify repository access with GitHub.' },
      { status: 502 }
    );
  }

  if (!matchedRepo) {
    return NextResponse.json(
      {
        error:
          'Repository was not found in the accessible repositories for your GitHub token.',
      },
      { status: 403 }
    );
  }

  const { data: inserted, error: insertError } = await supabase
    .from('connected_repos')
    .insert({
      user_id: user.id,
      connection_id: conn.id,
      full_name: matchedRepo.full_name,
      default_branch: matchedRepo.default_branch,
      is_private: matchedRepo.private,
      access_mode: accessMode,
      enabled: true,
    })
    .select(SAFE_CONNECTED_REPO_COLUMNS)
    .single();

  if (insertError) {
    console.error('POST /api/connected-repos (insert connected_repos):', {
      message: redactGitHubToken(insertError.message ?? '', token),
      code: insertError.code ?? null,
      details: insertError.details
        ? redactGitHubToken(insertError.details, token)
        : null,
      hint: insertError.hint
        ? redactGitHubToken(insertError.hint, token)
        : null,
    });
    const status = insertError.code === '23505' ? 409 : 500;
    return NextResponse.json(
      {
        error:
          insertError.code === '23505'
            ? 'This repository is already connected.'
            : 'Failed to connect repository.',
        detail: redactGitHubToken(insertError.message ?? '', token),
        code: insertError.code ?? null,
      },
      { status }
    );
  }

  return NextResponse.json(
    { repo: inserted as ConnectedRepoRecord },
    { status: 201 }
  );
}
