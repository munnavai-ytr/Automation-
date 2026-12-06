import { NextRequest, NextResponse } from 'next/server';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';

const TASK_COLUMNS =
  'id, user_id, kind, title, goal, repo, status, state, last_message_at, created_at, updated_at';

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
    .select(TASK_COLUMNS)
    .eq('user_id', user.id)
    .eq('kind', 'chat')
    .order('updated_at', { ascending: false });

  if (error) {
    return NextResponse.json(
      { error: 'Failed to load chats.' },
      { status: 500 }
    );
  }

  return NextResponse.json({ tasks: data ?? [] });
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

  let title = 'New chat';
  let goal = 'New conversation';

  try {
    const raw = await request.text();
    if (raw.trim()) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (typeof parsed.title === 'string' && parsed.title.trim()) {
        title = parsed.title.trim().slice(0, 40);
      }
      if (typeof parsed.goal === 'string' && parsed.goal.trim()) {
        goal = parsed.goal.trim().slice(0, 200);
      }
    }
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const now = new Date().toISOString();

  const { data, error } = await supabase
    .from('tasks')
    .insert({
      user_id: user.id,
      kind: 'chat',
      title,
      goal,
      repo: null,
      status: 'idle',
      state: {},
      last_message_at: null,
      updated_at: now,
    })
    .select(TASK_COLUMNS)
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: 'Failed to create chat.' },
      { status: 500 }
    );
  }

  return NextResponse.json({ task: data }, { status: 201 });
}
