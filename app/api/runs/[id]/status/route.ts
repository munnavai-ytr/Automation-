import { NextRequest, NextResponse } from 'next/server';
import { MAX_RUN_STEPS } from '@/lib/server/agent/protocol';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import type { TaskEventRecord, TaskRecord, TaskStatus } from '@/lib/types/database';

const RUN_COLUMNS =
  'id, user_id, kind, title, goal, repo, branch, pr_url, step_count, status, state, last_message_at, created_at, updated_at';

const EVENT_COLUMNS = 'id, task_id, user_id, type, message, meta, created_at';

type StatusAction = 'pause' | 'resume' | 'stop';

function isStatusAction(value: unknown): value is StatusAction {
  return value === 'pause' || value === 'resume' || value === 'stop';
}

export async function POST(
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
    return NextResponse.json({ error: 'Run ID is required.' }, { status: 400 });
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

  const action = (body as Record<string, unknown>).action;
  if (!isStatusAction(action)) {
    return NextResponse.json(
      { error: 'action must be one of "pause", "resume", or "stop".' },
      { status: 400 }
    );
  }

  const { data: run, error: loadError } = await supabase
    .from('tasks')
    .select(RUN_COLUMNS)
    .eq('id', id)
    .eq('user_id', user.id)
    .eq('kind', 'run')
    .maybeSingle();

  if (loadError) {
    console.error('POST /api/runs/[id]/status (select tasks):', {
      message: loadError.message,
      code: loadError.code ?? null,
      details: loadError.details ?? null,
      hint: loadError.hint ?? null,
    });
    return NextResponse.json(
      {
        error: 'Failed to load run.',
        detail: loadError.message,
        code: loadError.code ?? null,
      },
      { status: 500 }
    );
  }

  if (!run) {
    return NextResponse.json({ error: 'Run not found.' }, { status: 404 });
  }

  const currentStatus = run.status as TaskStatus;
  const currentStep = typeof run.step_count === 'number' ? run.step_count : 0;

  if (
    currentStatus === 'done' ||
    currentStatus === 'failed' ||
    currentStatus === 'stopped'
  ) {
    return NextResponse.json(
      { error: `Run is already ${currentStatus} and cannot be changed.` },
      { status: 400 }
    );
  }

  let nextStatus: TaskStatus = currentStatus;
  let statusMessage = '';

  if (action === 'pause') {
    nextStatus = 'paused';
    statusMessage = 'Run paused by user.';
  } else if (action === 'resume') {
    if (currentStep >= MAX_RUN_STEPS) {
      return NextResponse.json(
        {
          error: `Run already reached the ${MAX_RUN_STEPS}-step safety limit and cannot resume.`,
        },
        { status: 400 }
      );
    }
    nextStatus = 'running';
    statusMessage =
      currentStatus === 'idle' ? 'Run started by user.' : 'Run resumed by user.';
  } else if (action === 'stop') {
    nextStatus = 'stopped';
    statusMessage = 'Run stopped by user.';
  }

  if (nextStatus === currentStatus) {
    return NextResponse.json({
      run: run as TaskRecord,
      event: null,
    });
  }

  const nowIso = new Date().toISOString();

  const { data: updated, error: updateError } = await supabase
    .from('tasks')
    .update({
      status: nextStatus,
      updated_at: nowIso,
    })
    .eq('id', id)
    .eq('user_id', user.id)
    .eq('kind', 'run')
    .select(RUN_COLUMNS)
    .single();

  if (updateError) {
    console.error('POST /api/runs/[id]/status (update tasks):', {
      message: updateError.message,
      code: updateError.code ?? null,
      details: updateError.details ?? null,
      hint: updateError.hint ?? null,
    });
    return NextResponse.json(
      {
        error: 'Failed to update run status.',
        detail: updateError.message,
        code: updateError.code ?? null,
      },
      { status: 500 }
    );
  }

  const { data: insertedEvent, error: eventError } = await supabase
    .from('task_events')
    .insert({
      task_id: id,
      user_id: user.id,
      type: 'status',
      message: statusMessage,
      meta: { status: nextStatus, step: currentStep },
    })
    .select(EVENT_COLUMNS)
    .single();

  if (eventError) {
    console.error('POST /api/runs/[id]/status (insert task_events):', {
      message: eventError.message,
      code: eventError.code ?? null,
      details: eventError.details ?? null,
      hint: eventError.hint ?? null,
    });
  }

  return NextResponse.json({
    run: updated as TaskRecord,
    event: (insertedEvent ?? null) as TaskEventRecord | null,
  });
}
