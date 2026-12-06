import { NextResponse } from 'next/server';
import { decryptSecret } from '@/lib/server/encryption';
import {
  GitHubApiError,
  redactGitHubToken,
  verifyToken,
} from '@/lib/server/github';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import type {
  ConnectionRecord,
  ConnectionStatus,
  GitHubConnectionSummary,
} from '@/lib/types/database';

const SAFE_CONNECTION_COLUMNS =
  'id, user_id, provider, token_hint, account_login, account_avatar, status, last_error, last_checked_at, token_expires_at, created_at';

function toSummary(row: {
  token_hint: string | null;
  account_login: string | null;
  account_avatar: string | null;
  status: ConnectionStatus;
  last_error: string | null;
  last_checked_at: string | null;
  token_expires_at: string | null;
}): GitHubConnectionSummary {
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

export async function POST() {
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

  const { data: connData, error: selectError } = await supabase
    .from('connections')
    .select(
      'id, user_id, provider, encrypted_token, token_hint, account_login, account_avatar, status, last_error, last_checked_at, token_expires_at, created_at'
    )
    .eq('user_id', user.id)
    .eq('provider', 'github')
    .maybeSingle();

  if (selectError) {
    console.error('POST /api/connections/github/test (select connections):', {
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

  if (!connData) {
    return NextResponse.json(
      { error: 'GitHub is not connected.' },
      { status: 404 }
    );
  }

  const conn = connData as ConnectionRecord;

  let token: string;
  try {
    token = decryptSecret(conn.encrypted_token);
  } catch {
    return NextResponse.json(
      { error: 'Failed to decrypt stored GitHub token.' },
      { status: 500 }
    );
  }

  const now = new Date().toISOString();

  try {
    const verified = await verifyToken(token);

    const { data: updated, error: updateError } = await supabase
      .from('connections')
      .update({
        status: 'active' as const,
        account_login: verified.login,
        account_avatar: verified.avatarUrl,
        last_error: null,
        last_checked_at: now,
        token_expires_at: verified.expiresAt ?? conn.token_expires_at,
      })
      .eq('id', conn.id)
      .eq('user_id', user.id)
      .select(SAFE_CONNECTION_COLUMNS)
      .single();

    if (updateError) {
      console.error('POST /api/connections/github/test (update active):', {
        message: redactGitHubToken(updateError.message ?? '', token),
        code: updateError.code ?? null,
        details: updateError.details
          ? redactGitHubToken(updateError.details, token)
          : null,
        hint: updateError.hint
          ? redactGitHubToken(updateError.hint, token)
          : null,
      });
      return NextResponse.json(
        {
          error: 'Failed to update connection status.',
          detail: redactGitHubToken(updateError.message ?? '', token),
          code: updateError.code ?? null,
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      connection: toSummary(
        updated as {
          token_hint: string | null;
          account_login: string | null;
          account_avatar: string | null;
          status: ConnectionStatus;
          last_error: string | null;
          last_checked_at: string | null;
          token_expires_at: string | null;
        }
      ),
    });
  } catch (err) {
    const category = err instanceof GitHubApiError ? err.code : 'unknown';
    const message =
      err instanceof Error
        ? redactGitHubToken(err.message, token)
        : 'GitHub token check failed.';

    const { data: failedRow, error: updateError } = await supabase
      .from('connections')
      .update({
        status: 'failed' as const,
        last_error: message,
        last_checked_at: now,
      })
      .eq('id', conn.id)
      .eq('user_id', user.id)
      .select(SAFE_CONNECTION_COLUMNS)
      .single();

    if (updateError) {
      console.error('POST /api/connections/github/test (update failed):', {
        message: redactGitHubToken(updateError.message ?? '', token),
        code: updateError.code ?? null,
        details: updateError.details
          ? redactGitHubToken(updateError.details, token)
          : null,
        hint: updateError.hint
          ? redactGitHubToken(updateError.hint, token)
          : null,
      });
      return NextResponse.json(
        {
          error: 'Failed to update connection status.',
          detail: redactGitHubToken(updateError.message ?? '', token),
          code: updateError.code ?? null,
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: false,
      category,
      error: message,
      connection: toSummary(
        failedRow as {
          token_hint: string | null;
          account_login: string | null;
          account_avatar: string | null;
          status: ConnectionStatus;
          last_error: string | null;
          last_checked_at: string | null;
          token_expires_at: string | null;
        }
      ),
    });
  }
}
