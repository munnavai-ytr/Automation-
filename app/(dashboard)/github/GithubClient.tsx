"use client";

import { useState, useEffect, useCallback } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Github, Loader2, Send, ExternalLink, Check, X } from "lucide-react";
import { timeAgo } from "@/lib/utils";
import type { GithubConnectionRow, GithubTaskRunRow } from "@/types/database";

interface Repo {
  id: number;
  full_name: string;
  private: boolean;
  default_branch: string;
  description: string | null;
}

export function GithubClient({
  initialConnection,
  initialRuns,
}: {
  initialConnection: GithubConnectionRow | null;
  initialRuns: GithubTaskRunRow[];
}) {
  const [connection] = useState(initialConnection);
  const [repos, setRepos] = useState<Repo[]>([]);
  const [selectedRepo, setSelectedRepo] = useState<string>("");
  const [instruction, setInstruction] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [runs, setRuns] = useState<GithubTaskRunRow[]>(initialRuns);
  const [actingOnId, setActingOnId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshRuns = useCallback(async () => {
    const res = await fetch("/api/github/task");
    const data = await res.json();
    if (res.ok) setRuns(data.runs);
  }, []);

  useEffect(() => {
    if (connection) {
      fetch("/api/github/repos")
        .then((r) => r.json())
        .then((data) => {
          if (data.repos) {
            setRepos(data.repos);
            if (data.repos[0]) setSelectedRepo(data.repos[0].full_name);
          }
        });
    }
  }, [connection]);

  async function handleSubmitTask() {
    if (!selectedRepo || !instruction.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const repo = repos.find((r) => r.full_name === selectedRepo);
      const res = await fetch("/api/github/task", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repoFullName: selectedRepo,
          branch: repo?.default_branch || "main",
          instruction,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setInstruction("");
      await refreshRuns();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to submit task");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApprove(id: string) {
    setActingOnId(id);
    try {
      const res = await fetch(`/api/github/task/${id}/approve`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await refreshRuns();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to commit");
    } finally {
      setActingOnId(null);
    }
  }

  async function handleCancel(id: string) {
    setActingOnId(id);
    try {
      await fetch(`/api/github/task/${id}/cancel`, { method: "POST" });
      await refreshRuns();
    } finally {
      setActingOnId(null);
    }
  }

  if (!connection) {
    return (
      <div>
        <PageHeader title="GitHub" description="Connect GitHub to let your agent work on repos." />
        <div className="p-8">
          <div className="card p-10 text-center max-w-md mx-auto">
            <Github size={32} className="mx-auto text-text-muted mb-3" />
            <h3 className="font-medium text-text-primary mb-1">Connect GitHub</h3>
            <p className="text-sm text-text-muted mb-5">
              Grant repo access so your agent can read files, propose changes,
              and commit to a review branch.
            </p>
            <a href="/api/github/connect" className="btn-primary inline-flex">
              <Github size={16} /> Connect GitHub
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="GitHub"
        description={`Connected as @${connection.github_username}`}
        action={
          <span className="badge-success">
            <Github size={13} /> Connected
          </span>
        }
      />

      <div className="p-8 space-y-6 max-w-4xl">
        {/* New task */}
        <div className="card p-5">
          <h3 className="text-sm font-medium text-text-primary mb-3">
            Give your agent a task
          </h3>
          <div className="space-y-3">
            <select
              value={selectedRepo}
              onChange={(e) => setSelectedRepo(e.target.value)}
              className="input-base"
            >
              {repos.length === 0 && <option>Loading repos...</option>}
              {repos.map((r) => (
                <option key={r.id} value={r.full_name}>
                  {r.full_name} {r.private ? "(private)" : ""}
                </option>
              ))}
            </select>
            <textarea
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder='e.g. "Add a dark mode toggle to the settings page" or "Fix the typo in the README"'
              rows={3}
              className="input-base resize-none"
            />
            <div className="flex items-center justify-between">
              <p className="text-xs text-text-muted">
                The agent will propose changes on a new branch. Nothing is
                committed until you approve it below.
              </p>
              <button
                onClick={handleSubmitTask}
                disabled={submitting || !instruction.trim()}
                className="btn-primary"
              >
                {submitting ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <Send size={15} />
                )}
                Run task
              </button>
            </div>
            {error && (
              <div className="text-xs rounded-lg px-3 py-2 bg-danger/10 text-danger border border-danger/20">
                {error}
              </div>
            )}
          </div>
        </div>

        {/* Task runs */}
        <div>
          <h3 className="text-sm font-medium text-text-primary mb-3">Task runs</h3>
          <div className="space-y-3">
            {runs.length === 0 && (
              <p className="text-sm text-text-muted py-6 text-center">
                No tasks yet. Give your agent something to do above.
              </p>
            )}
            {runs.map((run) => (
              <div key={run.id} className="card p-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-text-primary">{run.instruction}</p>
                    <p className="text-xs text-text-muted mt-1">
                      {run.repo_full_name} · {timeAgo(run.created_at)}
                    </p>
                  </div>
                  <StatusBadge status={run.status} />
                </div>

                {run.file_changes?.length > 0 && (
                  <div className="mt-3 space-y-1">
                    {run.file_changes.map((fc, i) => (
                      <div
                        key={i}
                        className="flex items-center gap-2 text-xs bg-bg-overlay rounded-lg px-3 py-1.5"
                      >
                        <span
                          className={
                            fc.action === "create"
                              ? "text-success"
                              : fc.action === "delete"
                              ? "text-danger"
                              : "text-warning"
                          }
                        >
                          {fc.action}
                        </span>
                        <span className="font-mono text-text-secondary truncate">
                          {fc.path}
                        </span>
                        <span className="text-text-muted truncate ml-auto">
                          {fc.diff_summary}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {run.error && (
                  <p className="text-xs text-danger mt-2">{run.error}</p>
                )}

                {run.status === "awaiting_approval" && (
                  <div className="flex gap-2 mt-3">
                    <button
                      onClick={() => handleApprove(run.id)}
                      disabled={actingOnId === run.id}
                      className="btn-primary text-xs px-3 py-1.5"
                    >
                      <Check size={13} /> Approve & commit
                    </button>
                    <button
                      onClick={() => handleCancel(run.id)}
                      disabled={actingOnId === run.id}
                      className="btn-secondary text-xs px-3 py-1.5"
                    >
                      <X size={13} /> Discard
                    </button>
                  </div>
                )}

                {run.status === "completed" && run.branch_name && (
                  <a
                    href={`https://github.com/${run.repo_full_name}/compare/${run.base_branch || "main"}...${run.branch_name}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs text-accent hover:text-accent-hover mt-3"
                  >
                    View branch & open PR <ExternalLink size={12} />
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    pending: "badge-muted",
    running: "badge-muted",
    awaiting_approval: "badge-warning",
    completed: "badge-success",
    failed: "badge-danger",
    cancelled: "badge-muted",
  };
  return <span className={map[status] ?? "badge-muted"}>{status.replace("_", " ")}</span>;
}
