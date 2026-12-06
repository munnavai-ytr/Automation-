import { NextRequest, NextResponse } from 'next/server';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';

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
    return NextResponse.json({ error: 'Chat ID is required.' }, { status: 400 });
  }

  const { data: task, error: taskError } = await supabase
    .from('tasks')
    .select('id, title, goal, status')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle();

  if (taskError || !task) {
    return NextResponse.json({ error: 'Chat not found.' }, { status: 404 });
  }

  const { data: events, error: eventsError } = await supabase
    .from('task_events')
    .select(EVENT_COLUMNS)
    .eq('task_id', id)
    .eq('user_id', user.id)
    .order('created_at', { ascending: true });

  if (eventsError) {
    return NextResponse.json(
      { error: 'Failed to load messages.' },
      { status: 500 }
    );
  }

  return NextResponse.json({ task, events: events ?? [] });
}
