'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import Markdown from 'react-markdown';
import {
  Plus,
  Send,
  Trash2,
  MessageSquare,
  Loader2,
  AlertCircle,
  PanelLeft,
  ChevronDown,
  ChevronUp,
  X,
  KeyRound,
} from 'lucide-react';
import { PROVIDERS } from '@/lib/ai/providers';
import type { ChatMessageRow, ChatSessionRow } from '@/types/database';

interface ChatClientProps {
  initialSessions: ChatSessionRow[];
  initialActiveSessionId: string | null;
  initialMessages: ChatMessageRow[];
  hasActiveKeys: boolean;
}

export default function ChatClient({
  initialSessions,
  initialActiveSessionId,
  initialMessages,
  hasActiveKeys,
}: ChatClientProps) {
  const [sessions, setSessions] = useState<ChatSessionRow[]>(initialSessions);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(
    initialActiveSessionId
  );
  const [messages, setMessages] = useState<ChatMessageRow[]>(initialMessages);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingThread, setLoadingThread] = useState(false);
  const [mobileSessionsOpen, setMobileSessionsOpen] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [expandedAttemptMsgId, setExpandedAttemptMsgId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  async function selectSession(sessionId: string) {
    setActiveSessionId(sessionId);
    setMobileSessionsOpen(false);
    setErrorBanner(null);
    setLoadingThread(true);

    try {
      const res = await fetch(`/api/chat/sessions/${sessionId}`);
      if (res.ok) {
        const data = (await res.json()) as { messages: ChatMessageRow[] };
        setMessages(data.messages);
      }
    } finally {
      setLoadingThread(false);
    }
  }

  function startNewChat() {
    setActiveSessionId(null);
    setMessages([]);
    setErrorBanner(null);
    setMobileSessionsOpen(false);
  }

  async function deleteSession(sessionId: string) {
    const res = await fetch(`/api/chat/sessions/${sessionId}`, { method: 'DELETE' });
    if (!res.ok) return;
    setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    if (activeSessionId === sessionId) {
      setActiveSessionId(null);
      setMessages([]);
    }
  }

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;

    setSending(true);
    setErrorBanner(null);
    setInput('');

    const optimisticId = `temp-${Date.now()}`;
    const optimisticMsg: ChatMessageRow = {
      id: optimisticId,
      session_id: activeSessionId ?? 'pending',
      user_id: 'me',
      role: 'user',
      content: trimmed,
      provider_used: null,
      model_used: null,
      key_label: null,
      failover_occurred: false,
      failover_note: null,
      attempts: [],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, optimisticMsg]);

    try {
      const res = await fetch('/api/chat/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: activeSessionId,
          content: trimmed,
        }),
      });

      const data = (await res.json()) as {
        session?: ChatSessionRow;
        userMessage?: ChatMessageRow;
        assistantMessage?: ChatMessageRow;
        sessionId?: string;
        error?: string;
      };

      if (!res.ok || !data.assistantMessage) {
        setErrorBanner(data.error ?? 'Failed to get response from any configured model.');
        if (data.userMessage) {
          setMessages((prev) =>
            prev.map((m) => (m.id === optimisticId ? data.userMessage! : m))
          );
        }
        if (data.sessionId && !activeSessionId) {
          setActiveSessionId(data.sessionId);
        }
        return;
      }

      if (data.session) {
        const savedSession = data.session;
        setActiveSessionId(savedSession.id);
        setSessions((prev) => {
          const exists = prev.some((s) => s.id === savedSession.id);
          if (exists) {
            return [
              savedSession,
              ...prev.filter((s) => s.id !== savedSession.id),
            ];
          }
          return [savedSession, ...prev];
        });
      }

      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticId),
        ...(data.userMessage ? [data.userMessage] : []),
        data.assistantMessage!,
      ]);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Network error sending message');
    } finally {
      setSending(false);
    }
  }

  const activeSession = sessions.find((s) => s.id === activeSessionId);

  const sessionListContent = (
    <div className="flex h-full flex-col">
      <div className="p-3 border-b border-white/[0.08]">
        <button
          type="button"
          onClick={startNewChat}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#6C5CE7] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#7D6FF0]"
        >
          <Plus className="h-4 w-4" />
          <span>New Conversation</span>
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {sessions.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-slate-500">
            No conversations yet.
          </p>
        ) : (
          sessions.map((s) => {
            const isSelected = s.id === activeSessionId;
            return (
              <div
                key={s.id}
                className={`group flex items-center gap-1 rounded-xl border px-2 py-1 transition-colors ${
                  isSelected
                    ? 'border-[#6C5CE7]/30 bg-[#6C5CE7]/15 text-white'
                    : 'border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-slate-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => selectSession(s.id)}
                  className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 px-2 text-left text-sm"
                >
                  <MessageSquare className="h-4 w-4 shrink-0 text-slate-400" />
                  <span className="truncate">{s.title}</span>
                </button>
                <button
                  type="button"
                  onClick={() => deleteSession(s.id)}
                  aria-label={`Delete ${s.title}`}
                  className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-slate-500 hover:text-red-400 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-[calc(100vh-3.5rem)] md:h-screen w-full overflow-hidden">
      {/* Desktop Session Sidebar */}
      <aside className="hidden lg:flex lg:w-72 lg:shrink-0 lg:flex-col lg:border-r lg:border-white/[0.08] lg:bg-[#121521]/60">
        {sessionListContent}
      </aside>

      {/* Mobile Session Drawer */}
      {mobileSessionsOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            onClick={() => setMobileSessionsOpen(false)}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
          />
          <div className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-white/[0.08] bg-[#121521] shadow-2xl">
            <div className="flex h-14 items-center justify-between border-b border-white/[0.08] px-4">
              <span className="text-sm font-semibold text-white">Conversations</span>
              <button
                type="button"
                onClick={() => setMobileSessionsOpen(false)}
                aria-label="Close sessions drawer"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 min-h-0">{sessionListContent}</div>
          </div>
        </div>
      )}

      {/* Main Chat Pane */}
      <div className="flex min-w-0 flex-1 flex-col bg-[#0B0D14]">
        {/* Chat Sub-Header */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] px-4">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileSessionsOpen(true)}
              aria-label="Show conversations"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/[0.08] bg-[#121521] text-slate-300 hover:text-white lg:hidden"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
            <h1 className="truncate text-sm font-semibold text-white sm:text-base">
              {activeSession ? activeSession.title : 'Agent Chat'}
            </h1>
          </div>

          <button
            type="button"
            onClick={startNewChat}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#121521] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.05] lg:hidden"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New</span>
          </button>
        </div>

        {/* Thread Scroll Area */}
        <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          <div className="mx-auto max-w-3xl space-y-5">
            {!hasActiveKeys && messages.length === 0 && (
              <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-5 text-sm text-amber-100">
                <p className="font-medium">No active API keys in your Vault</p>
                <p className="mt-1 text-xs text-amber-200/80">
                  Add at least one provider key before sending a message so the failover orchestrator can route requests.
                </p>
                <Link
                  href="/vault"
                  className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#6C5CE7] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7D6FF0]"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>Go to API Key Vault</span>
                </Link>
              </div>
            )}

            {loadingThread ? (
              <div className="flex items-center justify-center py-12 text-sm text-slate-400">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#9D91F8]" />
                <span>Loading conversation...</span>
              </div>
            ) : messages.length === 0 ? (
              <div className="py-14 text-center">
                <h2 className="text-lg font-semibold text-white">
                  Ask your agent anything
                </h2>
                <p className="mx-auto mt-2 max-w-md text-sm text-slate-400">
                  Requests run server-side through your priority-ranked Vault keys with silent automatic failover if any key hits a quota or rate limit.
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'user';
                const providerName = msg.provider_used
                  ? PROVIDERS[msg.provider_used]?.shortName ?? msg.provider_used
                  : null;
                const isExpanded = expandedAttemptMsgId === msg.id;

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[92%] sm:max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                        isUser
                          ? 'bg-[#6C5CE7] text-white'
                          : 'border border-white/[0.08] bg-[#121521] text-slate-100'
                      }`}
                    >
                      {isUser ? (
                        <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                      ) : (
                        <div className="prose prose-invert prose-sm max-w-none break-words prose-pre:overflow-x-auto prose-pre:rounded-xl prose-pre:bg-[#0B0D14] prose-pre:p-3 prose-code:text-[#C5BEFF]">
                          <Markdown>{msg.content}</Markdown>
                        </div>
                      )}
                    </div>

                    {!isUser && (providerName || msg.model_used) && (
                      <div className="mt-1.5 px-1 text-xs text-slate-500">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{providerName}</span>
                          {msg.model_used && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-[11px] text-slate-400">
                                {msg.model_used}
                              </span>
                            </>
                          )}
                          {msg.failover_occurred && (
                            <>
                              <span aria-hidden="true">·</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedAttemptMsgId(isExpanded ? null : msg.id)
                                }
                                className="inline-flex items-center gap-1 text-amber-300/90 hover:text-amber-200 py-0.5"
                              >
                                <span>switched after a key error</span>
                                {isExpanded ? (
                                  <ChevronUp className="h-3 w-3" />
                                ) : (
                                  <ChevronDown className="h-3 w-3" />
                                )}
                              </button>
                            </>
                          )}
                        </div>

                        {isExpanded && msg.attempts && msg.attempts.length > 0 && (
                          <div className="mt-2 rounded-xl border border-white/[0.08] bg-[#121521] p-2.5 text-[11px] text-slate-400 space-y-1">
                            {msg.attempts.map((a, idx) => (
                              <div key={`${msg.id}-att-${idx}`} className="flex justify-between gap-2">
                                <span className="truncate">
                                  {a.key_label} ({PROVIDERS[a.provider]?.shortName ?? a.provider} · {a.model})
                                </span>
                                <span className={a.success ? 'text-emerald-400 shrink-0' : 'text-amber-300 shrink-0'}>
                                  {a.success
                                    ? `OK · ${a.latency_ms}ms`
                                    : `${a.error_type ?? 'failed'}`}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {sending && (
              <div className="flex items-start">
                <div className="inline-flex items-center gap-2.5 rounded-2xl border border-white/[0.08] bg-[#121521] px-4 py-3 text-sm text-slate-300">
                  <Loader2 className="h-4 w-4 animate-spin text-[#9D91F8]" />
                  <span>Thinking...</span>
                </div>
              </div>
            )}

            {errorBanner && (
              <div
                role="alert"
                className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-xs leading-relaxed text-red-200 whitespace-pre-wrap"
              >
                <div className="mb-1 flex items-center gap-2 font-semibold text-red-300">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>All candidate models failed</span>
                </div>
                {errorBanner}
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        </div>

        {/* Composer */}
        <form
          onSubmit={handleSend}
          className="shrink-0 border-t border-white/[0.08] bg-[#121521]/80 p-3 sm:p-4"
        >
          <div className="mx-auto flex max-w-3xl items-end gap-2.5">
            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend(e);
                }
              }}
              placeholder="Send an instruction or ask a question..."
              className="min-h-[44px] max-h-36 flex-1 resize-none rounded-xl border border-white/10 bg-[#0B0D14] px-3.5 py-2.5 text-base text-white placeholder:text-slate-500 focus:border-[#6C5CE7] focus:outline-none sm:text-sm"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Send message"
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl bg-[#6C5CE7] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#7D6FF0] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
