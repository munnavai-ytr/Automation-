import Link from 'next/link';
import {
  ArrowRight,
  GitBranch,
  KeyRound,
  MessageSquare,
  Settings,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import { ERROR_TYPE_LABELS, PROVIDERS } from '@/lib/ai/providers';
import { getOrCreateAgentConfig } from '@/lib/ai/orchestrator';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return null;
  }

  const [config, keysRes, sessionsRes, tasksRes, logsRes, githubRes] = await Promise.all([
    getOrCreateAgentConfig(supabase, user.id),
    supabase
      .from('api_keys')
      .select(
        'id, label, provider, selected_models, model_status, is_active, updated_at'
      )
      .eq('user_id', user.id),
    supabase
      .from('chat_sessions')
      .select('id, title, updated_at')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false })
      .limit(5),
    supabase
      .from('github_task_runs')
      .select('id, repo_full_name, base_branch, target_branch, instruction, status, compare_url, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(5),
    supabase
      .from('key_failover_log')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(6),
    supabase
      .from('github_connections')
      .select('github_username, updated_at')
      .eq('user_id', user.id)
      .maybeSingle(),
  ]);

  const keys = keysRes.data ?? [];
  const activeKeys = keys.filter((k) => k.is_active);
  let totalModels = 0;
  let healthyModels = 0;
  let brokenModels = 0;

  for (const k of activeKeys) {
    for (const model of k.selected_models) {
      totalModels += 1;
      const st = k.model_status?.[model]?.status;
      if (st === 'ok') healthyModels += 1;
      if (st === 'error') brokenModels += 1;
    }
  }

  const sessions = sessionsRes.data ?? [];
  const tasks = tasksRes.data ?? [];
  const logs = logsRes.data ?? [];
  const githubConn = githubRes.data;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8 space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Control Center
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Multi-provider AI orchestration, encrypted vault health, and repository automation.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Link
            href="/chat"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#6C5CE7] px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#6C5CE7]/20 transition-colors hover:bg-[#7D6FF0]"
          >
            <MessageSquare className="h-4 w-4" />
            <span>Open Agent Chat</span>
          </Link>
          <Link
            href="/vault"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/10 bg-[#121521] px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:bg-white/[0.05]"
          >
            <KeyRound className="h-4 w-4 text-[#9D91F8]" />
            <span>Manage Vault</span>
          </Link>
        </div>
      </div>

      {/* Key Metrics Grid */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-white/[0.08] bg-[#121521] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Active Vault Keys</span>
            <KeyRound className="h-4 w-4 text-[#9D91F8]" />
          </div>
          <p className="mt-3 text-2xl font-semibold text-white tabular-nums">
            {activeKeys.length}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            {totalModels} models · {healthyModels} verified · {brokenModels} failing
          </p>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-[#121521] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Failover Engine</span>
            <Settings className="h-4 w-4 text-[#9D91F8]" />
          </div>
          <p className="mt-3 text-2xl font-semibold text-white">
            {config.auto_failover ? 'Enabled' : 'Manual'}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            Max {config.concurrent_limit} concurrent · {config.provider_priority.length} providers ranked
          </p>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-[#121521] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>GitHub Integration</span>
            <GitBranch className="h-4 w-4 text-[#9D91F8]" />
          </div>
          <p className="mt-3 truncate text-2xl font-semibold text-white">
            {githubConn ? `@${githubConn.github_username}` : 'Not connected'}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            {tasks.length} recent task runs
          </p>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-[#121521] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Chat Conversations</span>
            <MessageSquare className="h-4 w-4 text-[#9D91F8]" />
          </div>
          <p className="mt-3 text-2xl font-semibold text-white tabular-nums">
            {sessions.length}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Server-side failover active
          </p>
        </div>
      </section>

      {/* Two-Column Activity Sections */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Recent GitHub Automation Runs */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#121521] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-4 border-b border-white/[0.06] pb-4">
            <h2 className="text-base font-semibold text-white">Recent GitHub Runs</h2>
            <Link
              href="/github"
              className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-medium text-[#9D91F8] hover:text-white transition-colors"
            >
              <span>Open GitHub Agent</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {tasks.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm text-slate-400">No repository tasks run yet.</p>
              <Link
                href="/github"
                className="mt-3 inline-flex min-h-[44px] items-center rounded-xl border border-white/10 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.04]"
              >
                Start a Repo Task
              </Link>
            </div>
          ) : (
            <ul className="divide-y divide-white/[0.06]">
              {tasks.map((task) => (
                <li key={task.id} className="py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-white">
                        {task.instruction}
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        <span>{task.repo_full_name}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono">{task.base_branch}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="capitalize">{task.status.replace('_', ' ')}</span>
                      </p>
                    </div>
                    {task.compare_url && (
                      <a
                        href={task.compare_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 text-xs font-medium text-[#9D91F8] hover:underline py-1"
                      >
                        Compare
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Failover & Key Event Log */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#121521] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-4 border-b border-white/[0.06] pb-4">
            <h2 className="text-base font-semibold text-white">Failover Event Log</h2>
            <Link
              href="/vault"
              className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-medium text-[#9D91F8] hover:text-white transition-colors"
            >
              <span>Inspect Keys</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {logs.length === 0 ? (
            <div className="py-10 text-center">
              <CheckCircle2 className="mx-auto h-6 w-6 text-emerald-400/80" />
              <p className="mt-2 text-sm text-slate-400">
                No key failures logged yet.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-white/[0.06]">
              {logs.map((entry) => (
                <li key={entry.id} className="py-3.5">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-200">
                        {PROVIDERS[entry.provider]?.shortName ?? entry.provider} ·{' '}
                        <span className="font-mono text-xs">{entry.model}</span>
                      </p>
                      <p className="mt-0.5 text-xs text-slate-400 line-clamp-2">
                        {ERROR_TYPE_LABELS[entry.error_type] ?? entry.error_type} —{' '}
                        {entry.error_message}
                      </p>
                      {entry.switched_to_model && (
                        <p className="mt-1 text-xs text-emerald-400">
                          Switched to{' '}
                          {PROVIDERS[entry.switched_to_provider ?? 'custom']?.shortName ??
                            entry.switched_to_provider}{' '}
                          ({entry.switched_to_model})
                        </p>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
