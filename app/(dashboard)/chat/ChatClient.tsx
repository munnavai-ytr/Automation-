"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Plus, Send, Loader2, AlertTriangle, Bot, User } from "lucide-react";
import { cn, timeAgo } from "@/lib/utils";
import type { ChatSessionRow, ChatMessageRow } from "@/types/database";

export function ChatClient({
  initialSessions,
}: {
  initialSessions: ChatSessionRow[];
}) {
  const [sessions, setSessions] = useState<ChatSessionRow[]>(initialSessions);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(
    initialSessions[0]?.id ?? null
  );
  const [messages, setMessages] = useState<ChatMessageRow[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const loadMessages = useCallback(async (sessionId: string) => {
    setLoadingMessages(true);
    try {
      const res = await fetch(`/api/chat/messages?sessionId=${sessionId}`);
      const data = await res.json();
      if (res.ok) setMessages(data.messages);
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    if (activeSessionId) loadMessages(activeSessionId);
  }, [activeSessionId, loadMessages]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  async function handleNewSession() {
    const res = await fetch("/api/chat/sessions", { method: "POST" });
    const data = await res.json();
    if (res.ok) {
      setSessions((prev) => [data.session, ...prev]);
      setActiveSessionId(data.session.id);
      setMessages([]);
    }
  }

  async function handleSend() {
    if (!input.trim() || !activeSessionId || sending) return;
    const text = input;
    setInput("");
    setSending(true);

    // Optimistic append
    const optimisticMsg: ChatMessageRow = {
      id: `temp-${Date.now()}`,
      session_id: activeSessionId,
      user_id: "",
      role: "user",
      content: text,
      provider: null,
      model: null,
      key_id: null,
      failover_from: null,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticMsg]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: activeSessionId, message: text }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            ...optimisticMsg,
            id: `err-${Date.now()}`,
            role: "system",
            content: `Error: ${data.error}`,
          },
        ]);
      } else {
        await loadMessages(activeSessionId);
      }
    } finally {
      setSending(false);
    }
  }

  const activeSession = sessions.find((s) => s.id === activeSessionId);

  return (
    <div className="flex h-screen">
      {/* Session list */}
      <div className="w-72 shrink-0 border-r border-border-subtle flex flex-col">
        <div className="p-4 border-b border-border-subtle">
          <button onClick={handleNewSession} className="btn-primary w-full">
            <Plus size={15} /> New chat
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {sessions.map((s) => (
            <button
              key={s.id}
              onClick={() => setActiveSessionId(s.id)}
              className={cn(
                "w-full text-left px-3 py-2.5 rounded-xl transition-colors",
                activeSessionId === s.id
                  ? "bg-accent/10 text-text-primary"
                  : "text-text-secondary hover:bg-bg-overlay"
              )}
            >
              <p className="text-sm font-medium truncate">{s.title}</p>
              <p className="text-xs text-text-muted mt-0.5">
                {timeAgo(s.updated_at)}
              </p>
            </button>
          ))}
          {sessions.length === 0 && (
            <p className="text-xs text-text-muted text-center py-8">
              No chats yet
            </p>
          )}
        </div>
      </div>

      {/* Active conversation */}
      <div className="flex-1 flex flex-col min-w-0">
        <PageHeader
          title={activeSession?.title ?? "Agent Chat"}
          description="Talk to your agent. It auto-switches keys/models on failure without stopping."
        />

        <div ref={scrollRef} className="flex-1 overflow-y-auto px-8 py-6 space-y-4">
          {!activeSessionId ? (
            <div className="h-full flex items-center justify-center text-text-muted text-sm">
              Start a new chat to begin
            </div>
          ) : loadingMessages ? (
            <div className="h-full flex items-center justify-center">
              <Loader2 className="animate-spin text-text-muted" size={20} />
            </div>
          ) : messages.length === 0 ? (
            <div className="h-full flex items-center justify-center text-text-muted text-sm">
              Send a message to get started
            </div>
          ) : (
            messages.map((msg) => <MessageBubble key={msg.id} message={msg} />)
          )}
        </div>

        <div className="p-4 border-t border-border-subtle">
          <div className="flex items-end gap-2 max-w-3xl mx-auto">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder={
                activeSessionId ? "Message your agent..." : "Start a new chat first"
              }
              disabled={!activeSessionId}
              rows={1}
              className="input-base resize-none flex-1"
            />
            <button
              onClick={handleSend}
              disabled={!input.trim() || !activeSessionId || sending}
              className="btn-primary h-[42px] px-4"
            >
              {sending ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Send size={16} />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function MessageBubble({ message }: { message: ChatMessageRow }) {
  const isUser = message.role === "user";
  const isSystem = message.role === "system";

  if (isSystem) {
    return (
      <div className="flex items-center gap-2 justify-center">
        <AlertTriangle size={14} className="text-danger" />
        <span className="text-xs text-danger">{message.content}</span>
      </div>
    );
  }

  return (
    <div className={cn("flex gap-3 max-w-3xl mx-auto", isUser && "flex-row-reverse")}>
      <div
        className={cn(
          "h-7 w-7 rounded-full flex items-center justify-center shrink-0",
          isUser ? "bg-bg-overlay" : "bg-accent/15"
        )}
      >
        {isUser ? (
          <User size={14} className="text-text-secondary" />
        ) : (
          <Bot size={14} className="text-accent" />
        )}
      </div>
      <div className={cn("flex flex-col gap-1", isUser && "items-end")}>
        <div
          className={cn(
            "rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap",
            isUser
              ? "bg-accent text-white rounded-tr-sm"
              : "bg-bg-raised border border-border-subtle text-text-primary rounded-tl-sm"
          )}
        >
          {message.content}
        </div>
        {!isUser && message.provider && (
          <span className="text-xs text-text-muted px-1">
            {message.provider} / {message.model}
            {message.failover_from ? " · switched after error" : ""}
          </span>
        )}
      </div>
    </div>
  );
}
