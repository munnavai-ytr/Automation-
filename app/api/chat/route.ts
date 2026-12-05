import { NextResponse } from "next/server";
import { createClient, createServiceRoleClient } from "@/lib/supabase/server";
import { buildCandidateQueue, runWithFailover } from "@/lib/ai/orchestrator";
import type { ApiKeyRow, AgentConfigRow, ChatMessageRow } from "@/types/database";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json();
  const { sessionId, message } = body as { sessionId: string; message: string };

  if (!sessionId || !message?.trim()) {
    return NextResponse.json({ error: "sessionId and message are required" }, { status: 400 });
  }

  const admin = createServiceRoleClient();

  // Verify the session belongs to this user.
  const { data: session } = await admin
    .from("chat_sessions")
    .select("*")
    .eq("id", sessionId)
    .eq("user_id", user.id)
    .single();

  if (!session) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  // Save the user's message first.
  await admin.from("chat_messages").insert({
    session_id: sessionId,
    user_id: user.id,
    role: "user",
    content: message,
  });

  // Load keys + config + history.
  const [{ data: keys }, { data: config }, { data: history }] = await Promise.all([
    admin.from("api_keys").select("*").eq("user_id", user.id),
    admin.from("agent_configs").select("*").eq("user_id", user.id).maybeSingle(),
    admin
      .from("chat_messages")
      .select("*")
      .eq("session_id", sessionId)
      .order("created_at", { ascending: true })
      .limit(50),
  ]);

  const typedConfig = config as AgentConfigRow | null;
  const candidates = buildCandidateQueue(
    (keys ?? []) as ApiKeyRow[],
    typedConfig?.preferred_provider_order ?? ["gemini", "openrouter", "deepseek"]
  );

  const messages = ((history ?? []) as ChatMessageRow[])
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({ role: m.role, content: m.content }));

  try {
    const result = await runWithFailover({
      userId: user.id,
      sessionId,
      messages,
      candidates,
    });

    await admin.from("chat_messages").insert({
      session_id: sessionId,
      user_id: user.id,
      role: "assistant",
      content: result.content,
      provider: result.usedProvider,
      model: result.usedModel,
      key_id: result.usedKeyId,
      failover_from: result.failoverHistory.length
        ? { history: result.failoverHistory }
        : null,
    });

    return NextResponse.json({
      content: result.content,
      usedProvider: result.usedProvider,
      usedModel: result.usedModel,
      failedOver: result.failoverHistory.length > 0,
      failoverHistory: result.failoverHistory,
    });
  } catch (e) {
    const errorMsg = e instanceof Error ? e.message : "All providers failed";
    await admin.from("chat_messages").insert({
      session_id: sessionId,
      user_id: user.id,
      role: "system",
      content: `Error: ${errorMsg}`,
    });
    return NextResponse.json({ error: errorMsg }, { status: 502 });
  }
}
