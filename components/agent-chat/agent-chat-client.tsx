'use client';

import * as React from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpDown,
  FlaskConical,
  KeyRound,
  Loader2,
  Menu,
  MessageSquare,
  Send,
  Square,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { GlassCard } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import type {
  ApiKeyDTO,
  ProviderType,
  TaskEventRecord,
  TaskRecord,
} from '@/lib/types/database';
import { cn } from '@/lib/utils';
import { getProviderMeta } from '@/components/keys-models/provider-meta';
import { ChatSidebar } from './chat-sidebar';
import { ConfirmDeleteChatModal } from './confirm-delete-chat-modal';
import { MarkdownRenderer } from './markdown-renderer';

interface EnabledModelOption {
  modelId: string;
  keyId: string;
  keyLabel: string;
  provider: ProviderType;
  modelName: string;
}

interface ActiveStreamMeta {
  keyLabel: string;
  provider: ProviderType;
  model: string;
}

type SimulateOption = 'none' | 'before' | 'mid';

export function AgentChatClient() {
  const { toast } = useToast();
  const prefersReducedMotion = useReducedMotion();

  const [tasks, setTasks] = React.useState<TaskRecord[]>([]);
  const [loadingTasks, setLoadingTasks] = React.useState(true);
  const [activeTaskId, setActiveTaskId] = React.useState<string | null>(null);

  const [events, setEvents] = React.useState<TaskEventRecord[]>([]);
  const [loadingMessages, setLoadingMessages] = React.useState(false);

  const [keys, setKeys] = React.useState<ApiKeyDTO[]>([]);
  const [loadingKeys, setLoadingKeys] = React.useState(true);

  const [creatingChat, setCreatingChat] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState<TaskRecord | null>(
    null
  );
  const [deletingChat, setDeletingChat] = React.useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = React.useState(false);

  const [input, setInput] = React.useState('');
  const [mode, setMode] = React.useState<'auto' | 'pinned'>('auto');
  const [pinnedModelId, setPinnedModelId] = React.useState<string>('');
  const [simulateMode, setSimulateMode] =
    React.useState<SimulateOption>('none');
  const [simulateMenuOpen, setSimulateMenuOpen] = React.useState(false);

  const [streaming, setStreaming] = React.useState(false);
  const [streamingContent, setStreamingContent] = React.useState('');
  const [activeMeta, setActiveMeta] = React.useState<ActiveStreamMeta | null>(
    null
  );

  const abortControllerRef = React.useRef<AbortController | null>(null);
  const messagesEndRef = React.useRef<HTMLDivElement | null>(null);
  const simulateMenuRef = React.useRef<HTMLDivElement | null>(null);

  const enabledModels = React.useMemo<EnabledModelOption[]>(() => {
    const list: EnabledModelOption[] = [];
    for (const k of keys) {
      if (k.status === 'failed') continue;
      for (const m of k.models) {
        if (m.enabled && m.status !== 'failed') {
          list.push({
            modelId: m.id,
            keyId: k.id,
            keyLabel: k.label,
            provider: k.provider,
            modelName: m.model_name,
          });
        }
      }
    }
    return list;
  }, [keys]);

  // Initial load of tasks and keys
  React.useEffect(() => {
    let cancelled = false;

    async function loadInitial() {
      const [tasksRes, keysRes] = await Promise.allSettled([
        fetch('/api/tasks', { cache: 'no-store' }),
        fetch('/api/keys', { cache: 'no-store' }),
      ]);

      if (cancelled) return;

      if (tasksRes.status === 'fulfilled' && tasksRes.value.ok) {
        const data = await tasksRes.value.json();
        const loadedTasks = Array.isArray(data.tasks)
          ? (data.tasks as TaskRecord[])
          : [];
        setTasks(loadedTasks);
        if (loadedTasks.length > 0) {
          setActiveTaskId(loadedTasks[0].id);
        }
      }
      setLoadingTasks(false);

      if (keysRes.status === 'fulfilled' && keysRes.value.ok) {
        const data = await keysRes.value.json();
        const loadedKeys = Array.isArray(data.keys)
          ? (data.keys as ApiKeyDTO[])
          : [];
        setKeys(loadedKeys);
      }
      setLoadingKeys(false);
    }

    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load messages whenever activeTaskId changes (skip if actively streaming that task)
  const streamingTaskRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!activeTaskId || streamingTaskRef.current === activeTaskId) {
      return;
    }
    let cancelled = false;

    async function fetchTaskMessages(taskId: string) {
      setLoadingMessages(true);
      try {
        const res = await fetch(`/api/tasks/${taskId}/messages`, {
          cache: 'no-store',
        });
        if (!res.ok) {
          throw new Error('Failed to load messages.');
        }
        const data = await res.json();
        if (!cancelled) {
          setEvents(
            Array.isArray(data.events) ? (data.events as TaskEventRecord[]) : []
          );
        }
      } catch {
        if (!cancelled) {
          setEvents([]);
        }
      } finally {
        if (!cancelled) {
          setLoadingMessages(false);
        }
      }
    }

    void fetchTaskMessages(activeTaskId);
    return () => {
      cancelled = true;
    };
  }, [activeTaskId]);

  // Auto-scroll when messages or streamed chunks update
  React.useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [events.length, streamingContent, streaming]);

  // Close simulate menu on outside click
  React.useEffect(() => {
    if (!simulateMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        simulateMenuRef.current &&
        !simulateMenuRef.current.contains(e.target as Node)
      ) {
        setSimulateMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [simulateMenuOpen]);

  const activeTask = React.useMemo(
    () => tasks.find((t) => t.id === activeTaskId) ?? null,
    [tasks, activeTaskId]
  );

  async function createNewChat(): Promise<TaskRecord | null> {
    if (creatingChat || streaming) return null;
    setCreatingChat(true);
    try {
      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok || !data.task) {
        throw new Error(data.error || 'Failed to create chat.');
      }
      const created = data.task as TaskRecord;
      setTasks((prev) => [created, ...prev]);
      setActiveTaskId(created.id);
      setEvents([]);
      setMobileDrawerOpen(false);
      return created;
    } catch (err) {
      toast({
        title: 'Could not create chat',
        description:
          err instanceof Error ? err.message : 'Unable to start a new chat.',
        variant: 'error',
      });
      return null;
    } finally {
      setCreatingChat(false);
    }
  }

  async function handleRenameTask(
    taskId: string,
    newTitle: string
  ): Promise<boolean> {
    try {
      const res = await fetch(`/api/tasks/${taskId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: newTitle }),
      });
      const data = await res.json();
      if (!res.ok || !data.task) {
        throw new Error(data.error || 'Rename failed.');
      }
      setTasks((prev) =>
        prev.map((t) => (t.id === taskId ? (data.task as TaskRecord) : t))
      );
      return true;
    } catch (err) {
      toast({
        title: 'Rename failed',
        description:
          err instanceof Error ? err.message : 'Unable to rename chat.',
        variant: 'error',
      });
      return false;
    }
  }

  async function handleConfirmDeleteChat() {
    if (!deleteTarget || deletingChat) return;
    setDeletingChat(true);
    try {
      const res = await fetch(`/api/tasks/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Delete failed.');
      }
      const removedId = deleteTarget.id;
      setTasks((prev) => {
        const remaining = prev.filter((t) => t.id !== removedId);
        if (activeTaskId === removedId) {
          setActiveTaskId(remaining[0]?.id ?? null);
          setEvents([]);
        }
        return remaining;
      });
      setDeleteTarget(null);
      toast({
        title: 'Chat deleted',
        variant: 'info',
      });
    } catch (err) {
      toast({
        title: 'Delete failed',
        description:
          err instanceof Error ? err.message : 'Unable to delete chat.',
        variant: 'error',
      });
    } finally {
      setDeletingChat(false);
    }
  }

  function handleStop() {
    abortControllerRef.current?.abort();
  }

  async function handleSend(event?: React.FormEvent) {
    event?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || streaming || enabledModels.length === 0) return;

    let targetTaskId = activeTaskId;
    if (!targetTaskId) {
      const created = await createNewChat();
      if (!created) return;
      targetTaskId = created.id;
    }

    const optimisticUserEvent: TaskEventRecord = {
      id: `local-user-${Date.now()}`,
      task_id: targetTaskId,
      user_id: '',
      type: 'user_message',
      message: trimmed,
      meta: {},
      created_at: new Date().toISOString(),
    };

    const isFirstMessageInChat =
      events.filter((e) => e.type === 'user_message').length === 0;

    setInput('');
    setEvents((prev) => [...prev, optimisticUserEvent]);
    setStreaming(true);
    setStreamingContent('');
    setActiveMeta(null);
    streamingTaskRef.current = targetTaskId;

    if (isFirstMessageInChat) {
      setTasks((prev) =>
        prev.map((t) =>
          t.id === targetTaskId
            ? {
                ...t,
                title: trimmed.slice(0, 40),
                goal: trimmed.slice(0, 200),
                status: 'running',
                updated_at: new Date().toISOString(),
              }
            : t
        )
      );
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let streamText = '';
    let latestMeta: ActiveStreamMeta | null = null;
    const chosenSimulate = simulateMode === 'none' ? undefined : simulateMode;
    setSimulateMode('none');

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          taskId: targetTaskId,
          content: trimmed,
          mode,
          pinnedModelId: mode === 'pinned' ? pinnedModelId : undefined,
          simulate: chosenSimulate,
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const errPayload = await response.json().catch(() => ({}));
        throw new Error(
          (errPayload as { error?: string }).error ||
            'Unable to start chat stream.'
        );
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() ?? '';

        for (const block of blocks) {
          const lines = block.split('\n');
          let eventType = 'message';
          let dataLine = '';

          for (const line of lines) {
            if (line.startsWith('event:')) {
              eventType = line.slice('event:'.length).trim();
            } else if (line.startsWith('data:')) {
              dataLine += line.slice('data:'.length).trim();
            }
          }

          if (!dataLine) continue;

          let parsed: Record<string, unknown>;
          try {
            parsed = JSON.parse(dataLine) as Record<string, unknown>;
          } catch {
            continue;
          }

          if (eventType === 'meta') {
            latestMeta = {
              keyLabel: String(parsed.keyLabel ?? ''),
              provider: parsed.provider as ProviderType,
              model: String(parsed.model ?? ''),
            };
            setActiveMeta(latestMeta);
          } else if (eventType === 'delta') {
            const deltaText =
              typeof parsed.text === 'string' ? parsed.text : '';
            if (deltaText) {
              streamText += deltaText;
              setStreamingContent(streamText);
            }
          } else if (eventType === 'failover') {
            const fromLabel = String(parsed.fromLabel ?? 'Key');
            const fromModel = String(parsed.fromModel ?? '');
            const toLabel = String(parsed.toLabel ?? 'Key');
            const toModel = String(parsed.toModel ?? '');
            const reason = String(parsed.reason ?? 'Unavailable');
            const summary = `Key ${fromLabel} (${fromModel}) hit ${String(parsed.category ?? 'error')} -> switched to ${toLabel} (${toModel})`;

            setEvents((prev) => [
              ...prev,
              {
                id: `local-failover-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                task_id: targetTaskId,
                user_id: '',
                type: 'failover',
                message: summary,
                meta: {
                  fromLabel,
                  fromModel,
                  toLabel,
                  toModel,
                  reason,
                  category: parsed.category as TaskEventRecord['meta'] extends infer M
                    ? M extends { category?: infer C }
                      ? C
                      : never
                    : never,
                },
                created_at: new Date().toISOString(),
              },
            ]);

            toast({
              title: 'Automatic model failover',
              description: `${fromLabel} -> switched to ${toModel}`,
              variant: 'info',
            });
          } else if (eventType === 'done') {
            if (streamText) {
              setEvents((prev) => [
                ...prev,
                {
                  id:
                    typeof parsed.messageId === 'string'
                      ? parsed.messageId
                      : `local-assistant-${Date.now()}`,
                  task_id: targetTaskId,
                  user_id: '',
                  type: 'assistant_message',
                  message: streamText,
                  meta: latestMeta
                    ? { ...latestMeta, partial: false }
                    : { partial: false },
                  created_at: new Date().toISOString(),
                },
              ]);
              setStreamingContent('');
            }
          } else if (eventType === 'error') {
            const errMsg = String(parsed.message ?? 'No available model');
            if (streamText) {
              setEvents((prev) => [
                ...prev,
                {
                  id: `local-partial-${Date.now()}`,
                  task_id: targetTaskId,
                  user_id: '',
                  type: 'assistant_message',
                  message: streamText,
                  meta: latestMeta
                    ? { ...latestMeta, partial: true }
                    : { partial: true },
                  created_at: new Date().toISOString(),
                },
              ]);
              setStreamingContent('');
            }
            setEvents((prev) => [
              ...prev,
              {
                id: `local-error-${Date.now()}`,
                task_id: targetTaskId,
                user_id: '',
                type: 'error',
                message: errMsg,
                meta: {},
                created_at: new Date().toISOString(),
              },
            ]);
            toast({
              title: 'Model unavailable',
              description: errMsg,
              variant: 'error',
            });
          }
        }
      }
    } catch (err) {
      if (controller.signal.aborted) {
        if (streamText) {
          setEvents((prev) => [
            ...prev,
            {
              id: `local-partial-${Date.now()}`,
              task_id: targetTaskId,
              user_id: '',
              type: 'assistant_message',
              message: streamText,
              meta: latestMeta
                ? { ...latestMeta, partial: true }
                : { partial: true },
              created_at: new Date().toISOString(),
            },
          ]);
        }
        toast({
          title: 'Generation stopped',
          description: 'Partial response saved.',
          variant: 'info',
        });
      } else {
        const msg =
          err instanceof Error ? err.message : 'Streaming request failed.';
        toast({
          title: 'Chat error',
          description: msg,
          variant: 'error',
        });
      }
    } finally {
      abortControllerRef.current = null;
      streamingTaskRef.current = null;
      setStreaming(false);
      setStreamingContent('');
      setActiveMeta(null);

      // Refresh tasks list so timestamps/status stay synced
      fetch('/api/tasks', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.tasks) {
            setTasks(d.tasks as TaskRecord[]);
          }
        })
        .catch(() => {});
    }
  }

  const selectedPinnedModel = enabledModels.find(
    (m) => m.modelId === pinnedModelId
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-1">
        <p className="text-xs font-medium text-indigo-300/90 tracking-wide">
          Resilient Orchestration
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-slate-100 text-balance">
          Agent Chat
        </h1>
      </div>

      <GlassCard className="overflow-hidden flex h-[calc(100vh-13.5rem)] min-h-[540px]">
        {/* Desktop left chat list */}
        <aside className="hidden lg:block w-68 shrink-0 border-r border-white/[0.07]">
          <ChatSidebar
            tasks={tasks}
            loading={loadingTasks}
            activeTaskId={activeTaskId}
            creating={creatingChat}
            onSelectTask={(id) => setActiveTaskId(id)}
            onNewChat={() => void createNewChat()}
            onRenameTask={handleRenameTask}
            onDeleteTask={(t) => setDeleteTarget(t)}
          />
        </aside>

        {/* Mobile slide-over chat drawer */}
        <AnimatePresence>
          {mobileDrawerOpen && (
            <div className="fixed inset-0 z-50 lg:hidden">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
                onClick={() => setMobileDrawerOpen(false)}
                className="fixed inset-0 bg-black/70 backdrop-blur-sm"
              />
              <motion.aside
                initial={prefersReducedMotion ? { x: 0 } : { x: -280 }}
                animate={{ x: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { x: -280 }}
                transition={{
                  duration: prefersReducedMotion ? 0 : 0.2,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="fixed inset-y-0 left-0 z-10 w-72 max-w-[82vw] border-r border-white/[0.1] bg-[#0a0f1a]"
              >
                <ChatSidebar
                  tasks={tasks}
                  loading={loadingTasks}
                  activeTaskId={activeTaskId}
                  creating={creatingChat}
                  onSelectTask={(id) => {
                    setActiveTaskId(id);
                    setMobileDrawerOpen(false);
                  }}
                  onNewChat={() => void createNewChat()}
                  onRenameTask={handleRenameTask}
                  onDeleteTask={(t) => setDeleteTarget(t)}
                  onCloseMobile={() => setMobileDrawerOpen(false)}
                />
              </motion.aside>
            </div>
          )}
        </AnimatePresence>

        {/* Main Chat Pane */}
        <div className="flex flex-1 flex-col min-w-0">
          {/* Chat Pane Header */}
          <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-4 sm:px-6 py-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                aria-label="Open chat list"
                className="lg:hidden flex h-9 w-9 -ml-1.5 items-center justify-center rounded-lg text-slate-300 hover:bg-white/[0.06] hover:text-white cursor-pointer"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold text-slate-100">
                  {activeTask ? activeTask.title : 'New conversation'}
                </h2>
              </div>
            </div>

            {activeTask?.status === 'running' || streaming ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-indigo-300 shrink-0">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Streaming</span>
              </span>
            ) : null}
          </div>

          {/* Messages Viewport */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
            {loadingKeys ? (
              <div className="space-y-4">
                <Skeleton className="h-16 w-3/4 rounded-2xl" />
                <Skeleton className="h-24 w-4/5 rounded-2xl ml-auto" />
                <Skeleton className="h-20 w-2/3 rounded-2xl" />
              </div>
            ) : enabledModels.length === 0 ? (
              <div className="flex h-full items-center justify-center">
                <div className="max-w-md text-center space-y-4 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-7">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-indigo-400/20 bg-indigo-500/10 text-indigo-300">
                    <KeyRound className="h-5 w-5" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="font-display text-base font-semibold text-slate-100">
                      No active models available
                    </h3>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Add and verify at least one provider API key with an
                      enabled model before starting an Agent Chat session.
                    </p>
                  </div>
                  <Link
                    href="/keys-models"
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-gradient-to-b from-indigo-500 to-indigo-600 px-4 text-sm font-medium text-white border border-indigo-400/30 shadow-[0_1px_12px_rgba(99,102,241,0.28)] hover:from-indigo-400 hover:to-indigo-500 transition-all"
                  >
                    <span>Go to Keys &amp; Models</span>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            ) : loadingMessages ? (
              <div className="space-y-4">
                <Skeleton className="h-14 w-2/3 ml-auto rounded-2xl" />
                <Skeleton className="h-28 w-4/5 rounded-2xl" />
                <Skeleton className="h-12 w-1/2 ml-auto rounded-2xl" />
              </div>
            ) : (activeTaskId ? events : []).length === 0 && !streaming ? (
              <div className="flex h-full items-center justify-center">
                <div className="max-w-md text-center space-y-3">
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.03] text-indigo-300">
                    <MessageSquare className="h-5 w-5" />
                  </div>
                  <h3 className="font-display text-base font-semibold text-slate-100">
                    Ask AgentForge anything
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Requests route automatically across your {enabledModels.length}{' '}
                    active model{enabledModels.length === 1 ? '' : 's'} with
                    mid-stream failover and seamless continuation.
                  </p>
                </div>
              </div>
            ) : (
              <>
                {events.map((ev) => {
                  if (ev.type === 'user_message') {
                    return (
                      <div key={ev.id} className="flex justify-end">
                        <div className="max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-br-sm border border-indigo-400/25 bg-indigo-500/[0.15] px-4 py-3 text-sm text-slate-100 leading-relaxed whitespace-pre-wrap">
                          {ev.message}
                        </div>
                      </div>
                    );
                  }

                  if (ev.type === 'failover') {
                    const meta = ev.meta;
                    const label =
                      meta?.fromLabel && meta?.toModel
                        ? `Key ${meta.fromLabel} (${meta.fromModel}) ${meta.category ?? 'failed'} -> switched to ${meta.toLabel} (${meta.toModel})`
                        : ev.message;

                    return (
                      <div key={ev.id} className="flex justify-center py-0.5">
                        <div
                          title={meta?.reason}
                          className="inline-flex max-w-full items-center gap-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.07] px-3 py-1.5 text-xs text-amber-200"
                        >
                          <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                          <span className="truncate">{label}</span>
                        </div>
                      </div>
                    );
                  }

                  if (ev.type === 'error') {
                    return (
                      <div key={ev.id} className="flex justify-start">
                        <div className="max-w-lg rounded-xl border border-red-500/30 bg-red-500/[0.08] p-3.5 space-y-2">
                          <div className="flex items-center gap-2 text-xs font-medium text-red-200">
                            <AlertCircle className="h-4 w-4 text-red-400 shrink-0" />
                            <span>{ev.message}</span>
                          </div>
                          {ev.meta?.reason && (
                            <p className="text-xs text-red-300/80">
                              {ev.meta.reason}
                            </p>
                          )}
                          <Link
                            href="/keys-models"
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-300 hover:text-indigo-200 transition-colors"
                          >
                            <span>Check Keys &amp; Models</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                      </div>
                    );
                  }

                  // assistant_message
                  return (
                    <div key={ev.id} className="flex justify-start">
                      <div className="max-w-[92%] sm:max-w-[85%] rounded-2xl rounded-bl-sm border border-white/[0.08] bg-[#0b101b]/90 px-4 sm:px-5 py-3.5 space-y-2.5">
                        <MarkdownRenderer content={ev.message} />

                        {(ev.meta?.keyLabel || ev.meta?.partial) && (
                          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/[0.06] text-[11px] text-slate-400">
                            {ev.meta?.keyLabel && (
                              <span>{ev.meta.keyLabel}</span>
                            )}
                            {ev.meta?.model && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">
                                  {ev.meta.model}
                                </span>
                              </>
                            )}
                            {ev.meta?.partial && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-amber-300">Partial</span>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Active streaming assistant bubble */}
                {streaming && (
                  <div className="flex justify-start">
                    <div className="max-w-[92%] sm:max-w-[85%] rounded-2xl rounded-bl-sm border border-indigo-400/25 bg-[#0b101b]/95 px-4 sm:px-5 py-3.5 space-y-2.5">
                      {streamingContent ? (
                        <MarkdownRenderer content={streamingContent} />
                      ) : (
                        <div className="flex items-center gap-2 text-xs text-slate-400 py-1">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
                          <span>
                            Connecting to{' '}
                            {activeMeta
                              ? `${activeMeta.keyLabel} · ${activeMeta.model}`
                              : 'model'}
                            ...
                          </span>
                        </div>
                      )}

                      {activeMeta && (
                        <div className="flex items-center gap-2 pt-1 border-t border-white/[0.06] text-[11px] text-indigo-300/90">
                          <span className="h-1.5 w-1.5 rounded-full bg-indigo-400 animate-pulse" />
                          <span>{activeMeta.keyLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{activeMeta.model}</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </>
            )}
          </div>

          {/* Live Status Bar & Composer */}
          <div className="border-t border-white/[0.07] bg-[#0a0e18]/90 px-4 sm:px-6 py-3 space-y-2.5">
            {/* Status Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              <div className="flex items-center gap-2 min-w-0">
                {streaming && activeMeta ? (
                  <>
                    <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                    <span className="truncate text-slate-200">
                      Answering with{' '}
                      <span className="font-medium text-white">
                        {activeMeta.keyLabel}
                      </span>{' '}
                      <span aria-hidden="true">·</span>{' '}
                      <span className="font-mono text-indigo-300">
                        {activeMeta.model}
                      </span>
                    </span>
                  </>
                ) : mode === 'pinned' && selectedPinnedModel ? (
                  <span className="truncate">
                    Pinned:{' '}
                    <span className="text-slate-200 font-medium">
                      {selectedPinnedModel.keyLabel}
                    </span>{' '}
                    <span aria-hidden="true">·</span>{' '}
                    <span className="font-mono text-slate-300">
                      {selectedPinnedModel.modelName}
                    </span>
                  </span>
                ) : (
                  <span className="truncate">
                    Auto failover across{' '}
                    <span className="font-mono tabular-nums text-slate-200">
                      {enabledModels.length}
                    </span>{' '}
                    active model{enabledModels.length === 1 ? '' : 's'}
                  </span>
                )}
              </div>

              {simulateMode !== 'none' && (
                <span className="text-[11px] font-medium text-amber-300 shrink-0">
                  Next send: simulate{' '}
                  {simulateMode === 'before' ? 'before-stream' : 'mid-stream'}{' '}
                  failure
                </span>
              )}
            </div>

            {/* Composer Form */}
            <form onSubmit={(e) => void handleSend(e)} className="space-y-2.5">
              <div className="flex items-end gap-2">
                <textarea
                  rows={2}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder={
                    enabledModels.length === 0
                      ? 'Add an active model in Keys & Models first...'
                      : 'Ask a question... (Enter to send, Shift+Enter for new line)'
                  }
                  disabled={streaming || enabledModels.length === 0}
                  className="flex-1 resize-none rounded-xl border border-white/[0.09] bg-[#070a11]/90 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-400/60 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-50"
                />

                {streaming ? (
                  <Button
                    type="button"
                    variant="danger"
                    onClick={handleStop}
                    className="h-11 px-4"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    <span>Stop</span>
                  </Button>
                ) : (
                  <Button
                    type="submit"
                    disabled={!input.trim() || enabledModels.length === 0}
                    className="h-11 px-4"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Send</span>
                  </Button>
                )}
              </div>

              {/* Model Selector + Developer Failure Simulation */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 max-w-full">
                  <label htmlFor="chat-model-selector" className="sr-only">
                    Routing mode
                  </label>
                  <select
                    id="chat-model-selector"
                    value={mode === 'auto' ? 'auto' : pinnedModelId}
                    disabled={streaming || enabledModels.length === 0}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'auto') {
                        setMode('auto');
                        setPinnedModelId('');
                      } else {
                        setMode('pinned');
                        setPinnedModelId(val);
                      }
                    }}
                    className="h-8 max-w-[260px] sm:max-w-xs truncate rounded-lg border border-white/[0.09] bg-[#080b12] px-2.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-400/60 cursor-pointer disabled:opacity-50"
                  >
                    <option value="auto">Auto failover (LRU)</option>
                    {enabledModels.map((opt) => (
                      <option key={opt.modelId} value={opt.modelId}>
                        Pin: {opt.keyLabel} · {opt.modelName} (
                        {getProviderMeta(opt.provider).name})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Developer: simulate failure menu */}
                <div className="relative" ref={simulateMenuRef}>
                  <button
                    type="button"
                    onClick={() => setSimulateMenuOpen((prev) => !prev)}
                    disabled={streaming}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs transition-colors cursor-pointer disabled:opacity-50',
                      simulateMode !== 'none'
                        ? 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                        : 'border-white/[0.08] bg-white/[0.03] text-slate-400 hover:bg-white/[0.06] hover:text-slate-200'
                    )}
                  >
                    <FlaskConical className="h-3.5 w-3.5" />
                    <span>Developer: simulate failure</span>
                  </button>

                  {simulateMenuOpen && (
                    <div
                      role="menu"
                      className="absolute bottom-10 right-0 z-30 w-52 rounded-xl border border-white/[0.1] bg-[#0e1422]/95 p-1.5 backdrop-blur-xl shadow-2xl space-y-0.5"
                    >
                      {[
                        { id: 'none' as const, label: 'Normal (no simulation)' },
                        {
                          id: 'before' as const,
                          label: 'Before stream (quota)',
                        },
                        {
                          id: 'mid' as const,
                          label: 'Mid-stream (timeout @60c)',
                        },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setSimulateMode(opt.id);
                            setSimulateMenuOpen(false);
                          }}
                          className={cn(
                            'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer',
                            simulateMode === opt.id
                              ? 'bg-indigo-500/20 text-indigo-200'
                              : 'text-slate-300 hover:bg-white/[0.06]'
                          )}
                        >
                          <span>{opt.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      </GlassCard>

      <ConfirmDeleteChatModal
        targetTask={deleteTarget}
        deleting={deletingChat}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDeleteChat()}
      />
    </div>
  );
}
