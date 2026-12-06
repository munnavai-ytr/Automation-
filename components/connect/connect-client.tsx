'use client';

import * as React from 'react';
import Image from 'next/image';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Database,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Github,
  Globe,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unplug,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  GlassCard,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/toast';
import type {
  ConnectedRepoRecord,
  GitHubConnectionSummary,
  RepoAccessMode,
} from '@/lib/types/database';
import { cn } from '@/lib/utils';
import { AddRepoModal } from './add-repo-modal';
import { BrowseFilesDrawer } from './browse-files-drawer';
import { ConfirmActionModal } from './confirm-action-modal';
import {
  ACCESS_MODE_OPTIONS,
  ConnectApiError,
  extractApiError,
  getTokenExpiryInfo,
} from './connect-helpers';
import { ConnectGitHubModal } from './connect-github-modal';

const COMING_LATER_ITEMS = [
  {
    name: 'Vercel',
    category: 'Deployments & preview URLs',
    icon: Cloud,
  },
  {
    name: 'Supabase',
    category: 'Projects & database tools',
    icon: Database,
  },
  {
    name: 'Netlify',
    category: 'Static builds & functions',
    icon: Layers,
  },
  {
    name: 'Sentry',
    category: 'Error tracking & alerts',
    icon: ShieldAlert,
  },
] as const;

function ConnectSkeleton() {
  return (
    <div className="space-y-6" aria-label="Loading connections">
      <GlassCard>
        <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Skeleton className="h-12 w-12 rounded-2xl" />
            <div className="space-y-2">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-4 w-56" />
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <Skeleton className="h-10 w-32 rounded-lg" />
            <Skeleton className="h-10 w-28 rounded-lg" />
          </div>
        </div>
      </GlassCard>

      <GlassCard>
        <div className="p-6 border-b border-white/[0.07] flex items-center justify-between gap-4">
          <div className="space-y-2">
            <Skeleton className="h-5 w-44" />
            <Skeleton className="h-4 w-64" />
          </div>
          <Skeleton className="h-10 w-36 rounded-lg" />
        </div>
        <div className="divide-y divide-white/[0.06]">
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-2">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-4 w-32" />
              </div>
              <div className="flex items-center gap-3">
                <Skeleton className="h-9 w-36 rounded-lg" />
                <Skeleton className="h-7 w-12 rounded-full" />
                <Skeleton className="h-9 w-28 rounded-lg" />
              </div>
            </div>
          ))}
        </div>
      </GlassCard>
    </div>
  );
}

export function ConnectClient() {
  const { toast } = useToast();
  const prefersReducedMotion = useReducedMotion();

  const [connection, setConnection] =
    React.useState<GitHubConnectionSummary | null>(null);
  const [repos, setRepos] = React.useState<ConnectedRepoRecord[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<{
    message: string;
    detail?: string;
  } | null>(null);

  const [connectModalOpen, setConnectModalOpen] = React.useState(false);
  const [addRepoOpen, setAddRepoOpen] = React.useState(false);
  const [browseRepo, setBrowseRepo] =
    React.useState<ConnectedRepoRecord | null>(null);

  const [testingConnection, setTestingConnection] = React.useState(false);
  const [disconnectConfirmOpen, setDisconnectConfirmOpen] =
    React.useState(false);
  const [disconnecting, setDisconnecting] = React.useState(false);

  const [removeRepoTarget, setRemoveRepoTarget] =
    React.useState<ConnectedRepoRecord | null>(null);
  const [removingRepo, setRemovingRepo] = React.useState(false);
  const [updatingRepoIds, setUpdatingRepoIds] = React.useState<Set<string>>(
    () => new Set()
  );

  const fetchInitialData = React.useCallback(async (signal?: AbortSignal) => {
    try {
      const [connRes, reposRes] = await Promise.all([
        fetch('/api/connections/github', {
          method: 'GET',
          cache: 'no-store',
          signal,
        }),
        fetch('/api/connected-repos', {
          method: 'GET',
          cache: 'no-store',
          signal,
        }),
      ]);

      const connPayload = await connRes.json().catch(() => null);
      if (!connRes.ok) {
        throw extractApiError(
          connPayload,
          'Failed to load GitHub connection.'
        );
      }

      const reposPayload = await reposRes.json().catch(() => null);
      if (!reposRes.ok) {
        throw extractApiError(
          reposPayload,
          'Failed to load connected repositories.'
        );
      }

      setConnection(connPayload as GitHubConnectionSummary);
      const list = Array.isArray((reposPayload as { repos?: unknown }).repos)
        ? ((reposPayload as { repos: ConnectedRepoRecord[] }).repos ?? [])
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
            err instanceof Error ? err.message : 'Unable to load connections.',
        });
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  const loadAll = React.useCallback(() => {
    setLoading(true);
    setLoadError(null);
    return fetchInitialData();
  }, [fetchInitialData]);

  React.useEffect(() => {
    const controller = new AbortController();
    async function init() {
      try {
        const [connRes, reposRes] = await Promise.all([
          fetch('/api/connections/github', {
            method: 'GET',
            cache: 'no-store',
            signal: controller.signal,
          }),
          fetch('/api/connected-repos', {
            method: 'GET',
            cache: 'no-store',
            signal: controller.signal,
          }),
        ]);

        const connPayload = await connRes.json().catch(() => null);
        if (!connRes.ok) {
          throw extractApiError(
            connPayload,
            'Failed to load GitHub connection.'
          );
        }

        const reposPayload = await reposRes.json().catch(() => null);
        if (!reposRes.ok) {
          throw extractApiError(
            reposPayload,
            'Failed to load connected repositories.'
          );
        }

        setConnection(connPayload as GitHubConnectionSummary);
        const list = Array.isArray((reposPayload as { repos?: unknown }).repos)
          ? ((reposPayload as { repos: ConnectedRepoRecord[] }).repos ?? [])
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
              err instanceof Error ? err.message : 'Unable to load connections.',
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

  async function handleTestConnection() {
    if (testingConnection) return;
    setTestingConnection(true);
    try {
      const response = await fetch('/api/connections/github/test', {
        method: 'POST',
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw extractApiError(payload, 'GitHub connection test failed.');
      }

      const result = payload as {
        ok: boolean;
        error?: string;
        connection: GitHubConnectionSummary;
      };
      setConnection(result.connection);

      if (result.ok) {
        toast({
          title: 'GitHub connection healthy',
          description: result.connection.login
            ? `Verified token for @${result.connection.login}.`
            : 'Token verified successfully.',
          variant: 'success',
        });
      } else {
        toast({
          title: 'GitHub token check failed',
          description: result.error || 'Please verify or replace your token.',
          variant: 'error',
        });
      }
    } catch (err) {
      toast({
        title: 'Connection test failed',
        description:
          err instanceof Error ? err.message : 'Unable to test GitHub token.',
        detail: err instanceof ConnectApiError ? err.detail : undefined,
        variant: 'error',
      });
    } finally {
      setTestingConnection(false);
    }
  }

  async function handleConfirmDisconnect() {
    if (disconnecting) return;
    setDisconnecting(true);
    try {
      const response = await fetch('/api/connections/github', {
        method: 'DELETE',
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw extractApiError(payload, 'Failed to disconnect GitHub.');
      }

      setConnection({
        connected: false,
        login: null,
        avatarUrl: null,
        status: null,
        tokenExpiresAt: null,
        lastCheckedAt: null,
        lastError: null,
        tokenHint: null,
      });
      setRepos([]);
      setDisconnectConfirmOpen(false);
      toast({
        title: 'GitHub disconnected',
        description:
          'Your token and connected repository links were removed.',
        variant: 'info',
      });
    } catch (err) {
      toast({
        title: 'Disconnect failed',
        description:
          err instanceof Error ? err.message : 'Unable to disconnect GitHub.',
        detail: err instanceof ConnectApiError ? err.detail : undefined,
        variant: 'error',
      });
    } finally {
      setDisconnecting(false);
    }
  }

  async function handleUpdateRepo(
    repo: ConnectedRepoRecord,
    updates: { access_mode?: RepoAccessMode; enabled?: boolean }
  ) {
    setUpdatingRepoIds((prev) => new Set(prev).add(repo.id));
    try {
      const response = await fetch(`/api/connected-repos/${repo.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw extractApiError(payload, 'Failed to update repository.');
      }

      const updated = (payload as { repo: ConnectedRepoRecord }).repo;
      setRepos((prev) => prev.map((r) => (r.id === repo.id ? updated : r)));

      if (updates.access_mode !== undefined) {
        const modeLabel =
          ACCESS_MODE_OPTIONS.find((m) => m.value === updated.access_mode)
            ?.label ?? updated.access_mode;
        toast({
          title: 'Access mode updated',
          description: `${updated.full_name} set to ${modeLabel}.`,
          variant: 'success',
        });
      } else if (updates.enabled !== undefined) {
        toast({
          title: updated.enabled ? 'Repository enabled' : 'Repository paused',
          description: updated.full_name,
          variant: 'info',
        });
      }
    } catch (err) {
      toast({
        title: 'Update failed',
        description:
          err instanceof Error ? err.message : 'Unable to update repository.',
        detail: err instanceof ConnectApiError ? err.detail : undefined,
        variant: 'error',
      });
    } finally {
      setUpdatingRepoIds((prev) => {
        const next = new Set(prev);
        next.delete(repo.id);
        return next;
      });
    }
  }

  async function handleConfirmRemoveRepo() {
    if (!removeRepoTarget || removingRepo) return;
    setRemovingRepo(true);
    try {
      const response = await fetch(
        `/api/connected-repos/${removeRepoTarget.id}`,
        {
          method: 'DELETE',
        }
      );
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw extractApiError(payload, 'Failed to remove repository.');
      }

      const removedName = removeRepoTarget.full_name;
      setRepos((prev) => prev.filter((r) => r.id !== removeRepoTarget.id));
      if (browseRepo?.id === removeRepoTarget.id) {
        setBrowseRepo(null);
      }
      setRemoveRepoTarget(null);
      toast({
        title: 'Repository removed',
        description: removedName,
        variant: 'info',
      });
    } catch (err) {
      toast({
        title: 'Remove failed',
        description:
          err instanceof Error ? err.message : 'Unable to remove repository.',
        detail: err instanceof ConnectApiError ? err.detail : undefined,
        variant: 'error',
      });
    } finally {
      setRemovingRepo(false);
    }
  }

  const expiryInfo = connection?.connected
    ? getTokenExpiryInfo(connection.tokenExpiresAt)
    : null;

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-[0.14em] text-indigo-400">
          External Integrations
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-slate-100">
          Connect
        </h1>
        <p className="text-sm text-slate-400 max-w-2xl leading-relaxed">
          Link your GitHub account with a scoped fine-grained token and control
          exactly which repositories and permissions your agents can use.
        </p>
      </div>

      {loading ? (
        <ConnectSkeleton />
      ) : loadError ? (
        <GlassCard>
          <CardContent className="p-8 text-center space-y-4">
            <AlertCircle className="mx-auto h-7 w-7 text-red-400" />
            <div className="space-y-1">
              <p className="text-base font-medium text-red-200">
                {loadError.message}
              </p>
              {loadError.detail && (
                <p className="text-xs font-mono text-red-300/80">
                  {loadError.detail}
                </p>
              )}
            </div>
            <Button variant="secondary" onClick={() => void loadAll()}>
              <RefreshCw className="h-4 w-4" />
              <span>Retry</span>
            </Button>
          </CardContent>
        </GlassCard>
      ) : (
        <motion.div
          initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{
            duration: prefersReducedMotion ? 0 : 0.2,
            ease: [0.16, 1, 0.3, 1],
          }}
          className="space-y-8"
        >
          {/* GitHub Connection Card */}
          <GlassCard>
            <CardHeader className="border-b border-white/[0.07]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start sm:items-center gap-4 min-w-0">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/[0.12] bg-gradient-to-b from-white/[0.08] to-white/[0.02] text-slate-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
                    <Github className="h-6 w-6" />
                  </div>

                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <CardTitle className="text-base sm:text-lg">
                        GitHub
                      </CardTitle>

                      {connection?.connected ? (
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
                            connection.status === 'active'
                              ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-300'
                              : 'border-red-500/35 bg-red-500/12 text-red-300'
                          )}
                        >
                          {connection.status === 'active' ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : (
                            <AlertCircle className="h-3 w-3" />
                          )}
                          <span>
                            {connection.status === 'active'
                              ? 'Connected'
                              : 'Check failed'}
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full border border-white/[0.09] bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-medium text-slate-400">
                          Not connected
                        </span>
                      )}

                      {expiryInfo && (
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
                            expiryInfo.tone === 'danger'
                              ? 'border-red-500/35 bg-red-500/12 text-red-200'
                              : expiryInfo.tone === 'warning'
                                ? 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                                : expiryInfo.tone === 'ok'
                                  ? 'border-white/[0.1] bg-white/[0.04] text-slate-300'
                                  : 'border-white/[0.08] bg-white/[0.03] text-slate-400'
                          )}
                        >
                          {(expiryInfo.tone === 'warning' ||
                            expiryInfo.tone === 'danger') && (
                            <AlertTriangle className="h-3 w-3" />
                          )}
                          <span>{expiryInfo.label}</span>
                        </span>
                      )}
                    </div>

                    <CardDescription className="text-xs">
                      {connection?.connected
                        ? 'Fine-grained Personal Access Token encrypted at rest.'
                        : 'Connect with a repository-scoped fine-grained Personal Access Token.'}
                    </CardDescription>
                  </div>
                </div>

                {/* Action buttons */}
                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  {connection?.connected ? (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void handleTestConnection()}
                        loading={testingConnection}
                        className="h-10"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Test connection</span>
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => setDisconnectConfirmOpen(true)}
                        disabled={testingConnection}
                        className="h-10"
                      >
                        <Unplug className="h-3.5 w-3.5" />
                        <span>Disconnect</span>
                      </Button>
                    </>
                  ) : (
                    <Button
                      onClick={() => setConnectModalOpen(true)}
                      className="w-full sm:w-auto"
                    >
                      <Github className="h-4 w-4" />
                      <span>Connect GitHub</span>
                    </Button>
                  )}
                </div>
              </div>
            </CardHeader>

            {connection?.connected && (
              <CardContent className="pt-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3.5">
                  <div className="flex items-center gap-3 min-w-0">
                    {connection.avatarUrl ? (
                      <Image
                        src={connection.avatarUrl}
                        alt={connection.login ?? 'GitHub avatar'}
                        width={40}
                        height={40}
                        referrerPolicy="no-referrer"
                        className="h-10 w-10 rounded-full border border-white/15 object-cover shrink-0"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-slate-200">
                        <Github className="h-5 w-5" />
                      </div>
                    )}

                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-100 truncate">
                        @{connection.login ?? 'github-user'}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        {connection.tokenHint && (
                          <span className="font-mono">
                            Token ••••{connection.tokenHint}
                          </span>
                        )}
                        {connection.lastCheckedAt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              Checked{' '}
                              {new Date(
                                connection.lastCheckedAt
                              ).toLocaleString(undefined, {
                                month: 'short',
                                day: 'numeric',
                                hour: 'numeric',
                                minute: '2-digit',
                              })}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setConnectModalOpen(true)}
                    className="self-start sm:self-center text-xs font-medium text-indigo-300 hover:text-indigo-200 transition-colors cursor-pointer"
                  >
                    Replace token
                  </button>
                </div>

                {connection.lastError && (
                  <div className="rounded-xl border border-red-500/30 bg-red-500/[0.08] px-4 py-3 flex items-start gap-2.5">
                    <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-medium text-red-200">
                        Last verification error
                      </p>
                      <p className="text-xs text-red-300/85 break-words">
                        {connection.lastError}
                      </p>
                    </div>
                  </div>
                )}
              </CardContent>
            )}
          </GlassCard>

          {/* Repositories Section */}
          <GlassCard>
            <CardHeader className="border-b border-white/[0.07]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <CardTitle className="text-base sm:text-lg flex items-center gap-2">
                    <FolderGit2 className="h-4.5 w-4.5 text-indigo-300" />
                    <span>Repositories</span>
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Select repositories to expose to AgentForge and govern how
                    agents may modify them.
                  </CardDescription>
                </div>

                <Button
                  size="sm"
                  onClick={() => {
                    if (!connection?.connected) {
                      setConnectModalOpen(true);
                      return;
                    }
                    setAddRepoOpen(true);
                  }}
                  disabled={!connection?.connected}
                  className="h-10 w-full sm:w-auto"
                >
                  <Plus className="h-4 w-4" />
                  <span>Add repository</span>
                </Button>
              </div>
            </CardHeader>

            <CardContent className="p-0">
              {!connection?.connected ? (
                <div className="p-8 sm:p-10 text-center space-y-3">
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.03] text-slate-400">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-slate-200">
                      Connect GitHub first
                    </p>
                    <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                      Once your GitHub token is verified, you can pick
                      repositories and inspect files directly from here.
                    </p>
                  </div>
                </div>
              ) : repos.length === 0 ? (
                <div className="p-8 sm:p-10 text-center space-y-4">
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-indigo-400/20 bg-indigo-500/10 text-indigo-300">
                    <FolderGit2 className="h-5 w-5" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-slate-200">
                      No repositories connected yet
                    </p>
                    <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                      Add one of your accessible repositories to configure its
                      access mode and browse files.
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setAddRepoOpen(true)}
                  >
                    <Plus className="h-4 w-4" />
                    <span>Add repository</span>
                  </Button>
                </div>
              ) : (
                <div className="divide-y divide-white/[0.06]">
                  {repos.map((repo) => {
                    const isUpdating = updatingRepoIds.has(repo.id);
                    return (
                      <div
                        key={repo.id}
                        className="p-4 sm:px-6 sm:py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors hover:bg-white/[0.015]"
                      >
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={cn(
                                'text-sm font-semibold truncate',
                                repo.enabled
                                  ? 'text-slate-100'
                                  : 'text-slate-400'
                              )}
                            >
                              {repo.full_name}
                            </span>
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium',
                                repo.is_private
                                  ? 'border-amber-400/25 bg-amber-500/10 text-amber-200'
                                  : 'border-white/[0.08] bg-white/[0.04] text-slate-300'
                              )}
                            >
                              {repo.is_private ? (
                                <Lock className="h-2.5 w-2.5" />
                              ) : (
                                <Globe className="h-2.5 w-2.5" />
                              )}
                              <span>
                                {repo.is_private ? 'Private' : 'Public'}
                              </span>
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 text-[10.5px] font-mono text-slate-400">
                              <GitBranch className="h-2.5 w-2.5" />
                              <span>{repo.default_branch}</span>
                            </span>
                            {!repo.enabled && (
                              <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 text-[10.5px] font-medium text-slate-400">
                                Paused
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 shrink-0">
                          <label
                            htmlFor={`access-mode-${repo.id}`}
                            className="sr-only"
                          >
                            Access mode for {repo.full_name}
                          </label>
                          <select
                            id={`access-mode-${repo.id}`}
                            value={repo.access_mode}
                            disabled={isUpdating}
                            onChange={(e) =>
                              void handleUpdateRepo(repo, {
                                access_mode: e.target.value as RepoAccessMode,
                              })
                            }
                            className="h-9 rounded-lg border border-white/[0.1] bg-[#080b12]/90 px-2.5 text-xs font-medium text-slate-200 focus:outline-none focus:border-indigo-400/60 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-50 cursor-pointer"
                          >
                            {ACCESS_MODE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>

                          <div className="flex items-center gap-2 px-1">
                            <Switch
                              checked={repo.enabled}
                              disabled={isUpdating}
                              aria-label={`Enable ${repo.full_name}`}
                              onCheckedChange={(checked) =>
                                void handleUpdateRepo(repo, {
                                  enabled: checked,
                                })
                              }
                            />
                          </div>

                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={!repo.enabled}
                            title={
                              repo.enabled
                                ? 'Browse repository files'
                                : 'Enable repository to browse files'
                            }
                            onClick={() => setBrowseRepo(repo)}
                          >
                            <FolderOpen className="h-3.5 w-3.5" />
                            <span>Browse files</span>
                          </Button>

                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={isUpdating}
                            onClick={() => setRemoveRepoTarget(repo)}
                            aria-label={`Remove ${repo.full_name}`}
                            className="text-slate-400 hover:text-red-300 hover:bg-red-500/10"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span className="sm:hidden lg:inline">Remove</span>
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </GlassCard>

          {/* Coming later muted row */}
          <section aria-labelledby="coming-later-heading" className="space-y-3">
            <div className="flex items-center justify-between">
              <h2
                id="coming-later-heading"
                className="text-xs font-medium uppercase tracking-[0.12em] text-slate-500"
              >
                Coming later
              </h2>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {COMING_LATER_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.name}
                    aria-disabled="true"
                    className="pointer-events-none select-none rounded-xl border border-white/[0.06] bg-[#0b101b]/45 p-3.5 opacity-65 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.03] text-slate-400">
                        <Icon className="h-4 w-4" />
                      </div>
                      <span className="rounded border border-white/[0.07] bg-white/[0.02] px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                        Soon
                      </span>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-slate-300">
                        {item.name}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate mt-0.5">
                        {item.category}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </motion.div>
      )}

      {/* Modals & Drawers */}
      <ConnectGitHubModal
        open={connectModalOpen}
        onClose={() => setConnectModalOpen(false)}
        onConnected={(summary) => setConnection(summary)}
        onOpenAddRepo={() => setAddRepoOpen(true)}
      />

      <AddRepoModal
        open={addRepoOpen}
        onClose={() => setAddRepoOpen(false)}
        onAdded={(repo) => setRepos((prev) => [repo, ...prev])}
      />

      <BrowseFilesDrawer
        repo={browseRepo}
        onClose={() => setBrowseRepo(null)}
      />

      <ConfirmActionModal
        open={disconnectConfirmOpen}
        title="Disconnect GitHub?"
        description="This removes your stored GitHub token and disconnects all linked repositories in AgentForge. You can reconnect anytime with a new token."
        confirmLabel="Disconnect GitHub"
        loading={disconnecting}
        onCancel={() => setDisconnectConfirmOpen(false)}
        onConfirm={() => void handleConfirmDisconnect()}
      />

      <ConfirmActionModal
        open={Boolean(removeRepoTarget)}
        title="Remove repository?"
        description={
          removeRepoTarget
            ? `Disconnect ${removeRepoTarget.full_name} from AgentForge? Your GitHub repository itself will not be affected.`
            : ''
        }
        confirmLabel="Remove repository"
        loading={removingRepo}
        onCancel={() => setRemoveRepoTarget(null)}
        onConfirm={() => void handleConfirmRemoveRepo()}
      />
    </div>
  );
}
