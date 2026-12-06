'use client';

import * as React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Cpu,
  FileCode2,
  FilePenLine,
  FileText,
  Flag,
  FolderSearch,
  GitBranch,
  ListChecks,
  Loader2,
  Pause,
  Play,
  ShieldCheck,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import type {
  ProviderType,
  RunActionName,
  StagedChange,
  TaskEventRecord,
  TaskRecord,
} from '@/lib/types/database';
import { cn } from '@/lib/utils';
import {
  extractWorkspaceApiError,
  formatBytes,
  formatRelativeTime,
  MAX_RUN_STEPS,
  parseRunState,
  STATUS_BADGE_MAP,
  WorkspaceApiError,
} from './workspace-helpers';

export interface RunViewerModalProps {
  runId: string | null;
  onClose: () => void;
  onRunUpdated: (run: TaskRecord) => void;
}

interface ActiveModelInfo {
  keyLabel: string;
  provider?: ProviderType;
  model: string;
}

interface StepResponsePayload {
  status: string;
  step: number;
  action: string | null;
  resultSummary: string;
  model: ActiveModelInfo | null;
  done: boolean;
}

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: 'release', listener: () => void) => void;
}

const STEP_RETRY_BACKOFFS_MS = [1000, 2000, 4000] as const;

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(false);
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function ActionIcon({
  action,
  className,
}: {
  action: RunActionName | undefined;
  className?: string;
}) {
  switch (action) {
    case 'plan':
      return <ListChecks className={className} />;
    case 'list_files':
      return <FolderSearch className={className} />;
    case 'read_file':
      return <FileText className={className} />;
    case 'write_file':
      return <FilePenLine className={className} />;
    case 'delete_file':
      return <Trash2 className={className} />;
    case 'finish':
      return <Flag className={className} />;
    default:
      return <FileCode2 className={className} />;
  }
}

function extractLatestModel(events: TaskEventRecord[]): ActiveModelInfo | null {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const meta = events[i].meta;
    if (meta?.model && meta?.keyLabel) {
      return {
        keyLabel: meta.keyLabel,
        provider: meta.provider,
        model: meta.model,
      };
    }
  }
  return null;
}

function StagedFileCard({
  path,
  change,
}: {
  path: string;
  change: StagedChange;
}) {
  const [expanded, setExpanded] = React.useState(false);
  const [copied, setCopied] = React.useState(false);

  const isDelete = change.op === 'delete';
  const isNew = change.op === 'write' && !change.originalSha;
  const contentText = change.content ?? '';
  const byteSize = isDelete ? 0 : new TextEncoder().encode(contentText).length;

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!contentText) return;
    try {
      await navigator.clipboard.writeText(contentText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#090d16]/85 overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
        <button
          type="button"
          onClick={() => {
            if (!isDelete) setExpanded((prev) => !prev);
          }}
          className={cn(
            'min-w-0 flex-1 flex items-center gap-2 text-left',
            !isDelete && 'cursor-pointer'
          )}
        >
          {!isDelete ? (
            expanded ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
            )
          ) : (
            <Trash2 className="h-4 w-4 shrink-0 text-red-400" />
          )}

          <span className="font-mono text-xs text-slate-100 truncate">
            {path}
          </span>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          {!isDelete && (
            <span className="text-[11px] font-mono text-slate-500 tabular-nums">
              {formatBytes(byteSize)}
            </span>
          )}
          <span
            className={cn(
              'inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
              isDelete
                ? 'border-red-500/30 bg-red-500/10 text-red-300'
                : isNew
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-indigo-400/30 bg-indigo-500/10 text-indigo-300'
            )}
          >
            {isDelete ? 'Delete' : isNew ? 'New' : 'Modified'}
          </span>
          {!isDelete && (
            <button
              type="button"
              onClick={handleCopy}
              aria-label={`Copy ${path}`}
              className="rounded-md p-1 text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 transition-colors cursor-pointer"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
          )}
        </div>
      </div>

      {expanded && !isDelete && (
        <div className="border-t border-white/[0.07] bg-[#060910] max-h-72 overflow-auto overscroll-contain">
          <pre className="p-3.5 font-mono text-[11px] leading-relaxed text-slate-200 whitespace-pre">
            <code>{contentText}</code>
          </pre>
        </div>
      )}
    </div>
  );
}

function TimelineItem({ event }: { event: TaskEventRecord }) {
  const meta = event.meta ?? {};

  if (event.type === 'failover') {
    return (
      <div className="flex justify-center py-1">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-500/10 px-3 py-1 text-[11px] text-amber-200">
          <ArrowLeftRight className="h-3 w-3 shrink-0 text-amber-400" />
          <span>{event.message}</span>
        </div>
      </div>
    );
  }

  if (event.type === 'status') {
    return (
      <div className="flex items-center gap-2.5 py-1 text-[11px] text-slate-400">
        <span className="h-px flex-1 bg-white/[0.06]" />
        <span className="shrink-0">{event.message}</span>
        <span className="shrink-0 text-slate-600">
          {formatRelativeTime(event.created_at)}
        </span>
        <span className="h-px flex-1 bg-white/[0.06]" />
      </div>
    );
  }

  if (event.type === 'error') {
    return (
      <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 flex items-start gap-2.5">
        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-xs font-medium text-red-200 leading-relaxed">
            {event.message}
          </p>
          {meta.resultSummary && (
            <p className="font-mono text-[11px] text-red-300/85 break-words">
              {meta.resultSummary}
            </p>
          )}
        </div>
      </div>
    );
  }

  if (event.type === 'plan') {
    const steps = Array.isArray(meta.steps) ? meta.steps : [];
    return (
      <div className="rounded-xl border border-indigo-400/25 bg-indigo-500/[0.07] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-indigo-200">
            <ListChecks className="h-4 w-4 text-indigo-400" />
            <span>
              {typeof meta.step === 'number' ? `Step ${meta.step} · ` : ''}
              Execution plan
            </span>
          </div>
          {meta.model && (
            <span className="text-[10px] font-mono text-indigo-300/75 truncate max-w-[160px]">
              {meta.model}
            </span>
          )}
        </div>
        {steps.length > 0 && (
          <ol className="space-y-1.5 pl-1">
            {steps.map((stepText, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2 text-xs text-slate-200 leading-relaxed"
              >
                <span className="font-mono text-[10px] text-indigo-300/80 mt-0.5 w-4 shrink-0">
                  {idx + 1}.
                </span>
                <span>{stepText}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    );
  }

  const isResult = event.type === 'result';

  return (
    <div
      className={cn(
        'rounded-xl border px-3.5 py-2.5 flex items-start gap-2.5',
        isResult
          ? 'border-white/[0.05] bg-white/[0.015]'
          : 'border-white/[0.08] bg-[#0b101b]/90'
      )}
    >
      <div
        className={cn(
          'flex h-6 w-6 shrink-0 items-center justify-center rounded-md border mt-0.5',
          isResult
            ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
            : 'border-white/[0.08] bg-white/[0.04] text-slate-300'
        )}
      >
        {isResult ? (
          <CheckCircle2 className="h-3.5 w-3.5" />
        ) : (
          <ActionIcon action={meta.action} className="h-3.5 w-3.5" />
        )}
      </div>

      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <p
            className={cn(
              'text-xs leading-relaxed break-words',
              isResult ? 'text-slate-300' : 'font-medium text-slate-100'
            )}
          >
            {event.message}
          </p>
          {typeof meta.step === 'number' && (
            <span className="shrink-0 font-mono text-[10px] text-slate-500">
              #{meta.step}
            </span>
          )}
        </div>
        {!isResult && meta.thought && (
          <p className="text-[11px] text-slate-400 leading-relaxed">
            {meta.thought}
          </p>
        )}
        {!isResult && meta.model && (
          <p className="text-[10px] font-mono text-slate-500 truncate">
            {meta.keyLabel ? `${meta.keyLabel} · ` : ''}
            {meta.model}
          </p>
        )}
      </div>
    </div>
  );
}

function RunViewerContent({
  runId,
  onClose,
  onRunUpdated,
}: {
  runId: string;
  onClose: () => void;
  onRunUpdated: (run: TaskRecord) => void;
}) {
  const { toast } = useToast();
  const prefersReducedMotion = useReducedMotion();

  const [run, setRun] = React.useState<TaskRecord | null>(null);
  const [events, setEvents] = React.useState<TaskEventRecord[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<{
    message: string;
    detail?: string;
  } | null>(null);

  const [isStepping, setIsStepping] = React.useState(false);
  const [statusUpdating, setStatusUpdating] = React.useState(false);
  const [activeModel, setActiveModel] = React.useState<ActiveModelInfo | null>(
    null
  );
  const [wakeLockActive, setWakeLockActive] = React.useState(false);
  const [mobileTab, setMobileTab] = React.useState<'timeline' | 'staged'>(
    'timeline'
  );

  const mountedRef = React.useRef(true);
  const loopTokenRef = React.useRef(0);
  const loopAbortRef = React.useRef<AbortController | null>(null);
  const wakeLockRef = React.useRef<WakeLockSentinelLike | null>(null);
  const onRunUpdatedRef = React.useRef(onRunUpdated);
  const timelineEndRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    onRunUpdatedRef.current = onRunUpdated;
  }, [onRunUpdated]);

  const releaseWakeLock = React.useCallback(async () => {
    const current = wakeLockRef.current;
    wakeLockRef.current = null;
    if (mountedRef.current) {
      setWakeLockActive(false);
    }
    if (current && !current.released) {
      try {
        await current.release();
      } catch {
        // Ignore release errors
      }
    }
  }, []);

  const acquireWakeLock = React.useCallback(async () => {
    if (typeof navigator === 'undefined') return;
    const nav = navigator as unknown as {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
    };
    if (!nav.wakeLock?.request) return;
    if (wakeLockRef.current && !wakeLockRef.current.released) {
      setWakeLockActive(true);
      return;
    }
    try {
      const sentinel = await nav.wakeLock.request('screen');
      if (!mountedRef.current) {
        await sentinel.release().catch(() => {});
        return;
      }
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
      sentinel.addEventListener?.('release', () => {
        if (mountedRef.current) {
          setWakeLockActive(false);
        }
      });
    } catch {
      if (mountedRef.current) {
        setWakeLockActive(false);
      }
    }
  }, []);

  const fetchRunSnapshot = React.useCallback(
    async (signal?: AbortSignal) => {
      const response = await fetch(`/api/runs/${encodeURIComponent(runId)}`, {
        method: 'GET',
        cache: 'no-store',
        signal,
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw extractWorkspaceApiError(payload, 'Failed to load run.');
      }
      const data = payload as { run: TaskRecord; events: TaskEventRecord[] };
      if (!mountedRef.current) return data;

      setRun(data.run);
      const list = Array.isArray(data.events) ? data.events : [];
      setEvents(list);
      const latestModel = extractLatestModel(list);
      if (latestModel) {
        setActiveModel(latestModel);
      }
      onRunUpdatedRef.current(data.run);
      return data;
    },
    [runId]
  );

  const stopClientLoop = React.useCallback(() => {
    loopTokenRef.current += 1;
    if (loopAbortRef.current) {
      loopAbortRef.current.abort();
      loopAbortRef.current = null;
    }
    if (mountedRef.current) {
      setIsStepping(false);
    }
    void releaseWakeLock();
  }, [releaseWakeLock]);

  const startStepLoop = React.useCallback(
    async (initialStep: number) => {
      const myToken = ++loopTokenRef.current;
      if (loopAbortRef.current) {
        loopAbortRef.current.abort();
      }
      const controller = new AbortController();
      loopAbortRef.current = controller;

      setIsStepping(true);
      void acquireWakeLock();

      let currentStep = initialStep;

      try {
        while (
          mountedRef.current &&
          loopTokenRef.current === myToken &&
          !controller.signal.aborted
        ) {
          if (currentStep >= MAX_RUN_STEPS) {
            break;
          }

          let stepPayload: StepResponsePayload | null = null;
          let stepError: WorkspaceApiError | null = null;
          let conflictOccurred = false;

          for (
            let retryIdx = 0;
            retryIdx <= STEP_RETRY_BACKOFFS_MS.length;
            retryIdx += 1
          ) {
            if (
              !mountedRef.current ||
              loopTokenRef.current !== myToken ||
              controller.signal.aborted
            ) {
              return;
            }

            try {
              const res = await fetch(
                `/api/runs/${encodeURIComponent(runId)}/step`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ expectedStep: currentStep }),
                  signal: controller.signal,
                }
              );

              const payload = await res.json().catch(() => null);

              if (res.status === 409) {
                conflictOccurred = true;
                stepError = extractWorkspaceApiError(
                  payload,
                  'Run state changed.'
                );
                break;
              }

              if (res.status >= 400 && res.status < 500) {
                stepError = extractWorkspaceApiError(
                  payload,
                  'Step request failed.'
                );
                break;
              }

              if (!res.ok) {
                throw extractWorkspaceApiError(
                  payload,
                  `Server error (${res.status}) during step.`
                );
              }

              stepPayload = payload as StepResponsePayload;
              stepError = null;
              break;
            } catch (err) {
              if (controller.signal.aborted || loopTokenRef.current !== myToken) {
                return;
              }
              stepError =
                err instanceof WorkspaceApiError
                  ? err
                  : new WorkspaceApiError(
                      err instanceof Error ? err.message : 'Network error.'
                    );

              if (retryIdx < STEP_RETRY_BACKOFFS_MS.length) {
                const ok = await sleepWithAbort(
                  STEP_RETRY_BACKOFFS_MS[retryIdx],
                  controller.signal
                );
                if (!ok) return;
                continue;
              }
            }
          }

          if (
            !mountedRef.current ||
            loopTokenRef.current !== myToken ||
            controller.signal.aborted
          ) {
            return;
          }

          if (conflictOccurred) {
            const latest = await fetchRunSnapshot(controller.signal).catch(
              () => null
            );
            if (
              latest &&
              latest.run.status === 'running' &&
              (latest.run.step_count ?? 0) < MAX_RUN_STEPS &&
              (latest.run.step_count ?? 0) !== currentStep
            ) {
              currentStep = latest.run.step_count ?? 0;
              continue;
            }
            break;
          }

          if (stepError || !stepPayload) {
            await fetch(`/api/runs/${encodeURIComponent(runId)}/status`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'pause' }),
            }).catch(() => {});

            await fetchRunSnapshot().catch(() => {});

            toast({
              variant: 'error',
              title: 'Run paused after network error',
              description: stepError?.message ?? 'Could not reach server.',
              detail: stepError?.detail,
            });
            break;
          }

          if (stepPayload.model) {
            setActiveModel(stepPayload.model);
          }

          const latest = await fetchRunSnapshot(controller.signal).catch(
            () => null
          );

          if (
            stepPayload.done ||
            stepPayload.status !== 'running' ||
            (latest && latest.run.status !== 'running')
          ) {
            break;
          }

          currentStep = stepPayload.step;
          const keepGoing = await sleepWithAbort(150, controller.signal);
          if (!keepGoing) break;
        }
      } finally {
        if (loopTokenRef.current === myToken) {
          if (mountedRef.current) {
            setIsStepping(false);
          }
          void releaseWakeLock();
        }
      }
    },
    [acquireWakeLock, fetchRunSnapshot, releaseWakeLock, runId, toast]
  );

  // Initial load + reload-safe auto-resume if DB status === 'running'
  React.useEffect(() => {
    mountedRef.current = true;
    const controller = new AbortController();

    async function init() {
      try {
        const res = await fetch(`/api/runs/${encodeURIComponent(runId)}`, {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });
        const payload = await res.json().catch(() => null);
        if (!res.ok) {
          throw extractWorkspaceApiError(payload, 'Failed to load run.');
        }

        if (!mountedRef.current || controller.signal.aborted) return;

        const data = payload as { run: TaskRecord; events: TaskEventRecord[] };
        setRun(data.run);
        const list = Array.isArray(data.events) ? data.events : [];
        setEvents(list);
        setActiveModel(extractLatestModel(list));
        setLoadError(null);
        setLoading(false);
        onRunUpdatedRef.current(data.run);

        if (
          data.run.status === 'running' &&
          (data.run.step_count ?? 0) < MAX_RUN_STEPS
        ) {
          void startStepLoop(data.run.step_count ?? 0);
        }
      } catch (err) {
        if (controller.signal.aborted || !mountedRef.current) return;
        const apiErr =
          err instanceof WorkspaceApiError
            ? err
            : new WorkspaceApiError(
                err instanceof Error ? err.message : 'Unable to load run.'
              );
        setLoadError({ message: apiErr.message, detail: apiErr.detail });
        setLoading(false);
      }
    }

    init();

    return () => {
      mountedRef.current = false;
      controller.abort();
      loopTokenRef.current += 1;
      if (loopAbortRef.current) {
        loopAbortRef.current.abort();
      }
      void releaseWakeLock();
    };
  }, [releaseWakeLock, runId, startStepLoop]);

  // Re-acquire Wake Lock if tab returns to foreground while stepping
  React.useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && isStepping) {
        void acquireWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () =>
      document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [acquireWakeLock, isStepping]);

  // Escape key closes modal when not updating status
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !statusUpdating) {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, statusUpdating]);

  const handleStatusAction = async (action: 'pause' | 'resume' | 'stop') => {
    if (!run || statusUpdating) return;

    if (action === 'pause' || action === 'stop') {
      stopClientLoop();
    }

    setStatusUpdating(true);
    try {
      const res = await fetch(
        `/api/runs/${encodeURIComponent(run.id)}/status`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action }),
        }
      );
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        throw extractWorkspaceApiError(
          payload,
          `Failed to ${action} run.`
        );
      }

      const latest = await fetchRunSnapshot();

      if (action === 'resume') {
        const nextStep = latest?.run.step_count ?? run.step_count ?? 0;
        if (nextStep < MAX_RUN_STEPS) {
          void startStepLoop(nextStep);
        }
      }
    } catch (err) {
      const apiErr =
        err instanceof WorkspaceApiError
          ? err
          : new WorkspaceApiError(
              err instanceof Error ? err.message : `Unable to ${action} run.`
            );
      toast({
        variant: 'error',
        title: `Could not ${action} run`,
        description: apiErr.message,
        detail: apiErr.detail,
      });
    } finally {
      if (mountedRef.current) {
        setStatusUpdating(false);
      }
    }
  };

  const runState = parseRunState(run?.state);
  const stagedEntries = Object.entries(runState.staged);
  const stepCount = run?.step_count ?? 0;
  const statusInfo = run ? STATUS_BADGE_MAP[run.status] : STATUS_BADGE_MAP.idle;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="run-viewer-title"
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
        onClick={onClose}
        className="fixed inset-0 bg-black/80 backdrop-blur-sm"
      />

      <motion.div
        initial={
          prefersReducedMotion
            ? { opacity: 1 }
            : { opacity: 0, y: 16, scale: 0.99 }
        }
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={
          prefersReducedMotion
            ? { opacity: 0 }
            : { opacity: 0, y: 12, scale: 0.99 }
        }
        transition={{
          duration: prefersReducedMotion ? 0 : 0.2,
          ease: [0.16, 1, 0.3, 1],
        }}
        className="relative z-10 flex flex-col w-full h-[100dvh] sm:h-[min(90dvh,860px)] sm:max-h-[calc(100dvh-1.5rem)] max-w-5xl sm:rounded-2xl border-0 sm:border sm:border-white/[0.1] bg-[#0a0f19]/98 backdrop-blur-2xl shadow-[0_28px_80px_-16px_rgba(0,0,0,0.9)] overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 border-b border-white/[0.08] bg-[#0d1320]/95 px-4 sm:px-6 py-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                {run && (
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
                      statusInfo.className
                    )}
                  >
                    <span
                      className={cn('h-1.5 w-1.5 rounded-full', statusInfo.dotClass)}
                    />
                    {statusInfo.label}
                  </span>
                )}
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  Step {stepCount}/{MAX_RUN_STEPS}
                </span>
                {activeModel && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-0.5 text-[11px] text-slate-300 max-w-full truncate">
                    <Cpu
                      className={cn(
                        'h-3 w-3 shrink-0',
                        isStepping ? 'text-indigo-400 animate-pulse' : 'text-slate-400'
                      )}
                    />
                    <span className="truncate">
                      {activeModel.keyLabel} · {activeModel.model}
                    </span>
                  </span>
                )}
              </div>

              <h2
                id="run-viewer-title"
                className="font-display text-base sm:text-lg font-semibold text-slate-100 leading-snug line-clamp-2"
              >
                {run ? run.goal : 'Loading run...'}
              </h2>

              {run && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                  <span className="font-medium text-slate-300">
                    {run.repo}
                  </span>
                  {run.branch && (
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-400">
                      <GitBranch className="h-3 w-3 text-indigo-400" />
                      {run.branch}
                    </span>
                  )}
                  <span className="text-[11px] text-slate-500">
                    base: <span className="font-mono">{runState.baseBranch}</span>
                  </span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close run viewer"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 transition-colors cursor-pointer shrink-0"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Action bar */}
          {run && (
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {run.status === 'idle' && (
                  <Button
                    size="sm"
                    variant="primary"
                    loading={statusUpdating}
                    onClick={() => handleStatusAction('resume')}
                  >
                    <Play className="h-3.5 w-3.5" />
                    Start
                  </Button>
                )}

                {run.status === 'running' && (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={statusUpdating}
                      onClick={() => handleStatusAction('pause')}
                    >
                      <Pause className="h-3.5 w-3.5" />
                      Pause
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      loading={statusUpdating}
                      onClick={() => handleStatusAction('stop')}
                    >
                      <Square className="h-3.5 w-3.5" />
                      Stop
                    </Button>
                  </>
                )}

                {run.status === 'paused' && (
                  <>
                    <Button
                      size="sm"
                      variant="primary"
                      loading={statusUpdating}
                      disabled={stepCount >= MAX_RUN_STEPS}
                      onClick={() => handleStatusAction('resume')}
                    >
                      <Play className="h-3.5 w-3.5" />
                      Resume
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      loading={statusUpdating}
                      onClick={() => handleStatusAction('stop')}
                    >
                      <Square className="h-3.5 w-3.5" />
                      Stop
                    </Button>
                  </>
                )}
              </div>

              {(isStepping || run.status === 'running') && (
                <div className="inline-flex items-center gap-2 rounded-lg border border-indigo-400/25 bg-indigo-500/10 px-2.5 py-1 text-[11px] text-indigo-200">
                  <Loader2 className="h-3 w-3 animate-spin text-indigo-400 shrink-0" />
                  <span>Keep this tab open while the agent runs</span>
                  {wakeLockActive && (
                    <span className="hidden sm:inline text-indigo-300/80">
                      · Screen awake
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Mobile section tabs */}
          {run && (
            <div className="flex lg:hidden items-center gap-1 rounded-xl border border-white/[0.08] bg-white/[0.02] p-1">
              <button
                type="button"
                onClick={() => setMobileTab('timeline')}
                className={cn(
                  'flex-1 rounded-lg py-1.5 text-xs font-medium transition-colors cursor-pointer',
                  mobileTab === 'timeline'
                    ? 'bg-indigo-500/20 text-indigo-100 border border-indigo-400/30'
                    : 'text-slate-400 hover:text-slate-200'
                )}
              >
                Timeline ({events.length})
              </button>
              <button
                type="button"
                onClick={() => setMobileTab('staged')}
                className={cn(
                  'flex-1 rounded-lg py-1.5 text-xs font-medium transition-colors cursor-pointer',
                  mobileTab === 'staged'
                    ? 'bg-indigo-500/20 text-indigo-100 border border-indigo-400/30'
                    : 'text-slate-400 hover:text-slate-200'
                )}
              >
                Staged changes ({stagedEntries.length})
              </button>
            </div>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {loading ? (
            <div className="space-y-4">
              <Skeleton className="h-24 w-full rounded-xl" />
              <Skeleton className="h-16 w-full rounded-xl" />
              <Skeleton className="h-16 w-full rounded-xl" />
            </div>
          ) : loadError ? (
            <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-5 space-y-3">
              <div className="flex items-start gap-3">
                <AlertCircle className="h-5 w-5 shrink-0 text-red-400 mt-0.5" />
                <div>
                  <p className="text-sm font-medium text-red-100">
                    {loadError.message}
                  </p>
                  {loadError.detail && (
                    <p className="mt-1 font-mono text-xs text-red-300/90 break-words">
                      {loadError.detail}
                    </p>
                  )}
                </div>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setLoading(true);
                  setLoadError(null);
                  fetchRunSnapshot()
                    .catch((err) => {
                      if (err instanceof WorkspaceApiError) {
                        setLoadError({
                          message: err.message,
                          detail: err.detail,
                        });
                      }
                    })
                    .finally(() => setLoading(false));
                }}
              >
                Retry
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-6">
              {/* Timeline column */}
              <section
                className={cn(
                  'space-y-3',
                  mobileTab === 'staged' && 'hidden lg:block'
                )}
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Execution timeline
                  </h3>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {events.length} event{events.length === 1 ? '' : 's'}
                  </span>
                </div>

                {events.length === 0 ? (
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-6 text-center text-xs text-slate-400">
                    Click Start to let the agent inspect {run?.repo} and plan edits.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {events.map((ev) => (
                      <TimelineItem key={ev.id} event={ev} />
                    ))}
                    {isStepping && (
                      <div className="rounded-xl border border-indigo-400/25 bg-indigo-500/[0.06] px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-indigo-200">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400 shrink-0" />
                        <span>
                          Running step {Math.min(stepCount + 1, MAX_RUN_STEPS)}...
                        </span>
                      </div>
                    )}
                    <div ref={timelineEndRef} />
                  </div>
                )}
              </section>

              {/* Staged changes & summary column */}
              <section
                className={cn(
                  'space-y-4',
                  mobileTab === 'timeline' && 'hidden lg:block'
                )}
              >
                {runState.summary && (
                  <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.08] p-4 space-y-1.5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                      <Flag className="h-3.5 w-3.5" />
                      <span>Run summary</span>
                    </div>
                    <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-wrap">
                      {runState.summary}
                    </p>
                  </div>
                )}

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Staged changes ({stagedEntries.length})
                    </h3>
                  </div>

                  <div className="flex items-start gap-2.5 rounded-xl border border-white/[0.08] bg-white/[0.025] px-3.5 py-2.5 text-xs text-slate-300">
                    <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-indigo-400" />
                    <span>Nothing has been written to GitHub yet.</span>
                  </div>

                  {stagedEntries.length === 0 ? (
                    <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-6 text-center space-y-1.5">
                      <FileCode2 className="h-6 w-6 mx-auto text-slate-500" />
                      <p className="text-xs text-slate-400">
                        No file changes staged yet.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {stagedEntries.map(([path, change]) => (
                        <StagedFileCard
                          key={path}
                          path={path}
                          change={change}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}

export function RunViewerModal({
  runId,
  onClose,
  onRunUpdated,
}: RunViewerModalProps) {
  return (
    <AnimatePresence>
      {runId && (
        <RunViewerContent
          key={runId}
          runId={runId}
          onClose={onClose}
          onRunUpdated={onRunUpdated}
        />
      )}
    </AnimatePresence>
  );
}
