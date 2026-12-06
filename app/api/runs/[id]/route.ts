import { NextRequest, NextResponse } from 'next/server';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import type { TaskEventRecord, TaskRecord } from '@/lib/types/database';

const RUN_COLUMNS =
  'id, user_id, kind, title, goal, repo, branch, pr_url, step_count, status, state, last_message_at, created_at, updated_at';

const EVENT_COLUMNS = 'id, task_id, user_id, type, message, meta, created_at';

export async function GET(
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
    return NextResponse.json({ error: 'Run ID is required.' }, { status: 400 });
  }

  const { data: run, error: runError } = await supabase
    .from('tasks')
    .select(RUN_COLUMNS)
    .eq('id', id)
    .eq('user_id', user.id)
    .eq('kind', 'run')
    .maybeSingle();

  if (runError) {
    console.error('GET /api/runs/[id] (select tasks):', {
      message: runError.message,
      code: runError.code ?? null,
      details: runError.details ?? null,
      hint: runError.hint ?? null,
    });
    return NextResponse.json(
      {
        error: 'Failed to load run.',
        detail: runError.message,
        code: runError.code ?? null,
      },
      { status: 500 }
    );
  }

  if (!run) {
    return NextResponse.json({ error: 'Run not found.' }, { status: 404 });
  }

  const { data: events, error: eventsError } = await supabase
    .from('task_events')
    .select(EVENT_COLUMNS)
    .eq('task_id', id)
    .eq('user_id', user.id)
    .order('created_at', { ascending: true });

  if (eventsError) {
    console.error('GET /api/runs/[id] (select task_events):', {
      message: eventsError.message,
      code: eventsError.code ?? null,
      details: eventsError.details ?? null,
      hint: eventsError.hint ?? null,
    });
    return NextResponse.json(
      {
        error: 'Failed to load run timeline.',
        detail: eventsError.message,
        code: eventsError.code ?? null,
      },
      { status: 500 }
    );
  }

  return NextResponse.json({
    run: run as TaskRecord,
    events: (events ?? []) as TaskEventRecord[],
  });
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
    return NextResponse.json({ error: 'Run ID is required.' }, { status: 400 });
  }

  const { data: existing, error: findError } = await supabase
    .from('tasks')
    .select('id')
    .eq('id', id)
    .eq('user_id', user.id)
    .eq('kind', 'run')
    .maybeSingle();

  if (findError) {
    console.error('DELETE /api/runs/[id] (select tasks):', {
      message: findError.message,
      code: findError.code ?? null,
      details: findError.details ?? null,
      hint: findError.hint ?? null,
    });
    return NextResponse.json(
      {
        error: 'Failed to verify run ownership.',
        detail: findError.message,
        code: findError.code ?? null,
      },
      { status: 500 }
    );
  }

  if (!existing) {
    return NextResponse.json({ error: 'Run not found.' }, { status: 404 });
  }

  const { error: delEventsError } = await supabase
    .from('task_events')
    .delete()
    .eq('task_id', id)
    .eq('user_id', user.id);

  if (delEventsError) {
    console.error('DELETE /api/runs/[id] (delete task_events):', {
      message: delEventsError.message,
      code: delEventsError.code ?? null,
      details: delEventsError.details ?? null,
      hint: delEventsError.hint ?? null,
    });
    return NextResponse.json(
      {
        error: 'Failed to delete run events.',
        detail: delEventsError.message,
        code: delEventsError.code ?? null,
      },
      { status: 500 }
    );
  }

  const { data: deleted, error: delTaskError } = await supabase
    .from('tasks')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)
    .eq('kind', 'run')
    .select('id')
    .maybeSingle();

  if (delTaskError) {
    console.error('DELETE /api/runs/[id] (delete tasks):', {
      message: delTaskError.message,
      code: delTaskError.code ?? null,
      details: delTaskError.details ?? null,
      hint: delTaskError.hint ?? null,
    });
    return NextResponse.json(
      {
        error: 'Failed to delete run.',
        detail: delTaskError.message,
        code: delTaskError.code ?? null,
      },
      { status: 500 }
    );
  }

  if (!deleted) {
    return NextResponse.json({ error: 'Run not found.' }, { status: 404 });
  }

  return NextResponse.json({ deleted: true, id: deleted.id });
}
