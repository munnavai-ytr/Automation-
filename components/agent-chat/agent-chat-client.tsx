'use client';

import * as React from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bot,
  Boxes,
  Check,
  ChevronDown,
  Copy,
  Cpu,
  FlaskConical,
  KeyRound,
  Layers,
  Loader2,
  MoreHorizontal,
  PanelLeft,
  RefreshCw,
  Square,
} from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import type {
  ApiKeyDTO,
  FailureCategory,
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

const SUGGESTION_CHIPS = [
  'Summarize the trade-offs between REST, GraphQL, and gRPC',
  'Write a TypeScript retry helper with exponential backoff',
  'Draft a concise postmortem template for an API outage',
  'Explain how LRU failover prevents rate-limit cascading',
] as const;

const FAILOVER_REASON_MAP: Record<FailureCategory, string> = {
  quota_exceeded: 'quota reached',
  rate_limited: 'rate limited',
  invalid_key: 'invalid key',
  model_not_found: 'model unavailable',
  timeout: 'timeout',
  network: 'network error',
  unknown: 'failover',
};

function formatFailoverLabel(ev: TaskEventRecord): string {
  const meta = ev.meta;
  if (meta?.toModel) {
    const reasonText = meta.category
      ? FAILOVER_REASON_MAP[meta.category] ?? 'failover'
      : 'failover';
    return `Switched to ${meta.toModel} (${reasonText})`;
  }
  return ev.message;
}

const MAX_TEXTAREA_HEIGHT = 144; // ~6 lines at 24px line-height

const NON_REPO_SLASH_PAIRS = new Set([
  'and/or',
  'yes/no',
  'on/off',
  'true/false',
  'either/or',
  'his/her',
  'he/she',
  'ui/ux',
  'ci/cd',
  'i/o',
  'n/a',
  'w/o',
  'read/write',
  'http/https',
  'rest/graphql',
]);

const BENGALI_REPO_KEYWORDS = [
  'রেপো',
  'রিপো',
  'কমিট',
  'পুশ',
  'ফাইল বানাও',
  'ফাইল তৈরি',
] as const;

function isRepoTaskPrompt(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;

  if (/github\.com\/[A-Za-z0-9._-]+/i.test(trimmed)) {
    return true;
  }

  if (/\b(?:repo|repository|repositories|commit|commits|push)\b/i.test(trimmed)) {
    return true;
  }

  for (const kw of BENGALI_REPO_KEYWORDS) {
    if (trimmed.includes(kw)) {
      return true;
    }
  }

  const ownerRepoRegex =
    /(?:^|[\s([`'"@])([A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{2,100})(?=$|[\s.,!?;:)\]`'"])/g;
  let match: RegExpExecArray | null;
  while ((match = ownerRepoRegex.exec(trimmed)) !== null) {
    const candidate = match[1];
    if (candidate && !NON_REPO_SLASH_PAIRS.has(candidate.toLowerCase())) {
      return true;
    }
  }

  return false;
}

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
  const [moreMenuOpen, setMoreMenuOpen] = React.useState(false);

  const [streaming, setStreaming] = React.useState(false);
  const [streamingContent, setStreamingContent] = React.useState('');
  const [activeMeta, setActiveMeta] = React.useState<ActiveStreamMeta | null>(
    null
  );

  const [copiedMessageId, setCopiedMessageId] = React.useState<string | null>(
    null
  );
  const [showJumpToLatest, setShowJumpToLatest] = React.useState(false);

  const abortControllerRef = React.useRef<AbortController | null>(null);
  const scrollContainerRef = React.useRef<HTMLDivElement | null>(null);
  const messagesEndRef = React.useRef<HTMLDivElement | null>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const moreMenuRef = React.useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = React.useRef(true);
  const shouldInstantScrollRef = React.useRef(true);
  const streamingTaskRef = React.useRef<string | null>(null);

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
  React.useEffect(() => {
    if (!activeTaskId || streamingTaskRef.current === activeTaskId) {
      return;
    }
    let cancelled = false;
    isNearBottomRef.current = true;
    shouldInstantScrollRef.current = true;
    setShowJumpToLatest(false);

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

  // Prevent document/body scroll and rubber-band overscroll while Agent Chat is mounted
  React.useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevHtmlOverscroll = html.style.overscrollBehaviorY;
    const prevBodyOverflow = body.style.overflow;
    const prevBodyOverscroll = body.style.overscrollBehaviorY;

    html.style.overflow = 'hidden';
    html.style.overscrollBehaviorY = 'none';
    body.style.overflow = 'hidden';
    body.style.overscrollBehaviorY = 'none';

    return () => {
      html.style.overflow = prevHtmlOverflow;
      html.style.overscrollBehaviorY = prevHtmlOverscroll;
      body.style.overflow = prevBodyOverflow;
      body.style.overscrollBehaviorY = prevBodyOverscroll;
    };
  }, []);

  // Auto-grow textarea up to 6 lines
  React.useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT);
    el.style.height = `${Math.max(24, nextHeight)}px`;
  }, [input]);

  // Instant scroll to latest after loading; follow stream/new messages unless user scrolled up
  React.useEffect(() => {
    if (loadingMessages || loadingKeys) return;
    const el = scrollContainerRef.current;
    if (!el) return;

    if (shouldInstantScrollRef.current) {
      el.scrollTop = el.scrollHeight;
      shouldInstantScrollRef.current = false;
      isNearBottomRef.current = true;
      setShowJumpToLatest(false);
      return;
    }

    if (!isNearBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [events.length, streamingContent, streaming, loadingMessages, loadingKeys]);

  // Close "..." menu on outside click
  React.useEffect(() => {
    if (!moreMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        moreMenuRef.current &&
        !moreMenuRef.current.contains(e.target as Node)
      ) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [moreMenuOpen]);

  function handleMessagesScroll() {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 80;
    isNearBottomRef.current = nearBottom;
    setShowJumpToLatest(distanceFromBottom > 300 && events.length > 0);
  }

  function jumpToLatest() {
    isNearBottomRef.current = true;
    setShowJumpToLatest(false);
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }

  async function handleCopyMessage(messageId: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMessageId(messageId);
      setTimeout(() => {
        setCopiedMessageId((curr) => (curr === messageId ? null : curr));
      }, 1800);
    } catch {
      toast({
        title: 'Copy failed',
        description: 'Clipboard permission unavailable.',
        variant: 'error',
      });
    }
  }

  const activeTask = React.useMemo(
    () => tasks.find((t) => t.id === activeTaskId) ?? null,
    [tasks, activeTaskId]
  );

  const selectedPinnedModel = enabledModels.find(
    (m) => m.modelId === pinnedModelId
  );

  let lastAssistantMeta: ActiveStreamMeta | null = null;
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const ev = events[i];
    if (
      ev.type === 'assistant_message' &&
      ev.meta?.keyLabel &&
      ev.meta?.model
    ) {
      lastAssistantMeta = {
        keyLabel: ev.meta.keyLabel,
        provider: ev.meta.provider ?? 'custom',
        model: ev.meta.model,
      };
      break;
    }
  }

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

  function handleSelectSuggestion(prompt: string) {
    setInput(prompt);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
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
      !loadingMessages &&
      events.filter((e) => e.type === 'user_message').length === 0;

    isNearBottomRef.current = true;
    setShowJumpToLatest(false);
    setInput('');
    setEvents((prev) => [...prev, optimisticUserEvent]);
    setStreaming(true);
    setStreamingContent('');
    setActiveMeta(null);
    streamingTaskRef.current = targetTaskId;

    if (isFirstMessageInChat) {
      const cleanFirstMessage = trimmed.replace(/\s+/g, ' ').trim();
      setTasks((prev) =>
        prev.map((t) =>
          t.id === targetTaskId
            ? {
                ...t,
                title: cleanFirstMessage.slice(0, 40),
                goal: cleanFirstMessage.slice(0, 200),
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

  // Header status pill display
  let headerPillText = 'No models';
  if (streaming) {
    headerPillText = activeMeta
      ? `${activeMeta.keyLabel} · ${activeMeta.model}`
      : 'Routing...';
  } else if (mode === 'pinned' && selectedPinnedModel) {
    headerPillText = `${selectedPinnedModel.keyLabel} · ${selectedPinnedModel.modelName}`;
  } else if (lastAssistantMeta) {
    headerPillText = `${lastAssistantMeta.keyLabel} · ${lastAssistantMeta.model}`;
  } else if (enabledModels.length > 0) {
    headerPillText = `Auto · ${enabledModels.length} model${enabledModels.length === 1 ? '' : 's'}`;
  }

  const visibleEvents = activeTaskId ? events : [];

  return (
    <div className="h-full min-h-0 w-full flex overflow-hidden bg-[#07090e]/75">
      {/* Desktop left chat list */}
      <aside className="hidden lg:block w-68 shrink-0 border-r border-white/[0.07] h-full overflow-hidden">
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
              initial={prefersReducedMotion ? { x: 0 } : { x: -288 }}
              animate={{ x: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { x: -288 }}
              transition={{
                duration: prefersReducedMotion ? 0 : 0.2,
                ease: [0.16, 1, 0.3, 1],
              }}
              className="fixed inset-y-0 left-0 z-10 w-76 max-w-[85vw] max-h-dvh overflow-y-auto overscroll-contain border-r border-white/[0.1] bg-[#0a0f1a]"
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
      <div className="relative flex flex-1 flex-col min-w-0 h-full min-h-0 overflow-hidden">
        {/* Compact Chat Top Bar */}
        <div className="shrink-0 flex h-12 sm:h-13 items-center justify-between gap-2.5 border-b border-white/[0.07] bg-[#0a0e18]/85 px-3 sm:px-5 backdrop-blur-xl">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open chat list"
              className="lg:hidden flex h-10 w-10 -ml-1.5 shrink-0 items-center justify-center rounded-xl text-slate-300 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70"
            >
              <PanelLeft className="h-4.5 w-4.5" />
            </button>
            <h2 className="truncate text-sm font-medium text-slate-100">
              {activeTask ? activeTask.title : 'New conversation'}
            </h2>
          </div>

          <div
            title={headerPillText}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] max-w-[175px] sm:max-w-[280px] shrink-0 transition-colors',
              streaming
                ? 'border-indigo-400/35 bg-indigo-500/[0.12] text-indigo-100'
                : 'border-white/[0.09] bg-white/[0.04] text-slate-300'
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                'h-1.5 w-1.5 rounded-full shrink-0',
                streaming
                  ? 'bg-indigo-400 animate-pulse'
                  : enabledModels.length > 0
                    ? 'bg-emerald-400/80'
                    : 'bg-slate-500'
              )}
            />
            <span className="truncate font-mono">{headerPillText}</span>
          </div>
        </div>

        {/* Scrollable Messages Viewport */}
        <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
          <div
            ref={scrollContainerRef}
            onScroll={handleMessagesScroll}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain"
          >
            <div className="mx-auto w-full max-w-[768px] min-h-full px-4 sm:px-6 py-4 sm:py-5 flex flex-col">
              {loadingKeys ? (
                <div className="space-y-5">
                  <Skeleton className="h-14 w-3/5 ml-auto rounded-2xl" />
                  <Skeleton className="h-24 w-4/5 rounded-2xl" />
                  <Skeleton className="h-16 w-2/3 rounded-2xl" />
                </div>
              ) : enabledModels.length === 0 ? (
                <div className="flex-1 flex items-center justify-center py-8">
                  <div className="max-w-md w-full text-center space-y-4 rounded-2xl border border-white/[0.08] bg-[#0c111d]/80 p-7 backdrop-blur-xl">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-indigo-400/20 bg-indigo-500/10 text-indigo-300">
                      <KeyRound className="h-5 w-5" />
                    </div>
                    <div className="space-y-1.5">
                      <h3 className="font-display text-base font-semibold text-slate-100">
                        No active models available
                      </h3>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Add and verify at least one provider API key with an
                        enabled model before starting a chat.
                      </p>
                    </div>
                    <Link
                      href="/keys-models"
                      className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-indigo-500 to-indigo-600 px-5 text-sm font-medium text-white border border-indigo-400/30 shadow-[0_1px_12px_rgba(99,102,241,0.28)] hover:from-indigo-400 hover:to-indigo-500 transition-all"
                    >
                      <span>Go to Keys &amp; Models</span>
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </div>
                </div>
              ) : loadingMessages ? (
                <div className="space-y-5" aria-label="Loading messages">
                  <Skeleton className="h-11 w-3/5 ml-auto rounded-2xl" />
                  <Skeleton className="h-24 w-4/5 rounded-2xl" />
                  <Skeleton className="h-10 w-1/2 ml-auto rounded-2xl" />
                  <Skeleton className="h-20 w-3/4 rounded-2xl" />
                </div>
              ) : visibleEvents.length === 0 && !streaming ? (
                /* Empty state: centered greeting + 4 tappable suggestion chips */
                <div className="flex-1 flex items-center justify-center py-6">
                  <div className="w-full max-w-[600px] space-y-6 text-center">
                    <div className="space-y-2.5">
                      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl border border-indigo-400/25 bg-gradient-to-b from-indigo-500/20 to-indigo-600/10 text-indigo-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
                        <Boxes className="h-5 w-5" />
                      </div>
                      <h3 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-slate-100 text-balance">
                        How can I help today?
                      </h3>
                      <p className="text-xs sm:text-sm text-slate-400">
                        Automatic routing across {enabledModels.length} active
                        model{enabledModels.length === 1 ? '' : 's'} with
                        seamless failover.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
                      {SUGGESTION_CHIPS.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => handleSelectSuggestion(prompt)}
                          className="min-h-[48px] rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-[13.5px] leading-snug text-slate-200 hover:border-indigo-400/35 hover:bg-indigo-500/[0.08] hover:text-white active:scale-[0.99] transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-6">
                  {visibleEvents.map((ev, idx) => {
                    if (ev.type === 'user_message') {
                      return (
                        <motion.div
                          key={ev.id}
                          initial={
                            prefersReducedMotion
                              ? { opacity: 1 }
                              : { opacity: 0, y: 8 }
                          }
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: prefersReducedMotion ? 0 : 0.18,
                            ease: [0.16, 1, 0.3, 1],
                          }}
                          className="flex justify-end"
                        >
                          <div className="max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-br-md border border-indigo-400/25 bg-gradient-to-br from-indigo-500/30 via-indigo-500/20 to-indigo-600/22 px-4 py-3 text-[15px] leading-[1.6] text-slate-50 shadow-[0_6px_24px_-8px_rgba(99,102,241,0.28)] whitespace-pre-wrap break-words">
                            {ev.message}
                          </div>
                        </motion.div>
                      );
                    }

                    if (ev.type === 'failover') {
                      const meta = ev.meta;
                      const label = formatFailoverLabel(ev);
                      return (
                        <motion.div
                          key={ev.id}
                          initial={
                            prefersReducedMotion
                              ? { opacity: 1 }
                              : { opacity: 0, y: 6 }
                          }
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: prefersReducedMotion ? 0 : 0.16,
                            ease: [0.16, 1, 0.3, 1],
                          }}
                          className="flex justify-center"
                        >
                          <div
                            title={meta?.reason}
                            className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-500/[0.08] px-3 py-1 text-[11.5px] text-amber-200/95"
                          >
                            <RefreshCw className="h-3 w-3 shrink-0 text-amber-300" />
                            <span className="truncate">{label}</span>
                          </div>
                        </motion.div>
                      );
                    }

                    if (ev.type === 'error') {
                      return (
                        <motion.div
                          key={ev.id}
                          initial={
                            prefersReducedMotion
                              ? { opacity: 1 }
                              : { opacity: 0, y: 8 }
                          }
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: prefersReducedMotion ? 0 : 0.18,
                            ease: [0.16, 1, 0.3, 1],
                          }}
                          className="flex justify-start max-w-[720px]"
                        >
                          <div className="w-full rounded-xl border border-red-500/30 bg-red-500/[0.08] p-3.5 space-y-2">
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
                        </motion.div>
                      );
                    }

                    // assistant_message: unboxed, small round avatar, readable 15-16px, max 720px, muted provider/model + Copy button
                    const providerName = ev.meta?.provider
                      ? getProviderMeta(ev.meta.provider).name
                      : ev.meta?.keyLabel;
                    const isCopied = copiedMessageId === ev.id;

                    let triggeringUserMessage = '';
                    for (let j = idx - 1; j >= 0; j -= 1) {
                      if (visibleEvents[j].type === 'user_message') {
                        triggeringUserMessage = visibleEvents[j].message;
                        break;
                      }
                    }
                    const showWorkspaceShortcut =
                      triggeringUserMessage.trim().length > 0 &&
                      isRepoTaskPrompt(triggeringUserMessage);

                    return (
                      <motion.div
                        key={ev.id}
                        initial={
                          prefersReducedMotion
                            ? { opacity: 1 }
                            : { opacity: 0, y: 8 }
                        }
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                          duration: prefersReducedMotion ? 0 : 0.18,
                          ease: [0.16, 1, 0.3, 1],
                        }}
                        className="flex items-start gap-3 w-full max-w-[720px]"
                      >
                        <div
                          aria-hidden="true"
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-indigo-400/25 bg-gradient-to-b from-indigo-500/20 to-indigo-600/10 text-indigo-300 mt-0.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]"
                        >
                          <Bot className="h-3.5 w-3.5" />
                        </div>

                        <div className="min-w-0 flex-1 space-y-2">
                          <MarkdownRenderer content={ev.message} />

                          <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-slate-500">
                            {providerName && <span>{providerName}</span>}
                            {providerName && ev.meta?.model && (
                              <span aria-hidden="true">·</span>
                            )}
                            {ev.meta?.model && (
                              <span className="font-mono text-slate-400">
                                {ev.meta.model}
                              </span>
                            )}
                            {ev.meta?.partial && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-amber-300/90">
                                  Partial
                                </span>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopyMessage(ev.id, ev.message)
                              }
                              aria-label="Copy response"
                              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] text-slate-400 hover:bg-white/[0.06] hover:text-slate-200 transition-colors cursor-pointer"
                            >
                              {isCopied ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-400" />
                                  <span className="text-emerald-300">
                                    Copied
                                  </span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </div>

                          {showWorkspaceShortcut && (
                            <div className="flex items-center justify-between gap-3 rounded-xl border border-indigo-400/25 bg-indigo-500/[0.07] px-3.5 py-2.5">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-indigo-400/30 bg-indigo-500/15 text-indigo-300">
                                  <Layers className="h-3.5 w-3.5" />
                                </div>
                                <span className="text-xs font-medium text-slate-200 truncate">
                                  Run this in Workspace
                                </span>
                              </div>
                              <Link
                                href={`/workspace?goal=${encodeURIComponent(triggeringUserMessage.slice(0, 2000))}`}
                                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-gradient-to-b from-indigo-500 to-indigo-600 px-3 text-xs font-medium text-white border border-indigo-400/30 shadow-[0_1px_10px_rgba(99,102,241,0.28)] hover:from-indigo-400 hover:to-indigo-500 transition-all"
                              >
                                <span>New run</span>
                                <ArrowRight className="h-3.5 w-3.5" />
                              </Link>
                            </div>
                          )}
                        </div>
                      </motion.div>
                    );
                  })}

                  {/* Active streaming assistant reply (unboxed, with streaming caret) */}
                  {streaming && (
                    <motion.div
                      initial={
                        prefersReducedMotion
                          ? { opacity: 1 }
                          : { opacity: 0, y: 8 }
                      }
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: prefersReducedMotion ? 0 : 0.16,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                      className="flex items-start gap-3 w-full max-w-[720px]"
                    >
                      <div
                        aria-hidden="true"
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-indigo-400/35 bg-gradient-to-b from-indigo-500/25 to-indigo-600/15 text-indigo-300 mt-0.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
                      >
                        <Bot className="h-3.5 w-3.5" />
                      </div>

                      <div className="min-w-0 flex-1 space-y-2">
                        {streamingContent ? (
                          <div className="space-y-1">
                            <MarkdownRenderer
                              content={streamingContent}
                              className="[&>p:last-child]:after:inline-block [&>p:last-child]:after:h-[1.05em] [&>p:last-child]:after:w-1.5 [&>p:last-child]:after:ml-1 [&>p:last-child]:after:align-[-0.18em] [&>p:last-child]:after:rounded-[1px] [&>p:last-child]:after:bg-indigo-400 [&>p:last-child]:after:animate-pulse [&>p:last-child]:after:content-['']"
                            />
                            {!/\n$/.test(streamingContent) &&
                              streamingContent.trim().startsWith('```') && (
                                <span
                                  aria-hidden="true"
                                  className="inline-block h-4 w-1.5 rounded-[1px] bg-indigo-400 animate-pulse"
                                />
                              )}
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 py-1 text-sm text-slate-400">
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
                          <div className="flex items-center gap-2 text-[11.5px] text-slate-500">
                            <span>
                              {getProviderMeta(activeMeta.provider).name}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-indigo-300/90">
                              {activeMeta.model}
                            </span>
                          </div>
                        )}
                      </div>
                    </motion.div>
                  )}

                  <div ref={messagesEndRef} className="h-1" />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Fixed Rounded Floating Composer with Safe-Area Padding */}
        <div
          style={{ paddingBottom: 'max(0.625rem, env(safe-area-inset-bottom))' }}
          className="shrink-0 px-3 sm:px-6 pt-1.5 bg-gradient-to-t from-[#07090e] via-[#07090e]/95 to-transparent"
        >
          <div className="mx-auto w-full max-w-[720px]">
            <AnimatePresence>
              {showJumpToLatest && (
                <motion.div
                  initial={
                    prefersReducedMotion
                      ? { opacity: 1 }
                      : { opacity: 0, y: 6 }
                  }
                  animate={{ opacity: 1, y: 0 }}
                  exit={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, y: 6 }
                  }
                  transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
                  className="flex justify-end pb-2"
                >
                  <button
                    type="button"
                    onClick={jumpToLatest}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/[0.14] bg-[#101726]/95 px-3 text-xs font-medium text-slate-100 backdrop-blur-xl shadow-[0_6px_20px_rgba(0,0,0,0.6)] hover:bg-[#172035] transition-colors cursor-pointer"
                  >
                    <ArrowDown className="h-3.5 w-3.5 text-indigo-300" />
                    <span>Jump to latest</span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            <form
              onSubmit={(e) => void handleSend(e)}
              className="w-full"
            >
            <div className="rounded-[22px] border border-white/[0.1] bg-[#0e1422]/94 backdrop-blur-2xl shadow-[0_14px_40px_-14px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.06)] transition-colors focus-within:border-indigo-400/45 focus-within:ring-2 focus-within:ring-indigo-500/15">
              <div className="px-3.5 pt-2.5 pb-1">
                <textarea
                  ref={textareaRef}
                  rows={1}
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
                      : 'Message AgentForge...'
                  }
                  disabled={streaming || enabledModels.length === 0}
                  style={{ maxHeight: `${MAX_TEXTAREA_HEIGHT}px` }}
                  className="block w-full min-h-[24px] resize-none bg-transparent text-[16px] sm:text-[15px] leading-6 text-slate-100 placeholder:text-slate-500 focus:outline-none disabled:opacity-50 overflow-y-auto"
                />
              </div>

              <div className="flex items-center justify-between gap-2 px-2.5 pb-2 pt-0.5">
                {/* Left: Model selector compact chip + "..." developer simulate menu */}
                <div className="flex items-center gap-1.5 min-w-0">
                  <div
                    className={cn(
                      'relative inline-flex h-8 items-center gap-1.5 rounded-full border border-white/[0.09] bg-white/[0.04] px-2.5 text-xs text-slate-200 transition-colors hover:bg-white/[0.08] max-w-[180px] sm:max-w-[250px]',
                      (streaming || enabledModels.length === 0) && 'opacity-50'
                    )}
                  >
                    <Cpu className="h-3.5 w-3.5 shrink-0 text-indigo-300" />
                    <span className="truncate font-medium">
                      {mode === 'pinned' && selectedPinnedModel
                        ? selectedPinnedModel.modelName
                        : 'Auto failover'}
                    </span>
                    <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" />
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
                      className="absolute inset-0 h-full w-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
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

                  {/* "..." Developer simulate failure menu */}
                  <div className="relative" ref={moreMenuRef}>
                    <button
                      type="button"
                      onClick={() => setMoreMenuOpen((prev) => !prev)}
                      disabled={streaming}
                      aria-label="More options and failure simulation"
                      aria-expanded={moreMenuOpen}
                      className={cn(
                        'relative flex h-8 w-8 items-center justify-center rounded-full border transition-colors cursor-pointer disabled:opacity-50',
                        simulateMode !== 'none'
                          ? 'border-amber-400/40 bg-amber-500/15 text-amber-300'
                          : 'border-white/[0.08] bg-white/[0.03] text-slate-400 hover:bg-white/[0.08] hover:text-slate-100'
                      )}
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>

                    {moreMenuOpen && (
                      <div
                        role="menu"
                        className="absolute bottom-10 left-0 z-30 w-56 rounded-2xl border border-white/[0.1] bg-[#0e1422]/98 p-1.5 backdrop-blur-2xl shadow-2xl space-y-0.5"
                      >
                        <div className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-slate-400">
                          <FlaskConical className="h-3 w-3 text-indigo-300" />
                          <span>Simulate failure</span>
                        </div>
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
                              setMoreMenuOpen(false);
                            }}
                            className={cn(
                              'flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs transition-colors cursor-pointer',
                              simulateMode === opt.id
                                ? 'bg-indigo-500/20 text-indigo-200'
                                : 'text-slate-300 hover:bg-white/[0.06]'
                            )}
                          >
                            <span>{opt.label}</span>
                            {simulateMode === opt.id && (
                              <Check className="h-3.5 w-3.5 text-indigo-300 shrink-0" />
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {simulateMode !== 'none' && (
                    <span className="hidden sm:inline text-[11px] font-medium text-amber-300 truncate">
                      Sim: {simulateMode === 'before' ? 'quota' : 'mid-stream'}
                    </span>
                  )}
                </div>

                {/* Right: Circular Send / Stop Button */}
                {streaming ? (
                  <button
                    type="button"
                    onClick={handleStop}
                    aria-label="Stop generation"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-500/90 text-white shadow-[0_2px_12px_rgba(239,68,68,0.35)] hover:bg-red-500 active:scale-95 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400/70"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!input.trim() || enabledModels.length === 0}
                    aria-label="Send message"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-indigo-500 to-indigo-600 text-white shadow-[0_2px_12px_rgba(99,102,241,0.35)] hover:from-indigo-400 hover:to-indigo-500 active:scale-95 disabled:opacity-35 disabled:shadow-none disabled:cursor-not-allowed transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
            </form>
          </div>
        </div>
      </div>

      <ConfirmDeleteChatModal
        targetTask={deleteTarget}
        deleting={deletingChat}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDeleteChat()}
      />
    </div>
  );
}
