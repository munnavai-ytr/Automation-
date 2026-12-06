import { NextRequest, NextResponse } from 'next/server';
import { redactGitHubToken } from '@/lib/server/github';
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

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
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

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json(
      { error: 'Repository ID is required.' },
      { status: 400 }
    );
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
  const updates: { access_mode?: RepoAccessMode; enabled?: boolean } = {};

  if (payload.access_mode !== undefined) {
    if (!isValidAccessMode(payload.access_mode)) {
      return NextResponse.json(
        { error: 'Invalid access_mode value.' },
        { status: 400 }
      );
    }
    updates.access_mode = payload.access_mode;
  }

  if (payload.enabled !== undefined) {
    if (typeof payload.enabled !== 'boolean') {
      return NextResponse.json(
        { error: 'enabled must be a boolean.' },
        { status: 400 }
      );
    }
    updates.enabled = payload.enabled;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { error: 'Provide access_mode or enabled to update.' },
      { status: 400 }
    );
  }

  const { data: updated, error: updateError } = await supabase
    .from('connected_repos')
    .update(updates)
    .eq('id', id)
    .eq('user_id', user.id)
    .select(SAFE_CONNECTED_REPO_COLUMNS)
    .maybeSingle();

  if (updateError) {
    console.error('PATCH /api/connected-repos/[id] (update connected_repos):', {
      message: redactGitHubToken(updateError.message ?? ''),
      code: updateError.code ?? null,
      details: updateError.details
        ? redactGitHubToken(updateError.details)
        : null,
      hint: updateError.hint ? redactGitHubToken(updateError.hint) : null,
    });
    return NextResponse.json(
      {
        error: 'Failed to update repository settings.',
        detail: redactGitHubToken(updateError.message ?? ''),
        code: updateError.code ?? null,
      },
      { status: 500 }
    );
  }

  if (!updated) {
    return NextResponse.json(
      { error: 'Connected repository not found.' },
      { status: 404 }
    );
  }

  return NextResponse.json({ repo: updated as ConnectedRepoRecord });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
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

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json(
      { error: 'Repository ID is required.' },
      { status: 400 }
    );
  }

  const { data: deleted, error: deleteError } = await supabase
    .from('connected_repos')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)
    .select('id')
    .maybeSingle();

  if (deleteError) {
    console.error(
      'DELETE /api/connected-repos/[id] (delete connected_repos):',
      {
        message: redactGitHubToken(deleteError.message ?? ''),
        code: deleteError.code ?? null,
        details: deleteError.details
          ? redactGitHubToken(deleteError.details)
          : null,
        hint: deleteError.hint ? redactGitHubToken(deleteError.hint) : null,
      }
    );
    return NextResponse.json(
      {
        error: 'Failed to remove repository.',
        detail: redactGitHubToken(deleteError.message ?? ''),
        code: deleteError.code ?? null,
      },
      { status: 500 }
    );
  }

  if (!deleted) {
    return NextResponse.json(
      { error: 'Connected repository not found.' },
      { status: 404 }
    );
  }

  return NextResponse.json({ deleted: true });
}
