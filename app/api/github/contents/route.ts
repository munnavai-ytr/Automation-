import { NextRequest, NextResponse } from 'next/server';
import { decryptSecret } from '@/lib/server/encryption';
import {
  getRepoContents,
  GitHubApiError,
  isValidRepoFullName,
  redactGitHubToken,
} from '@/lib/server/github';
import { assertRepoAccess, RepoAccessError } from '@/lib/server/github-access';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';

export async function GET(request: NextRequest) {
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

  const { searchParams } = request.nextUrl;
  const repo = (searchParams.get('repo') ?? '').trim();
  const path = searchParams.get('path') ?? '';
  const ref = (searchParams.get('ref') ?? '').trim();

  if (!isValidRepoFullName(repo)) {
    return NextResponse.json(
      { error: 'A valid repository query param (?repo=owner/name) is required.' },
      { status: 400 }
    );
  }

  let repoRecord;
  try {
    repoRecord = await assertRepoAccess(user.id, repo, 'read');
  } catch (err) {
    if (err instanceof RepoAccessError) {
      return NextResponse.json(
        {
          error: err.message,
          ...(err.detail ? { detail: err.detail } : {}),
          ...(err.dbCode !== undefined ? { code: err.dbCode } : {}),
        },
        { status: err.status }
      );
    }
    return NextResponse.json(
      { error: 'Repository access check failed.' },
      { status: 403 }
    );
  }

  const { data: conn, error: connError } = await supabase
    .from('connections')
    .select('encrypted_token')
    .eq('user_id', user.id)
    .eq('provider', 'github')
    .maybeSingle();

  if (connError) {
    console.error('GET /api/github/contents (select connections):', {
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

  try {
    const result = await getRepoContents(
      token,
      repoRecord.full_name,
      path,
      ref || repoRecord.default_branch
    );
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof GitHubApiError) {
      const status =
        err.code === 'invalid_token'
          ? 401
          : err.code === 'forbidden_or_rate_limited'
            ? 403
            : err.code === 'not_found'
              ? 404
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
      { error: 'Failed to load repository contents.' },
      { status: 502 }
    );
  }
}
