import { NextRequest, NextResponse } from 'next/server';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';

const TASK_COLUMNS =
  'id, user_id, title, goal, repo, status, state, last_message_at, created_at, updated_at';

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
    return NextResponse.json({ error: 'Chat ID is required.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  if (
    !body ||
    typeof body !== 'object' ||
    typeof (body as Record<string, unknown>).title !== 'string'
  ) {
    return NextResponse.json(
      { error: 'title must be a non-empty string.' },
      { status: 400 }
    );
  }

  const trimmedTitle = (body as Record<string, string>).title.trim();
  if (!trimmedTitle || trimmedTitle.length > 120) {
    return NextResponse.json(
      { error: 'Title must be between 1 and 120 characters.' },
      { status: 400 }
    );
  }

  const { data: updated, error } = await supabase
    .from('tasks')
    .update({
      title: trimmedTitle,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('user_id', user.id)
    .select(TASK_COLUMNS)
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: 'Failed to rename chat.' },
      { status: 500 }
    );
  }

  if (!updated) {
    return NextResponse.json({ error: 'Chat not found.' }, { status: 404 });
  }

  return NextResponse.json({ task: updated });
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
    return NextResponse.json({ error: 'Chat ID is required.' }, { status: 400 });
  }

  // Delete events first in case foreign key does not cascade, then delete task
  await supabase
    .from('task_events')
    .delete()
    .eq('task_id', id)
    .eq('user_id', user.id);

  const { data: deleted, error } = await supabase
    .from('tasks')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)
    .select('id')
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: 'Failed to delete chat.' },
      { status: 500 }
    );
  }

  if (!deleted) {
    return NextResponse.json({ error: 'Chat not found.' }, { status: 404 });
  }

  return NextResponse.json({ deleted: true, id: deleted.id });
}
