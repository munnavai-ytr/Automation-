import { createClient } from "@/lib/supabase/server";
import { ChatClient } from "./ChatClient";
import type { ChatSessionRow } from "@/types/database";

export default async function ChatPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: sessions } = await supabase
    .from("chat_sessions")
    .select("*")
    .eq("user_id", user!.id)
    .order("updated_at", { ascending: false });

  return <ChatClient initialSessions={(sessions ?? []) as ChatSessionRow[]} />;
}
