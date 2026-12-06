'use client';

import { useEffect, useState, type FormEvent } from 'react';
import dynamic from 'next/dynamic';
import {
  GitBranch,
  Loader2,
  AlertCircle,
  Search,
  Sparkles,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import type {
  GithubRepoItem,
  GithubTaskRunRow,
  PublicGithubConnection,
} from '@/types/database';

const LazyDiffReviewPanel = dynamic(() => import('./DiffReviewPanel'), {
  ssr: false,
});

interface GithubClientProps {
  initialConnection: PublicGithubConnection | null;
  initialRepos: GithubRepoItem[];
  initialTasks: GithubTaskRunRow[];
}

export default function GithubClient({
  initialConnection,
  initialRepos,
  initialTasks,
}: GithubClientProps) {
  const [connection, setConnection] = useState<PublicGithubConnection | null>(
    initialConnection
  );
  const [repos, setRepos] = useState<GithubRepoItem[]>(initialRepos);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [repoSearch, setRepoSearch] = useState('');
  const [selectedRepo, setSelectedRepo] = useState<string>(
    initialRepos[0]?.full_name ?? ''
  );
  const [instruction, setInstruction] = useState('');
  const [planning, setPlanning] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [tasks, setTasks] = useState<GithubTaskRunRow[]>(initialTasks);
  const [activeTask, setActiveTask] = useState<GithubTaskRunRow | null>(
    initialTasks.find((t) => t.status === 'awaiting_review') ?? initialTasks[0] ?? null
  );
  const [connectingOAuth, setConnectingOAuth] = useState(false);
  const [popupFallbackUrl, setPopupFallbackUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadConnectionAndRepos() {
    setLoadingRepos(true);
    setError(null);
    try {
      const connRes = await fetch('/api/github/connection');
      if (connRes.ok) {
        const connData = (await connRes.json()) as {
          connection: PublicGithubConnection | null;
        };
        setConnection(connData.connection);
        if (!connData.connection) {
          setRepos([]);
          return;
        }
      }

      const reposRes = await fetch('/api/github/repos');
      const reposData = (await reposRes.json()) as {
        repos?: GithubRepoItem[];
        error?: string;
      };
      if (!reposRes.ok) {
        setError(reposData.error ?? 'Failed to fetch repositories');
        return;
      }
      const list = reposData.repos ?? [];
      setRepos(list);
      if (list.length > 0 && !selectedRepo) {
        setSelectedRepo(list[0].full_name);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load GitHub repositories');
    } finally {
      setLoadingRepos(false);
    }
  }

  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      const origin = event.origin;
      if (!origin.endsWith('.run.app') && !origin.includes('localhost') && origin !== window.location.origin) {
        return;
      }
      if (event.data?.type === 'GITHUB_OAUTH_SUCCESS') {
        setConnectingOAuth(false);
        setPopupFallbackUrl(null);
        void loadConnectionAndRepos();
      } else if (event.data?.type === 'GITHUB_OAUTH_ERROR') {
        setConnectingOAuth(false);
        setError(event.data.error ?? 'GitHub OAuth connection failed');
      }
    }

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleConnectGithub() {
    setConnectingOAuth(true);
    setError(null);
    setPopupFallbackUrl(null);
    try {
      const res = await fetch('/api/github/oauth/url');
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        setError(data.error ?? 'Could not initialize GitHub OAuth');
        setConnectingOAuth(false);
        return;
      }

      const popup = window.open(data.url, 'github_oauth', 'width=620,height=720');
      if (!popup) {
        setPopupFallbackUrl(data.url);
        setConnectingOAuth(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OAuth initialization failed');
      setConnectingOAuth(false);
    }
  }

  async function handlePlanTask(e: FormEvent) {
    e.preventDefault();
    if (!selectedRepo || !instruction.trim() || planning) return;

    setPlanning(true);
    setError(null);

    try {
      const res = await fetch('/api/github/tasks/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repoFullName: selectedRepo,
          instruction: instruction.trim(),
        }),
      });
      const data = (await res.json()) as { task?: GithubTaskRunRow; error?: string };
      if (!res.ok || !data.task) {
        setError(data.error ?? 'Failed to generate repository change plan');
        return;
      }

      setActiveTask(data.task);
      setTasks((prev) => [data.task!, ...prev]);
      setInstruction('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Planning request failed');
    } finally {
      setPlanning(false);
    }
  }

  async function handleApproveCommit() {
    if (!activeTask || committing) return;
    setCommitting(true);
    setError(null);

    try {
      const res = await fetch(`/api/github/tasks/${activeTask.id}/commit`, {
        method: 'POST',
      });
      const data = (await res.json()) as { task?: GithubTaskRunRow; error?: string };
      if (!res.ok || !data.task) {
        setError(data.error ?? 'Commit failed');
        return;
      }
      setActiveTask(data.task);
      setTasks((prev) => prev.map((t) => (t.id === data.task!.id ? data.task! : t)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Commit request failed');
    } finally {
      setCommitting(false);
    }
  }

  async function handleDiscard() {
    if (!activeTask || discarding) return;
    setDiscarding(true);
    setError(null);

    try {
      const res = await fetch(`/api/github/tasks/${activeTask.id}/discard`, {
        method: 'POST',
      });
      const data = (await res.json()) as { task?: GithubTaskRunRow; error?: string };
      if (!res.ok || !data.task) {
        setError(data.error ?? 'Discard failed');
        return;
      }
      setActiveTask(data.task);
      setTasks((prev) => prev.map((t) => (t.id === data.task!.id ? data.task! : t)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Discard request failed');
    } finally {
      setDiscarding(false);
    }
  }

  const filteredRepos = repos.filter((r) =>
    r.full_name.toLowerCase().includes(repoSearch.trim().toLowerCase())
  );
  const currentRepoObj = repos.find((r) => r.full_name === selectedRepo);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            GitHub Repository Agent
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Inspects your repo&apos;s default branch, drafts full file updates through failover AI, and waits for your approval before committing to a new branch.
          </p>
        </div>

        {connection && (
          <div className="flex items-center gap-3 text-xs text-slate-300">
            <span>Connected as @{connection.github_username}</span>
            <button
              type="button"
              onClick={() => void loadConnectionAndRepos()}
              disabled={loadingRepos}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#121521] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.06]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingRepos ? 'animate-spin' : ''}`} />
              <span>Refresh Repos</span>
            </button>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200 whitespace-pre-wrap"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}

      {!connection ? (
        <div className="rounded-2xl border border-white/[0.08] bg-[#121521] p-8 text-center sm:p-10">
          <GitBranch className="mx-auto h-9 w-9 text-[#9D91F8]" />
          <h2 className="mt-3 text-lg font-semibold text-white">
            Connect Your GitHub Account
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-400">
            Authorize Automation via GitHub OAuth. Your access token is encrypted with AES-256-GCM and stored securely in your private Vault.
          </p>
          <div className="mt-6 flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={handleConnectGithub}
              disabled={connectingOAuth}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#6C5CE7] px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-[#6C5CE7]/25 hover:bg-[#7D6FF0] disabled:opacity-60"
            >
              {connectingOAuth ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <GitBranch className="h-4 w-4" />
              )}
              <span>{connectingOAuth ? 'Waiting for GitHub...' : 'Connect GitHub OAuth'}</span>
            </button>

            {popupFallbackUrl && (
              <a
                href={popupFallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-medium text-[#9D91F8] underline"
              >
                <span>Popup blocked? Click here to authorize GitHub</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Task Composer */}
          <form
            onSubmit={handlePlanTask}
            className="rounded-2xl border border-white/[0.08] bg-[#121521] p-5 sm:p-6 space-y-4"
          >
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label
                  htmlFor="repo-search"
                  className="mb-1.5 block text-sm font-medium text-slate-300"
                >
                  Filter Repositories
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    id="repo-search"
                    type="text"
                    value={repoSearch}
                    onChange={(e) => setRepoSearch(e.target.value)}
                    placeholder="Search owner/repo..."
                    className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0D14] pl-10 pr-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#6C5CE7] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="repo-select"
                  className="mb-1.5 block text-sm font-medium text-slate-300"
                >
                  Target Repository
                </label>
                <select
                  id="repo-select"
                  value={selectedRepo}
                  onChange={(e) => setSelectedRepo(e.target.value)}
                  disabled={loadingRepos}
                  className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0D14] px-3.5 py-2.5 text-sm text-white focus:border-[#6C5CE7] focus:outline-none"
                >
                  {filteredRepos.length === 0 ? (
                    <option value="">
                      {loadingRepos ? 'Loading repositories...' : 'No matching repositories'}
                    </option>
                  ) : (
                    filteredRepos.map((repo) => (
                      <option key={repo.id} value={repo.full_name}>
                        {repo.full_name} ({repo.default_branch}
                        {repo.private ? ' · private' : ''})
                      </option>
                    ))
                  )}
                </select>
                {currentRepoObj && (
                  <p className="mt-1.5 text-xs text-slate-400">
                    Resolved default branch:{' '}
                    <code className="font-mono text-slate-200">
                      {currentRepoObj.default_branch}
                    </code>
                  </p>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="repo-instruction"
                className="mb-1.5 block text-sm font-medium text-slate-300"
              >
                Plain-English Change Instruction
              </label>
              <textarea
                id="repo-instruction"
                rows={3}
                required
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                placeholder="e.g. Add a dark mode toggle to the settings page and persist preference in localStorage"
                className="w-full rounded-xl border border-white/10 bg-[#0B0D14] p-3.5 text-base text-white placeholder:text-slate-500 focus:border-[#6C5CE7] focus:outline-none sm:text-sm"
              />
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-slate-400">
                Nothing is committed until you review the file list and click Approve.
              </p>
              <button
                type="submit"
                disabled={planning || !selectedRepo || !instruction.trim()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#6C5CE7] px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#6C5CE7]/20 hover:bg-[#7D6FF0] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {planning ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                <span>{planning ? 'Reading Repo & Planning...' : 'Plan & Draft Changes'}</span>
              </button>
            </div>
          </form>

          {/* Active Task Review Screen */}
          {activeTask && (
            <LazyDiffReviewPanel
              task={activeTask}
              committing={committing}
              discarding={discarding}
              onApproveCommit={handleApproveCommit}
              onDiscard={handleDiscard}
            />
          )}

          {/* Task Run History */}
          {tasks.length > 0 && (
            <section className="rounded-2xl border border-white/[0.08] bg-[#121521] p-5 sm:p-6">
              <h2 className="text-base font-semibold text-white border-b border-white/[0.06] pb-3">
                Task History
              </h2>
              <div className="divide-y divide-white/[0.06]">
                {tasks.map((t) => (
                  <div
                    key={t.id}
                    className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <button
                      type="button"
                      onClick={() => setActiveTask(t)}
                      className="min-w-0 flex-1 text-left py-1"
                    >
                      <p className="truncate text-sm font-medium text-white hover:text-[#9D91F8]">
                        {t.instruction}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        <span>{t.repo_full_name}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono">{t.base_branch}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="capitalize">{t.status.replace('_', ' ')}</span>
                      </p>
                    </button>

                    {t.compare_url && (
                      <a
                        href={t.compare_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 text-xs font-medium text-[#9D91F8] hover:underline"
                      >
                        <span>Compare / PR</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
