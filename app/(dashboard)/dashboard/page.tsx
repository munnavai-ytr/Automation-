import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/layout/PageHeader";
import { StatusDot } from "@/components/ui/StatusDot";
import Link from "next/link";
import { KeyRound, MessagesSquare, Github, ArrowRight } from "lucide-react";
import type { ApiKeyRow, GithubTaskRunRow } from "@/types/database";

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [{ data: keys }, { data: githubConn }, { data: recentRuns }] =
    await Promise.all([
      supabase.from("api_keys").select("*").eq("user_id", user!.id),
      supabase
        .from("github_connections")
        .select("*")
        .eq("user_id", user!.id)
        .maybeSingle(),
      supabase
        .from("github_task_runs")
        .select("*")
        .eq("user_id", user!.id)
        .order("created_at", { ascending: false })
        .limit(5),
    ]);

  const typedKeys = (keys ?? []) as ApiKeyRow[];
  const activeKeys = typedKeys.filter((k) => k.is_active);
  const workingKeys = typedKeys.filter((k) => k.last_test_status === "ok");
  const erroredKeys = typedKeys.filter((k) => k.last_test_status === "error");
  const typedRuns = (recentRuns ?? []) as GithubTaskRunRow[];

  return (
    <div>
      <PageHeader
        title="Overview"
        description="Your automation control center at a glance."
      />

      <div className="p-8 space-y-6">
        {/* Stat cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="card p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-text-muted uppercase tracking-wide">
                API Keys
              </span>
              <KeyRound size={16} className="text-text-muted" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-semibold text-text-primary">
                {activeKeys.length}
              </span>
              <span className="text-xs text-text-muted">active</span>
            </div>
            <div className="flex items-center gap-3 mt-3 text-xs">
              <span className="flex items-center gap-1.5 text-success">
                <StatusDot status="ok" /> {workingKeys.length} working
              </span>
              {erroredKeys.length > 0 && (
                <span className="flex items-center gap-1.5 text-danger">
                  <StatusDot status="error" /> {erroredKeys.length} failing
                </span>
              )}
            </div>
          </div>

          <div className="card p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-text-muted uppercase tracking-wide">
                GitHub
              </span>
              <Github size={16} className="text-text-muted" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-semibold text-text-primary">
                {githubConn ? "Connected" : "Not connected"}
              </span>
            </div>
            <p className="text-xs text-text-muted mt-3">
              {githubConn
                ? `as @${githubConn.github_username}`
                : "Connect to let your agent work on repos"}
            </p>
          </div>

          <div className="card p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-text-muted uppercase tracking-wide">
                Recent Runs
              </span>
              <MessagesSquare size={16} className="text-text-muted" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-semibold text-text-primary">
                {typedRuns.length}
              </span>
              <span className="text-xs text-text-muted">this session</span>
            </div>
          </div>
        </div>

        {/* Quick actions */}
        {typedKeys.length === 0 && (
          <div className="card p-6 border-accent/20 bg-accent/5">
            <h3 className="font-medium text-text-primary mb-1">
              Get started: add your first API key
            </h3>
            <p className="text-sm text-text-secondary mb-4">
              Add a Gemini, DeepSeek, or OpenRouter key to start chatting with
              your agent and automating GitHub tasks.
            </p>
            <Link href="/keys" className="btn-primary inline-flex">
              Add API Key <ArrowRight size={15} />
            </Link>
          </div>
        )}

        {/* Recent GitHub runs */}
        <div className="card">
          <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between">
            <h3 className="text-sm font-medium text-text-primary">
              Recent GitHub task runs
            </h3>
            <Link
              href="/github"
              className="text-xs text-accent hover:text-accent-hover"
            >
              View all
            </Link>
          </div>
          {typedRuns.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-text-muted">
              No task runs yet. Connect GitHub and give your agent a task.
            </div>
          ) : (
            <div className="divide-y divide-border-subtle">
              {typedRuns.map((run) => (
                <div
                  key={run.id}
                  className="px-5 py-3.5 flex items-center justify-between"
                >
                  <div className="min-w-0">
                    <p className="text-sm text-text-primary truncate">
                      {run.instruction}
                    </p>
                    <p className="text-xs text-text-muted mt-0.5">
                      {run.repo_full_name}
                    </p>
                  </div>
                  <span
                    className={
                      run.status === "completed"
                        ? "badge-success"
                        : run.status === "failed"
                        ? "badge-danger"
                        : "badge-muted"
                    }
                  >
                    {run.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
