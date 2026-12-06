import ChatClient from '@/components/chat/ChatClient';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import type { ChatMessageRow } from '@/types/database';

export const dynamic = 'force-dynamic';

export default async function ChatPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return null;
  }

  const [sessionsRes, keysRes] = await Promise.all([
    supabase
      .from('chat_sessions')
      .select('*')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false })
      .limit(40),
    supabase
      .from('api_keys')
      .select('id, selected_models')
      .eq('user_id', user.id)
      .eq('is_active', true),
  ]);

  const sessions = sessionsRes.data ?? [];
  const activeSessionId = sessions[0]?.id ?? null;

  let initialMessages: ChatMessageRow[] = [];
  if (activeSessionId) {
    const msgRes = await supabase
      .from('chat_messages')
      .select('*')
      .eq('session_id', activeSessionId)
      .eq('user_id', user.id)
      .order('created_at', { ascending: true });
    initialMessages = msgRes.data ?? [];
  }

  const hasActiveKeys = (keysRes.data ?? []).some(
    (k) => k.selected_models.length > 0
  );

  return (
    <ChatClient
      initialSessions={sessions}
      initialActiveSessionId={activeSessionId}
      initialMessages={initialMessages}
      hasActiveKeys={hasActiveKeys}
    />
  );
}
