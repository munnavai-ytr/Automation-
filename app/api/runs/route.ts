import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { isValidRepoFullName, redactGitHubToken } from '@/lib/server/github';
import { assertRepoAccess, RepoAccessError } from '@/lib/server/github-access';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import type { RunState, TaskRecord } from '@/lib/types/database';

const RUN_COLUMNS =
  'id, user_id, kind, title, goal, repo, branch, pr_url, step_count, status, state, last_message_at, created_at, updated_at';

function buildBranchSlug(goal: string): string {
  const slug = goal
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28)
    .replace(/-+$/g, '');

  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += chars[bytes[i] % chars.length];
  }

  return `agentforge/${slug || 'run'}-${suffix}`;
}

function isValidBranchName(branch: string): boolean {
  if (!branch || branch.length > 120) return false;
  if (/[\s~^:?*\\\[\]\x00-\x1f\x7f]/.test(branch)) return false;
  if (branch.includes('..') || branch.startsWith('/') || branch.endsWith('/')) {
    return false;
  }
  return true;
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
    .from('tasks')
    .select(RUN_COLUMNS)
    .eq('user_id', user.id)
    .eq('kind', 'run')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('GET /api/runs (select tasks):', {
      message: error.message,
      code: error.code ?? null,
      details: error.details ?? null,
      hint: error.hint ?? null,
    });
    return NextResponse.json(
      {
        error: 'Failed to load runs.',
        detail: error.message,
        code: error.code ?? null,
      },
      { status: 500 }
    );
  }

  return NextResponse.json({ runs: (data ?? []) as TaskRecord[] });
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
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const payload = body as Record<string, unknown>;
  const repo = typeof payload.repo === 'string' ? payload.repo.trim() : '';
  const goal = typeof payload.goal === 'string' ? payload.goal.trim() : '';
  const rawBaseBranch =
    typeof payload.baseBranch === 'string' ? payload.baseBranch.trim() : '';

  if (!isValidRepoFullName(repo)) {
    return NextResponse.json(
      { error: 'A valid connected repository (owner/name) is required.' },
      { status: 400 }
    );
  }

  if (!goal) {
    return NextResponse.json(
      { error: 'Goal is required.' },
      { status: 400 }
    );
  }

  if (goal.length > 2000) {
    return NextResponse.json(
      { error: 'Goal must be 2,000 characters or fewer.' },
      { status: 400 }
    );
  }

  if (rawBaseBranch && !isValidBranchName(rawBaseBranch)) {
    return NextResponse.json(
      { error: 'Invalid base branch name.' },
      { status: 400 }
    );
  }

  let connectedRepo;
  try {
    connectedRepo = await assertRepoAccess(user.id, repo, 'read');
  } catch (err) {
    if (err instanceof RepoAccessError) {
      return NextResponse.json(
        {
          error: err.message,
          detail: err.detail,
          code: err.dbCode ?? err.code,
        },
        { status: err.status }
      );
    }
    return NextResponse.json(
      { error: 'Failed to verify repository access.' },
      { status: 500 }
    );
  }

  const baseBranch = rawBaseBranch || connectedRepo.default_branch || 'main';
  const branch = buildBranchSlug(goal);
  const title = goal.slice(0, 60);
  const nowIso = new Date().toISOString();

  const initialState: RunState = {
    baseBranch,
    plan: [],
    history: [],
    filesRead: {},
    staged: {},
    tree: [],
  };

  const { data: created, error: insertError } = await supabase
    .from('tasks')
    .insert({
      user_id: user.id,
      kind: 'run',
      title,
      goal,
      repo: connectedRepo.full_name,
      branch,
      pr_url: null,
      step_count: 0,
      status: 'idle',
      state: initialState,
      last_message_at: nowIso,
      updated_at: nowIso,
    })
    .select(RUN_COLUMNS)
    .single();

  if (insertError) {
    console.error('POST /api/runs (insert tasks):', {
      message: redactGitHubToken(insertError.message ?? ''),
      code: insertError.code ?? null,
      details: insertError.details ?? null,
      hint: insertError.hint ?? null,
    });
    return NextResponse.json(
      {
        error: 'Failed to create run.',
        detail: insertError.message,
        code: insertError.code ?? null,
      },
      { status: 500 }
    );
  }

  const { error: eventError } = await supabase.from('task_events').insert({
    task_id: created.id,
    user_id: user.id,
    type: 'status',
    message: `Run created for ${connectedRepo.full_name} (${baseBranch}).`,
    meta: { status: 'idle', step: 0 },
  });

  if (eventError) {
    console.error('POST /api/runs (insert initial task_event):', {
      message: eventError.message,
      code: eventError.code ?? null,
      details: eventError.details ?? null,
      hint: eventError.hint ?? null,
    });
  }

  return NextResponse.json({ run: created as TaskRecord }, { status: 201 });
}
