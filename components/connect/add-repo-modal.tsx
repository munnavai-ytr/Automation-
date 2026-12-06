'use client';

import * as React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  Check,
  GitBranch,
  Globe,
  Lock,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import type {
  ConnectedRepoRecord,
  GitHubRepoOption,
  RepoAccessMode,
} from '@/lib/types/database';
import { cn } from '@/lib/utils';
import {
  ACCESS_MODE_OPTIONS,
  ConnectApiError,
  extractApiError,
} from './connect-helpers';

export interface AddRepoModalProps {
  open: boolean;
  onClose: () => void;
  onAdded: (repo: ConnectedRepoRecord) => void;
}

function AddRepoModalContent({
  onClose,
  onAdded,
}: Omit<AddRepoModalProps, 'open'>) {
  const { toast } = useToast();
  const prefersReducedMotion = useReducedMotion();

  const [repos, setRepos] = React.useState<GitHubRepoOption[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<{
    message: string;
    detail?: string;
  } | null>(null);

  const [search, setSearch] = React.useState('');
  const [selectedFullName, setSelectedFullName] = React.useState<string | null>(
    null
  );
  const [accessMode, setAccessMode] =
    React.useState<RepoAccessMode>('branch_pr');
  const [submitting, setSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<{
    message: string;
    detail?: string;
  } | null>(null);

  const loadRepos = React.useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch('/api/github/repos', {
        method: 'GET',
        cache: 'no-store',
        signal,
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw extractApiError(payload, 'Failed to load GitHub repositories.');
      }
      const list = Array.isArray((payload as { repos?: unknown }).repos)
        ? ((payload as { repos: GitHubRepoOption[] }).repos ?? [])
        : [];
      setRepos(list);
      setLoadError(null);
    } catch (err) {
      if (signal?.aborted) return;
      if (err instanceof ConnectApiError) {
        setLoadError({ message: err.message, detail: err.detail });
      } else {
        setLoadError({
          message:
            err instanceof Error
              ? err.message
              : 'Unable to fetch GitHub repositories.',
        });
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    async function init() {
      try {
        const response = await fetch('/api/github/repos', {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          throw extractApiError(payload, 'Failed to load GitHub repositories.');
        }
        const list = Array.isArray((payload as { repos?: unknown }).repos)
          ? ((payload as { repos: GitHubRepoOption[] }).repos ?? [])
          : [];
        setRepos(list);
        setLoadError(null);
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof ConnectApiError) {
          setLoadError({ message: err.message, detail: err.detail });
        } else {
          setLoadError({
            message:
              err instanceof Error
                ? err.message
                : 'Unable to fetch GitHub repositories.',
          });
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }
    void init();
    return () => controller.abort();
  }, []);

  const fetchRepos = React.useCallback(() => {
    setLoading(true);
    setLoadError(null);
    return loadRepos();
  }, [loadRepos]);

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [submitting, onClose]);

  const query = search.trim().toLowerCase();
  const filteredRepos = repos.filter((r) =>
    r.full_name.toLowerCase().includes(query)
  );

  async function handleConnectRepo() {
    if (!selectedFullName || submitting) return;
    setSubmitting(true);
    setSubmitError(null);

    try {
      const response = await fetch('/api/connected-repos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: selectedFullName,
          access_mode: accessMode,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw extractApiError(payload, 'Failed to add repository.');
      }

      const created = (payload as { repo: ConnectedRepoRecord }).repo;
      onAdded(created);
      toast({
        title: 'Repository connected',
        description: `${created.full_name} added (${ACCESS_MODE_OPTIONS.find((m) => m.value === created.access_mode)?.label ?? created.access_mode}).`,
        variant: 'success',
      });
      onClose();
    } catch (err) {
      if (err instanceof ConnectApiError) {
        setSubmitError({ message: err.message, detail: err.detail });
      } else {
        setSubmitError({
          message:
            err instanceof Error ? err.message : 'Unable to add repository.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-repo-modal-title"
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
                : { opacity: 0, y: 20, scale: 0.98 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 14, scale: 0.98 }
            }
            transition={{
              duration: prefersReducedMotion ? 0 : 0.2,
              ease: [0.16, 1, 0.3, 1],
            }}
            className="relative z-10 flex w-full max-w-2xl max-h-[calc(100dvh-1.5rem)] flex-col overflow-y-auto overscroll-contain rounded-t-2xl sm:rounded-2xl border border-white/[0.1] bg-[#0d121d]/96 backdrop-blur-2xl shadow-[0_24px_64px_-16px_rgba(0,0,0,0.88)]"
          >
            {/* Header */}
            <div className="shrink-0 flex items-center justify-between gap-4 border-b border-white/[0.07] px-6 py-4">
              <div>
                <h2
                  id="add-repo-modal-title"
                  className="font-display text-base font-semibold text-slate-100"
                >
                  Add GitHub Repository
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Choose an accessible repository and set its agent permission
                  mode.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                aria-label="Close modal"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-6 space-y-5">
              {/* Search bar */}
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search repositories (owner/name)..."
                    className="pl-10"
                    disabled={loading}
                  />
                </div>
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => void fetchRepos()}
                  disabled={loading}
                  aria-label="Refresh repository list"
                  className="h-11 px-3"
                >
                  <RefreshCw
                    className={cn('h-4 w-4', loading && 'animate-spin')}
                  />
                </Button>
              </div>

              {/* Repo Picker List */}
              <div className="rounded-xl border border-white/[0.08] bg-[#080b12]/70 overflow-hidden">
                {loading ? (
                  <div className="p-3 space-y-2" aria-label="Loading repositories">
                    {[0, 1, 2, 3].map((idx) => (
                      <Skeleton key={idx} className="h-14 w-full rounded-xl" />
                    ))}
                  </div>
                ) : loadError ? (
                  <div className="p-6 text-center space-y-3">
                    <AlertCircle className="mx-auto h-6 w-6 text-red-400" />
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-red-200">
                        {loadError.message}
                      </p>
                      {loadError.detail && (
                        <p className="text-xs font-mono text-red-300/80">
                          {loadError.detail}
                        </p>
                      )}
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void fetchRepos()}
                    >
                      Retry
                    </Button>
                  </div>
                ) : filteredRepos.length === 0 ? (
                  <div className="p-8 text-center space-y-1.5">
                    <p className="text-sm font-medium text-slate-300">
                      {repos.length === 0
                        ? 'No accessible repositories found'
                        : 'No matching repositories'}
                    </p>
                    <p className="text-xs text-slate-500">
                      {repos.length === 0
                        ? 'Make sure your GitHub token grants access to at least one repository.'
                        : 'Try clearing or adjusting your search query.'}
                    </p>
                  </div>
                ) : (
                  <div className="max-h-60 overflow-y-auto divide-y divide-white/[0.06]">
                    {filteredRepos.map((repo) => {
                      const isSelected = selectedFullName === repo.full_name;
                      return (
                        <button
                          key={repo.full_name}
                          type="button"
                          disabled={repo.already_connected}
                          onClick={() => {
                            setSelectedFullName(repo.full_name);
                            setSubmitError(null);
                          }}
                          className={cn(
                            'flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors',
                            repo.already_connected
                              ? 'opacity-55 cursor-not-allowed bg-white/[0.01]'
                              : isSelected
                                ? 'bg-indigo-500/[0.14] cursor-pointer'
                                : 'hover:bg-white/[0.04] cursor-pointer'
                          )}
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-sm font-medium text-slate-100">
                                {repo.full_name}
                              </span>
                              <span
                                className={cn(
                                  'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium',
                                  repo.private
                                    ? 'border-amber-400/25 bg-amber-500/10 text-amber-200'
                                    : 'border-white/[0.08] bg-white/[0.04] text-slate-300'
                                )}
                              >
                                {repo.private ? (
                                  <Lock className="h-2.5 w-2.5" />
                                ) : (
                                  <Globe className="h-2.5 w-2.5" />
                                )}
                                <span>
                                  {repo.private ? 'Private' : 'Public'}
                                </span>
                              </span>
                              <span
                                className={cn(
                                  'inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium',
                                  repo.permissions.push
                                    ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300'
                                    : 'border-white/[0.08] bg-white/[0.04] text-slate-400'
                                )}
                              >
                                {repo.permissions.push ? 'Write' : 'Read-only'}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                              <GitBranch className="h-3 w-3" />
                              <span className="font-mono">
                                {repo.default_branch}
                              </span>
                            </div>
                          </div>

                          <div className="shrink-0">
                            {repo.already_connected ? (
                              <span className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-slate-400">
                                <Check className="h-3 w-3 text-emerald-400" />
                                <span>Connected</span>
                              </span>
                            ) : isSelected ? (
                              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-500 text-white">
                                <Check className="h-3.5 w-3.5" />
                              </span>
                            ) : (
                              <span className="flex h-6 w-6 items-center justify-center rounded-full border border-white/[0.15]" />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Access Mode Selector */}
              <div className="space-y-2.5">
                <p className="text-sm font-medium text-slate-200">
                  Agent access mode
                </p>
                <div className="grid grid-cols-1 gap-2">
                  {ACCESS_MODE_OPTIONS.map((option) => {
                    const active = accessMode === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setAccessMode(option.value)}
                        className={cn(
                          'flex items-start gap-3 rounded-xl border p-3.5 text-left transition-all cursor-pointer',
                          active
                            ? 'border-indigo-400/45 bg-indigo-500/[0.12]'
                            : 'border-white/[0.08] bg-white/[0.02] hover:border-white/[0.14] hover:bg-white/[0.04]'
                        )}
                      >
                        <span
                          className={cn(
                            'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                            active
                              ? 'border-indigo-400 bg-indigo-500'
                              : 'border-white/25'
                          )}
                        >
                          {active && (
                            <span className="h-1.5 w-1.5 rounded-full bg-white" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-slate-100">
                              {option.label}
                            </span>
                            {option.recommended && (
                              <span className="rounded-md border border-indigo-400/30 bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium text-indigo-200">
                                Recommended
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-400 leading-relaxed">
                            {option.description}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {submitError && (
                <div className="rounded-xl border border-red-500/35 bg-red-500/[0.08] p-3.5 flex items-start gap-2.5">
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
                  <div className="min-w-0 space-y-1">
                    <p className="text-xs font-medium text-red-200">
                      {submitError.message}
                    </p>
                    {submitError.detail && (
                      <p className="text-[11px] font-mono text-red-300/85 break-words">
                        {submitError.detail}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="shrink-0 flex items-center justify-end gap-3 border-t border-white/[0.07] px-6 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <Button variant="ghost" onClick={onClose} disabled={submitting}>
                Cancel
              </Button>
              <Button
                onClick={() => void handleConnectRepo()}
                loading={submitting}
                disabled={!selectedFullName}
              >
                <Plus className="h-4 w-4" />
                <span>Add repository</span>
              </Button>
            </div>
          </motion.div>
        </div>
  );
}

export function AddRepoModal({ open, onClose, onAdded }: AddRepoModalProps) {
  return (
    <AnimatePresence>
      {open && <AddRepoModalContent onClose={onClose} onAdded={onAdded} />}
    </AnimatePresence>
  );
}
