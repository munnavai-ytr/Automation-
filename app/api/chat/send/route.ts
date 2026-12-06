import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { OrchestrationExhaustedError, runWithFailover } from '@/lib/ai/orchestrator';
import { createServerSupabaseClient } from '@/lib/supabase/server';

const sendSchema = z.object({
  sessionId: z.string().uuid().optional().nullable(),
  content: z.string().trim().min(1, 'Message cannot be empty').max(32000),
});

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const parsed = sendSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid chat payload' },
        { status: 400 }
      );
    }

    const { content } = parsed.data;
    let sessionId = parsed.data.sessionId ?? null;

    if (sessionId) {
      const { data: existing } = await supabase
        .from('chat_sessions')
        .select('id, title')
        .eq('id', sessionId)
        .eq('user_id', user.id)
        .maybeSingle();

      if (!existing) {
        return NextResponse.json({ error: 'Chat session not found' }, { status: 404 });
      }
    } else {
      const autoTitle =
        content.length > 52 ? `${content.slice(0, 49).trim()}...` : content;
      const { data: newSession, error: sessionErr } = await supabase
        .from('chat_sessions')
        .insert({ user_id: user.id, title: autoTitle })
        .select('*')
        .single();

      if (sessionErr || !newSession) {
        return NextResponse.json(
          { error: sessionErr?.message ?? 'Failed to create chat session' },
          { status: 500 }
        );
      }
      sessionId = newSession.id;
    }

    // Persist user message immediately
    const { data: userMessage, error: userMsgErr } = await supabase
      .from('chat_messages')
      .insert({
        session_id: sessionId,
        user_id: user.id,
        role: 'user',
        content,
      })
      .select('*')
      .single();

    if (userMsgErr || !userMessage) {
      return NextResponse.json(
        { error: userMsgErr?.message ?? 'Failed to save message' },
        { status: 500 }
      );
    }

    // Fetch recent history for conversation context
    const { data: history } = await supabase
      .from('chat_messages')
      .select('role, content')
      .eq('session_id', sessionId)
      .eq('user_id', user.id)
      .order('created_at', { ascending: true })
      .limit(24);

    const turnMessages = (history ?? []).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    try {
      const result = await runWithFailover({
        supabase,
        userId: user.id,
        context: 'chat',
        messages: turnMessages,
      });

      const { data: assistantMessage, error: assistantErr } = await supabase
        .from('chat_messages')
        .insert({
          session_id: sessionId,
          user_id: user.id,
          role: 'assistant',
          content: result.text,
          provider_used: result.providerUsed,
          model_used: result.modelUsed,
          key_label: result.keyLabel,
          failover_occurred: result.failoverOccurred,
          failover_note: result.failoverNote,
          attempts: result.attempts,
        })
        .select('*')
        .single();

      if (assistantErr || !assistantMessage) {
        return NextResponse.json(
          { error: assistantErr?.message ?? 'Failed to save assistant reply' },
          { status: 500 }
        );
      }

      const { data: session } = await supabase
        .from('chat_sessions')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', sessionId)
        .eq('user_id', user.id)
        .select('*')
        .single();

      return NextResponse.json({
        session,
        userMessage,
        assistantMessage,
      });
    } catch (err) {
      if (err instanceof OrchestrationExhaustedError) {
        return NextResponse.json(
          {
            error: err.message,
            attempts: err.attempts,
            sessionId,
            userMessage,
          },
          { status: 502 }
        );
      }
      throw err;
    }
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Chat execution failed' },
      { status: 500 }
    );
  }
}
