import { NextRequest, NextResponse } from 'next/server';
import { encryptSecret } from '@/lib/server/encryption';
import {
  GitHubApiError,
  redactGitHubToken,
  verifyToken,
} from '@/lib/server/github';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import type {
  ConnectionStatus,
  GitHubConnectionSummary,
} from '@/lib/types/database';

const SAFE_CONNECTION_COLUMNS =
  'id, user_id, provider, token_hint, account_login, account_avatar, status, last_error, last_checked_at, token_expires_at, created_at';

function toSummary(
  row: {
    token_hint: string | null;
    account_login: string | null;
    account_avatar: string | null;
    status: ConnectionStatus;
    last_error: string | null;
    last_checked_at: string | null;
    token_expires_at: string | null;
  } | null
): GitHubConnectionSummary {
  if (!row) {
    return {
      connected: false,
      login: null,
      avatarUrl: null,
      status: null,
      tokenExpiresAt: null,
      lastCheckedAt: null,
      lastError: null,
      tokenHint: null,
    };
  }

  return {
    connected: true,
    login: row.account_login,
    avatarUrl: row.account_avatar,
    status: row.status,
    tokenExpiresAt: row.token_expires_at,
    lastCheckedAt: row.last_checked_at,
    lastError: row.last_error,
    tokenHint: row.token_hint,
  };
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
    .from('connections')
    .select(SAFE_CONNECTION_COLUMNS)
    .eq('user_id', user.id)
    .eq('provider', 'github')
    .maybeSingle();

  if (error) {
    console.error('GET /api/connections/github (select connections):', {
      message: redactGitHubToken(error.message ?? ''),
      code: error.code ?? null,
      details: error.details ? redactGitHubToken(error.details) : null,
      hint: error.hint ? redactGitHubToken(error.hint) : null,
    });
    return NextResponse.json(
      {
        error: 'Failed to load GitHub connection.',
        detail: redactGitHubToken(error.message ?? ''),
        code: error.code ?? null,
      },
      { status: 500 }
    );
  }

  return NextResponse.json(
    toSummary(
      data as {
        token_hint: string | null;
        account_login: string | null;
        account_avatar: string | null;
        status: ConnectionStatus;
        last_error: string | null;
        last_checked_at: string | null;
        token_expires_at: string | null;
      } | null
    )
  );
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

  const rawToken =
    typeof (body as Record<string, unknown>).token === 'string'
      ? ((body as Record<string, unknown>).token as string).trim()
      : '';

  if (rawToken.length < 10) {
    return NextResponse.json(
      { error: 'Please paste a valid GitHub Personal Access Token.' },
      { status: 400 }
    );
  }

  let verified;
  try {
    verified = await verifyToken(rawToken);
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
          error: redactGitHubToken(err.message, rawToken),
          category: err.code,
        },
        { status }
      );
    }
    return NextResponse.json(
      {
        error: 'Failed to verify GitHub token.',
        category: 'unknown',
      },
      { status: 502 }
    );
  }

  let encryptedToken: string;
  try {
    encryptedToken = encryptSecret(rawToken);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Server encryption configuration error.',
      },
      { status: 500 }
    );
  }

  const now = new Date().toISOString();
  const tokenHint = rawToken.slice(-4);
  const sanitize = (value?: string | null) =>
    value
      ? redactGitHubToken(
          value.split(encryptedToken).join('[REDACTED]'),
          rawToken
        )
      : null;

  const { data: savedRow, error: upsertError } = await supabase
    .from('connections')
    .upsert(
      {
        user_id: user.id,
        provider: 'github',
        encrypted_token: encryptedToken,
        token_hint: tokenHint,
        account_login: verified.login,
        account_avatar: verified.avatarUrl,
        status: 'active' as const,
        last_error: null,
        last_checked_at: now,
        token_expires_at: verified.expiresAt,
      },
      { onConflict: 'user_id,provider' }
    )
    .select(SAFE_CONNECTION_COLUMNS)
    .single();

  if (upsertError) {
    console.error('POST /api/connections/github (upsert connections):', {
      message: sanitize(upsertError.message) ?? '',
      code: upsertError.code ?? null,
      details: sanitize(upsertError.details),
      hint: sanitize(upsertError.hint),
    });
    return NextResponse.json(
      {
        error: 'Failed to save GitHub connection.',
        detail: sanitize(upsertError.message) ?? '',
        code: upsertError.code ?? null,
      },
      { status: 500 }
    );
  }

  return NextResponse.json(
    toSummary(
      savedRow as {
        token_hint: string | null;
        account_login: string | null;
        account_avatar: string | null;
        status: ConnectionStatus;
        last_error: string | null;
        last_checked_at: string | null;
        token_expires_at: string | null;
      }
    ),
    { status: 201 }
  );
}

export async function DELETE() {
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

  const { data: existing, error: selectError } = await supabase
    .from('connections')
    .select('id')
    .eq('user_id', user.id)
    .eq('provider', 'github')
    .maybeSingle();

  if (selectError) {
    console.error('DELETE /api/connections/github (select connections):', {
      message: redactGitHubToken(selectError.message ?? ''),
      code: selectError.code ?? null,
      details: selectError.details
        ? redactGitHubToken(selectError.details)
        : null,
      hint: selectError.hint ? redactGitHubToken(selectError.hint) : null,
    });
    return NextResponse.json(
      {
        error: 'Failed to load GitHub connection.',
        detail: redactGitHubToken(selectError.message ?? ''),
        code: selectError.code ?? null,
      },
      { status: 500 }
    );
  }

  if (existing) {
    const { error: deleteReposError } = await supabase
      .from('connected_repos')
      .delete()
      .eq('user_id', user.id)
      .eq('connection_id', existing.id);

    if (deleteReposError) {
      console.error(
        'DELETE /api/connections/github (delete connected_repos):',
        {
          message: redactGitHubToken(deleteReposError.message ?? ''),
          code: deleteReposError.code ?? null,
          details: deleteReposError.details
            ? redactGitHubToken(deleteReposError.details)
            : null,
          hint: deleteReposError.hint
            ? redactGitHubToken(deleteReposError.hint)
            : null,
        }
      );
      return NextResponse.json(
        {
          error: 'Failed to remove connected repositories.',
          detail: redactGitHubToken(deleteReposError.message ?? ''),
          code: deleteReposError.code ?? null,
        },
        { status: 500 }
      );
    }

    const { error: deleteConnError } = await supabase
      .from('connections')
      .delete()
      .eq('id', existing.id)
      .eq('user_id', user.id);

    if (deleteConnError) {
      console.error('DELETE /api/connections/github (delete connections):', {
        message: redactGitHubToken(deleteConnError.message ?? ''),
        code: deleteConnError.code ?? null,
        details: deleteConnError.details
          ? redactGitHubToken(deleteConnError.details)
          : null,
        hint: deleteConnError.hint
          ? redactGitHubToken(deleteConnError.hint)
          : null,
      });
      return NextResponse.json(
        {
          error: 'Failed to disconnect GitHub.',
          detail: redactGitHubToken(deleteConnError.message ?? ''),
          code: deleteConnError.code ?? null,
        },
        { status: 500 }
      );
    }
  }

  return NextResponse.json({ deleted: true });
}
