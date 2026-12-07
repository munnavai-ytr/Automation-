'use client';

import * as React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  Clock,
  FileCode2,
  FolderGit2,
  GitBranch,
  Layers,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { ConfirmActionModal } from '@/components/connect/confirm-action-modal';
import { Button } from '@/components/ui/button';
import { GlassCard } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import type { TaskRecord } from '@/lib/types/database';
import { cn } from '@/lib/utils';
import { NewRunModal } from './new-run-modal';
import { RunViewerModal } from './run-viewer-modal';
import {
  extractWorkspaceApiError,
  formatRelativeTime,
  MAX_RUN_STEPS,
  parseRunState,
  STATUS_BADGE_MAP,
  WorkspaceApiError,
} from './workspace-helpers';

function WorkspaceSkeleton() {
  return (
    <div className="space-y-4" aria-label="Loading runs">
      {[0, 1, 2].map((idx) => (
        <GlassCard key={idx}>
          <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-2.5 flex-1">
              <div className="flex items-center gap-2">
                <Skeleton className="h-5 w-20 rounded-full" />
                <Skeleton className="h-4 w-32" />
              </div>
              <Skeleton className="h-5 w-3/4" />
              <Skeleton className="h-4 w-48" />
            </div>
            <div className="flex items-center gap-2">
              <Skeleton className="h-9 w-20 rounded-lg" />
              <Skeleton className="h-9 w-9 rounded-lg" />
            </div>
          </div>
        </GlassCard>
      ))}
    </div>
  );
}

export function WorkspaceClient({
  initialGoal = '',
}: {
  initialGoal?: string;
}) {
  const { toast } = useToast();
  const prefersReducedMotion = useReducedMotion();

  const [runs, setRuns] = React.useState<TaskRecord[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<{
    message: string;
    detail?: string;
  } | null>(null);

  const [newRunOpen, setNewRunOpen] = React.useState(() => Boolean(initialGoal));
  const [prefillGoal, setPrefillGoal] = React.useState(() => initialGoal);
  const [activeRunId, setActiveRunId] = React.useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = React.useState<TaskRecord | null>(
    null
  );
  const [deleting, setDeleting] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (url.searchParams.has('goal')) {
      url.searchParams.delete('goal');
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(null, '', nextUrl);
    }
  }, []);

  const reloadRuns = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetch('/api/runs', {
        method: 'GET',
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw extractWorkspaceApiError(payload, 'Failed to load runs.');
      }
      const list = Array.isArray((payload as { runs?: unknown }).runs)
        ? ((payload as { runs: TaskRecord[] }).runs ?? [])
        : [];
      setRuns(list);
    } catch (err) {
      if (err instanceof WorkspaceApiError) {
        setLoadError({ message: err.message, detail: err.detail });
      } else {
        setLoadError({
          message: err instanceof Error ? err.message : 'Unable to load runs.',
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    async function init() {
      try {
        const response = await fetch('/api/runs', {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          throw extractWorkspaceApiError(payload, 'Failed to load runs.');
        }
        const list = Array.isArray((payload as { runs?: unknown }).runs)
          ? ((payload as { runs: TaskRecord[] }).runs ?? [])
          : [];
        setRuns(list);
        setLoadError(null);
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof WorkspaceApiError) {
          setLoadError({ message: err.message, detail: err.detail });
        } else {
          setLoadError({
            message:
              err instanceof Error ? err.message : 'Unable to load runs.',
          });
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }
    init();
    return () => controller.abort();
  }, []);

  const handleCreated = React.useCallback((created: TaskRecord) => {
    setRuns((prev) => [created, ...prev.filter((r) => r.id !== created.id)]);
    setNewRunOpen(false);
    setPrefillGoal('');
    setActiveRunId(created.id);
  }, []);

  const handleRunUpdated = React.useCallback((updated: TaskRecord) => {
    setRuns((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item))
    );
  }, []);

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const response = await fetch(
        `/api/runs/${encodeURIComponent(deleteTarget.id)}`,
        {
          method: 'DELETE',
        }
      );
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw extractWorkspaceApiError(payload, 'Failed to delete run.');
      }

      if (activeRunId === deleteTarget.id) {
        setActiveRunId(null);
      }
      setRuns((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      toast({
        variant: 'success',
        title: 'Run deleted',
        description: `Removed run for ${deleteTarget.repo ?? 'repository'}.`,
      });
      setDeleteTarget(null);
    } catch (err) {
      const apiErr =
        err instanceof WorkspaceApiError
          ? err
          : new WorkspaceApiError(
              err instanceof Error ? err.message : 'Unable to delete run.'
            );
      toast({
        variant: 'error',
        title: 'Delete failed',
        description: apiErr.message,
        detail: apiErr.detail,
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <motion.div
      initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: prefersReducedMotion ? 0 : 0.25, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-indigo-400">
            <Layers className="h-3.5 w-3.5" />
            <span>Repo Runs</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-slate-100">
            Workspace
          </h1>
          <p className="text-sm text-slate-400">
            Run autonomous repository inspections and review staged file edits before anything touches GitHub.
          </p>
        </div>

        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          <Button
            variant="secondary"
            size="md"
            onClick={reloadRuns}
            disabled={loading}
          >
            <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
            Refresh
          </Button>
          <Button
            variant="primary"
            size="md"
            onClick={() => setNewRunOpen(true)}
          >
            <Plus className="h-4 w-4" />
            New run
          </Button>
        </div>
      </div>

      {/* Staging notice banner */}
      <div className="flex items-start gap-3 rounded-2xl border border-indigo-400/20 bg-indigo-500/[0.06] px-4 py-3 text-xs text-slate-300">
        <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-indigo-400" />
        <p className="leading-relaxed">
          Runs read from your connected GitHub repositories and stage proposed file edits inside Workspace only. No branches, commits, or pull requests are written to GitHub.
        </p>
      </div>

      {/* Content */}
      {loading ? (
        <WorkspaceSkeleton />
      ) : loadError ? (
        <GlassCard className="p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-500/25 bg-red-500/10 text-red-400">
                <AlertCircle className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-slate-100">
                  {loadError.message}
                </p>
                {loadError.detail && (
                  <p className="font-mono text-xs text-red-300/90 break-words">
                    {loadError.detail}
                  </p>
                )}
              </div>
            </div>
            <Button variant="secondary" onClick={reloadRuns}>
              <RefreshCw className="h-4 w-4" />
              Retry
            </Button>
          </div>
        </GlassCard>
      ) : runs.length === 0 ? (
        <GlassCard className="p-8 sm:p-10 text-center">
          <div className="mx-auto max-w-md space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-indigo-400/25 bg-indigo-500/10 text-indigo-300">
              <FolderGit2 className="h-6 w-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-lg font-semibold text-slate-100">
                No repo runs yet
              </h2>
              <p className="text-sm text-slate-400 leading-relaxed">
                Start a run on any enabled repository from Connect. The agent will inspect the codebase, create a plan, and stage file changes for your review.
              </p>
            </div>
            <div className="pt-1">
              <Button variant="primary" onClick={() => setNewRunOpen(true)}>
                <Plus className="h-4 w-4" />
                Create your first run
              </Button>
            </div>
          </div>
        </GlassCard>
      ) : (
        <div className="space-y-3">
          {runs.map((run) => {
            const statusInfo =
              STATUS_BADGE_MAP[run.status] ?? STATUS_BADGE_MAP.idle;
            const parsedState = parseRunState(run.state);
            const stagedCount = Object.keys(parsedState.staged).length;
            const stepCount = run.step_count ?? 0;

            return (
              <GlassCard
                key={run.id}
                interactive
                className="p-4 sm:p-5"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <button
                    type="button"
                    onClick={() => setActiveRunId(run.id)}
                    className="min-w-0 flex-1 text-left space-y-2 cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
                          statusInfo.className
                        )}
                      >
                        <span
                          className={cn(
                            'h-1.5 w-1.5 rounded-full',
                            statusInfo.dotClass
                          )}
                        />
                        {statusInfo.label}
                      </span>

                      {run.repo && (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300">
                          <FolderGit2 className="h-3.5 w-3.5 text-slate-400" />
                          {run.repo}
                        </span>
                      )}

                      {run.branch && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 font-mono text-[11px] text-slate-400 max-w-full truncate">
                          <GitBranch className="h-3 w-3 shrink-0 text-indigo-400" />
                          <span className="truncate">{run.branch}</span>
                        </span>
                      )}
                    </div>

                    <p className="font-display text-base font-medium text-slate-100 leading-snug line-clamp-2">
                      {run.goal || run.title}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                      <span className="tabular-nums font-mono text-[11px]">
                        Step {stepCount}/{MAX_RUN_STEPS}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px]">
                        <FileCode2 className="h-3.5 w-3.5 text-slate-500" />
                        {stagedCount} staged file{stagedCount === 1 ? '' : 's'}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                        <Clock className="h-3.5 w-3.5" />
                        {formatRelativeTime(run.updated_at || run.created_at)}
                      </span>
                    </div>
                  </button>

                  <div className="flex items-center justify-end gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setActiveRunId(run.id)}
                    >
                      Open
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Delete run ${run.title}`}
                      onClick={() => setDeleteTarget(run)}
                      className="text-slate-400 hover:text-red-300 hover:bg-red-500/10 px-2.5"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}

      <NewRunModal
        open={newRunOpen}
        initialGoal={prefillGoal}
        onClose={() => {
          setNewRunOpen(false);
          setPrefillGoal('');
        }}
        onCreated={handleCreated}
      />

      <RunViewerModal
        runId={activeRunId}
        onClose={() => setActiveRunId(null)}
        onRunUpdated={handleRunUpdated}
      />

      <ConfirmActionModal
        open={Boolean(deleteTarget)}
        title="Delete repo run?"
        description={
          deleteTarget
            ? `This permanently deletes "${deleteTarget.title}" and all staged changes from Workspace.`
            : ''
        }
        confirmLabel="Delete run"
        loading={deleting}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={handleConfirmDelete}
      />
    </motion.div>
  );
}
