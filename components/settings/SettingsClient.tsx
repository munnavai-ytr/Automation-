'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  ArrowUp,
  ArrowDown,
  Save,
  Loader2,
  CheckCircle2,
  AlertCircle,
  GitBranch,
  Unlink,
} from 'lucide-react';
import { PROVIDERS } from '@/lib/ai/providers';
import type {
  AgentConfigRow,
  ProviderId,
  PublicGithubConnection,
} from '@/types/database';

interface SettingsClientProps {
  initialConfig: AgentConfigRow;
  initialGithubConnection: PublicGithubConnection | null;
}

export default function SettingsClient({
  initialConfig,
  initialGithubConnection,
}: SettingsClientProps) {
  const [concurrentLimit, setConcurrentLimit] = useState(
    initialConfig.concurrent_limit
  );
  const [autoFailover, setAutoFailover] = useState(initialConfig.auto_failover);
  const [providerPriority, setProviderPriority] = useState<ProviderId[]>(
    initialConfig.provider_priority
  );
  const [systemPrompt, setSystemPrompt] = useState(initialConfig.system_prompt);
  const [githubConn, setGithubConn] = useState<PublicGithubConnection | null>(
    initialGithubConnection
  );
  const [saving, setSaving] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function moveProvider(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= providerPriority.length) return;
    setProviderPriority((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(targetIndex, 0, item);
      return copy;
    });
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedNotice(null);

    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          concurrent_limit: concurrentLimit,
          auto_failover: autoFailover,
          provider_priority: providerPriority,
          system_prompt: systemPrompt.trim(),
        }),
      });
      const data = (await res.json()) as {
        config?: AgentConfigRow;
        error?: string;
      };
      if (!res.ok || !data.config) {
        setError(data.error ?? 'Failed to save settings');
        return;
      }
      setSavedNotice('Settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  async function handleDisconnectGithub() {
    setDisconnecting(true);
    setError(null);
    try {
      const res = await fetch('/api/github/connection', { method: 'DELETE' });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setError(data.error ?? 'Failed to disconnect GitHub');
        return;
      }
      setGithubConn(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Disconnect failed');
    } finally {
      setDisconnecting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
          Orchestrator Settings
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Control concurrency limits, silent failover behavior, provider priority order, and GitHub access.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}

      {savedNotice && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-200"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{savedNotice}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* Concurrency & Failover */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#121521] p-5 sm:p-6 space-y-6">
          <div>
            <div className="flex items-center justify-between gap-4">
              <label
                htmlFor="concurrent-limit"
                className="text-sm font-semibold text-white"
              >
                Concurrent Agent Limit
              </label>
              <span className="font-mono text-sm font-semibold text-[#9D91F8] tabular-nums">
                {concurrentLimit} {concurrentLimit === 1 ? 'agent' : 'agents'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Caps parallel requests during Vault testing and GitHub file operations (1–20).
            </p>
            <input
              id="concurrent-limit"
              type="range"
              min={1}
              max={20}
              value={concurrentLimit}
              onChange={(e) => setConcurrentLimit(Number(e.target.value))}
              className="mt-4 h-2 w-full cursor-pointer accent-[#6C5CE7]"
            />
            <div className="mt-1 flex justify-between text-[11px] text-slate-500 tabular-nums">
              <span>1</span>
              <span>10</span>
              <span>20</span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 border-t border-white/[0.06] pt-5">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white">Auto-Failover</p>
              <p className="mt-0.5 text-xs text-slate-400">
                Silently switch to the next healthy key or provider on quota, rate-limit, auth, or server errors.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoFailover}
              aria-label="Toggle auto-failover"
              onClick={() => setAutoFailover((prev) => !prev)}
              className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                autoFailover
                  ? 'border-[#6C5CE7] bg-[#6C5CE7]'
                  : 'border-white/15 bg-[#0B0D14]'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                  autoFailover ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </section>

        {/* Reorderable Provider Priority */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#121521] p-5 sm:p-6">
          <h2 className="text-sm font-semibold text-white">Provider Priority Order</h2>
          <p className="mt-1 text-xs text-slate-400">
            When multiple providers have active keys, the orchestrator tries them from top to bottom.
          </p>

          <ul className="mt-4 divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#0B0D14]">
            {providerPriority.map((providerId, index) => {
              const meta = PROVIDERS[providerId];
              return (
                <li
                  key={providerId}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="w-6 text-xs font-mono text-slate-500 tabular-nums">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-white">
                        {meta?.name ?? providerId}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {meta?.quotaBadge}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => moveProvider(index, -1)}
                      disabled={index === 0}
                      aria-label={`Move ${meta?.name ?? providerId} up`}
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/[0.08] bg-[#121521] text-slate-300 hover:bg-white/[0.06] disabled:opacity-30"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveProvider(index, 1)}
                      disabled={index === providerPriority.length - 1}
                      aria-label={`Move ${meta?.name ?? providerId} down`}
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/[0.08] bg-[#121521] text-slate-300 hover:bg-white/[0.06] disabled:opacity-30"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        {/* System Prompt */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#121521] p-5 sm:p-6">
          <label
            htmlFor="agent-system-prompt"
            className="block text-sm font-semibold text-white"
          >
            Default Agent System Prompt
          </label>
          <p className="mt-1 text-xs text-slate-400">
            Applied to Agent Chat sessions across all fallback providers.
          </p>
          <textarea
            id="agent-system-prompt"
            rows={3}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            className="mt-3 w-full rounded-xl border border-white/10 bg-[#0B0D14] p-3.5 text-sm text-white focus:border-[#6C5CE7] focus:outline-none"
          />
        </section>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#6C5CE7] px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-[#6C5CE7]/25 hover:bg-[#7D6FF0] disabled:opacity-60 sm:w-auto"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            <span>{saving ? 'Saving...' : 'Save Settings'}</span>
          </button>
        </div>
      </form>

      {/* GitHub Connection Status */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#121521] p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <GitBranch className="mt-0.5 h-5 w-5 shrink-0 text-[#9D91F8]" />
            <div>
              <h2 className="text-sm font-semibold text-white">GitHub Connection</h2>
              <p className="mt-0.5 text-xs text-slate-400">
                {githubConn
                  ? `Connected as @${githubConn.github_username} (OAuth token encrypted)`
                  : 'No GitHub account connected.'}
              </p>
            </div>
          </div>

          {githubConn ? (
            <button
              type="button"
              onClick={handleDisconnectGithub}
              disabled={disconnecting}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/20 disabled:opacity-50"
            >
              {disconnecting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Unlink className="h-4 w-4" />
              )}
              <span>Disconnect GitHub</span>
            </button>
          ) : (
            <Link
              href="/github"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#0B0D14] px-4 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.06]"
            >
              <span>Connect in GitHub Agent</span>
            </Link>
          )}
        </div>
      </section>
    </div>
  );
}
