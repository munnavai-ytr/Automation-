'use client';

import * as React from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  Check,
  FolderGit2,
  GitBranch,
  Globe,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import type { ConnectedRepoRecord, TaskRecord } from '@/lib/types/database';
import { cn } from '@/lib/utils';
import {
  ACCESS_MODE_LABELS,
  extractWorkspaceApiError,
  WorkspaceApiError,
} from './workspace-helpers';

export interface NewRunModalProps {
  open: boolean;
  initialGoal?: string;
  onClose: () => void;
  onCreated: (run: TaskRecord) => void;
}

function NewRunModalContent({
  initialGoal = '',
  onClose,
  onCreated,
}: Omit<NewRunModalProps, 'open'>) {
  const { toast } = useToast();
  const prefersReducedMotion = useReducedMotion();

  const [repos, setRepos] = React.useState<ConnectedRepoRecord[]>([]);
  const [loadingRepos, setLoadingRepos] = React.useState(true);
  const [loadError, setLoadError] = React.useState<{
    message: string;
    detail?: string;
  } | null>(null);

  const [selectedRepo, setSelectedRepo] = React.useState<string>('');
  const [baseBranch, setBaseBranch] = React.useState<string>('main');
  const [goal, setGoal] = React.useState<string>(initialGoal);
  const [submitting, setSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<{
    message: string;
    detail?: string;
  } | null>(null);

  const reloadRepos = React.useCallback(async () => {
    setLoadingRepos(true);
    setLoadError(null);
    try {
      const response = await fetch('/api/connected-repos', {
        method: 'GET',
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw extractWorkspaceApiError(
          payload,
          'Failed to load connected repositories.'
        );
      }
      const rawList = Array.isArray((payload as { repos?: unknown }).repos)
        ? ((payload as { repos: ConnectedRepoRecord[] }).repos ?? [])
        : [];
      const enabledRepos = rawList.filter((r) => r.enabled);
      setRepos(enabledRepos);
      if (enabledRepos.length > 0) {
        setSelectedRepo(enabledRepos[0].full_name);
        setBaseBranch(enabledRepos[0].default_branch || 'main');
      }
    } catch (err) {
      if (err instanceof WorkspaceApiError) {
        setLoadError({ message: err.message, detail: err.detail });
      } else {
        setLoadError({
          message:
            err instanceof Error
              ? err.message
              : 'Unable to load connected repositories.',
        });
      }
    } finally {
      setLoadingRepos(false);
    }
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    async function init() {
      try {
        const response = await fetch('/api/connected-repos', {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          throw extractWorkspaceApiError(
            payload,
            'Failed to load connected repositories.'
          );
        }
        const rawList = Array.isArray((payload as { repos?: unknown }).repos)
          ? ((payload as { repos: ConnectedRepoRecord[] }).repos ?? [])
          : [];
        const enabledRepos = rawList.filter((r) => r.enabled);
        setRepos(enabledRepos);
        if (enabledRepos.length > 0) {
          setSelectedRepo(enabledRepos[0].full_name);
          setBaseBranch(enabledRepos[0].default_branch || 'main');
        }
        setLoadError(null);
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof WorkspaceApiError) {
          setLoadError({ message: err.message, detail: err.detail });
        } else {
          setLoadError({
            message:
              err instanceof Error
                ? err.message
                : 'Unable to load connected repositories.',
          });
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingRepos(false);
        }
      }
    }
    init();
    return () => controller.abort();
  }, []);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, submitting]);

  const handleSelectRepo = (repo: ConnectedRepoRecord) => {
    setSelectedRepo(repo.full_name);
    setBaseBranch(repo.default_branch || 'main');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRepo || !goal.trim() || submitting) return;

    setSubmitting(true);
    setSubmitError(null);

    try {
      const response = await fetch('/api/runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repo: selectedRepo,
          goal: goal.trim(),
          baseBranch: baseBranch.trim() || undefined,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw extractWorkspaceApiError(payload, 'Failed to create run.');
      }

      const createdRun = (payload as { run: TaskRecord }).run;
      toast({
        variant: 'success',
        title: 'Repo run created',
        description: `Ready to inspect ${createdRun.repo} and stage edits.`,
      });
      onCreated(createdRun);
    } catch (err) {
      const apiErr =
        err instanceof WorkspaceApiError
          ? err
          : new WorkspaceApiError(
              err instanceof Error ? err.message : 'Unable to create run.'
            );
      setSubmitError({ message: apiErr.message, detail: apiErr.detail });
      toast({
        variant: 'error',
        title: 'Could not create run',
        description: apiErr.message,
        detail: apiErr.detail,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-run-title"
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
        onClick={() => {
          if (!submitting) onClose();
        }}
        className="fixed inset-0 bg-black/75 backdrop-blur-sm"
      />

      <motion.div
        initial={
          prefersReducedMotion
            ? { opacity: 1 }
            : { opacity: 0, y: 18, scale: 0.985 }
        }
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={
          prefersReducedMotion
            ? { opacity: 0 }
            : { opacity: 0, y: 14, scale: 0.985 }
        }
        transition={{
          duration: prefersReducedMotion ? 0 : 0.2,
          ease: [0.16, 1, 0.3, 1],
        }}
        className="relative z-10 w-full max-w-xl max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain rounded-t-2xl sm:rounded-2xl border border-white/[0.1] bg-[#0d121d]/95 p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] backdrop-blur-2xl shadow-[0_24px_64px_-16px_rgba(0,0,0,0.85)] space-y-5"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h2
              id="new-run-title"
              className="font-display text-lg font-semibold text-slate-100"
            >
              New repo run
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              The agent inspects your repository and stages proposed edits locally in Workspace.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Connected repository picker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-300">
                Connected repository
              </span>
              {repos.length > 0 && (
                <span className="text-[11px] text-slate-500">
                  {repos.length} enabled
                </span>
              )}
            </div>

            {loadingRepos ? (
              <div className="space-y-2">
                <Skeleton className="h-14 w-full rounded-xl" />
                <Skeleton className="h-14 w-full rounded-xl" />
              </div>
            ) : loadError ? (
              <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-3.5 space-y-2">
                <div className="flex items-start gap-2 text-xs text-red-200">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
                  <div className="min-w-0">
                    <p>{loadError.message}</p>
                    {loadError.detail && (
                      <p className="mt-1 font-mono text-[11px] text-red-300/90 break-words">
                        {loadError.detail}
                      </p>
                    )}
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={reloadRepos}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry
                </Button>
              </div>
            ) : repos.length === 0 ? (
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-indigo-400/25 bg-indigo-500/10 text-indigo-300">
                    <FolderGit2 className="h-4 w-4" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-slate-200">
                      No enabled repositories found
                    </p>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Connect GitHub and enable at least one repository in Connect before starting a run.
                    </p>
                  </div>
                </div>
                <Link
                  href="/connect"
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.04] px-3.5 text-xs font-medium text-slate-100 hover:bg-white/[0.08] transition-colors"
                >
                  Go to Connect
                </Link>
              </div>
            ) : (
              <div className="max-h-48 overflow-y-auto overscroll-contain space-y-2 pr-0.5">
                {repos.map((repo) => {
                  const isSelected = selectedRepo === repo.full_name;
                  return (
                    <button
                      key={repo.id}
                      type="button"
                      onClick={() => handleSelectRepo(repo)}
                      className={cn(
                        'w-full flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer',
                        isSelected
                          ? 'border-indigo-400/45 bg-indigo-500/12 text-slate-100'
                          : 'border-white/[0.08] bg-white/[0.02] text-slate-300 hover:border-white/[0.14] hover:bg-white/[0.04]'
                      )}
                    >
                      <div className="min-w-0 flex items-center gap-2.5">
                        {repo.is_private ? (
                          <Lock className="h-4 w-4 shrink-0 text-amber-400/90" />
                        ) : (
                          <Globe className="h-4 w-4 shrink-0 text-slate-400" />
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">
                            {repo.full_name}
                          </p>
                          <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
                            <span>{ACCESS_MODE_LABELS[repo.access_mode]}</span>
                            <span className="text-slate-600">·</span>
                            <span className="inline-flex items-center gap-1 font-mono">
                              <GitBranch className="h-3 w-3" />
                              {repo.default_branch}
                            </span>
                          </p>
                        </div>
                      </div>
                      <div
                        className={cn(
                          'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                          isSelected
                            ? 'border-indigo-400 bg-indigo-500 text-white'
                            : 'border-white/[0.15] bg-transparent'
                        )}
                      >
                        {isSelected && <Check className="h-3 w-3" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Goal */}
          <div className="space-y-1.5">
            <label
              htmlFor="new-run-goal"
              className="block text-xs font-medium text-slate-300"
            >
              Goal
            </label>
            <textarea
              id="new-run-goal"
              rows={3}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              disabled={submitting || repos.length === 0}
              placeholder="Add a README section explaining how to run tests"
              maxLength={2000}
              className="w-full rounded-xl border border-white/[0.1] bg-[#080b12]/90 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-400/60 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-50 resize-y min-h-[88px]"
            />
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>Clear, concrete goals produce cleaner staged edits.</span>
              <span className="tabular-nums">{goal.length}/2000</span>
            </div>
          </div>

          {/* Base branch */}
          <Input
            label="Base branch"
            value={baseBranch}
            onChange={(e) => setBaseBranch(e.target.value)}
            disabled={submitting || repos.length === 0}
            placeholder="main"
            hint="Used as the read reference. Target branch is staged locally."
          />

          <div className="flex items-start gap-2.5 rounded-xl border border-indigo-400/20 bg-indigo-500/[0.07] px-3.5 py-2.5 text-xs text-indigo-200/90">
            <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-indigo-400" />
            <span>
              Staging mode: all writes and deletions stay inside Workspace. Nothing is pushed to GitHub.
            </span>
          </div>

          {submitError && (
            <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-200">
              <p className="font-medium">{submitError.message}</p>
              {submitError.detail && (
                <p className="mt-1 font-mono text-[11px] text-red-300/90 break-words">
                  {submitError.detail}
                </p>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-1">
            <Button
              type="button"
              variant="ghost"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={submitting}
              disabled={!selectedRepo || !goal.trim() || loadingRepos}
            >
              <Play className="h-3.5 w-3.5" />
              Create run
            </Button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}

export function NewRunModal(props: NewRunModalProps) {
  return (
    <AnimatePresence>
      {props.open && (
        <NewRunModalContent
          initialGoal={props.initialGoal}
          onClose={props.onClose}
          onCreated={props.onCreated}
        />
      )}
    </AnimatePresence>
  );
}
