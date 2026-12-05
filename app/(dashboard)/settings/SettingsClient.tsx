"use client";

import { useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PROVIDER_LABELS } from "@/lib/ai/providers";
import { GripVertical, Check } from "lucide-react";
import type { AgentConfigRow, Provider, GithubConnectionRow } from "@/types/database";

export function SettingsClient({
  initialConfig,
  githubConnection,
}: {
  initialConfig: AgentConfigRow;
  githubConnection: GithubConnectionRow | null;
}) {
  const [config, setConfig] = useState(initialConfig);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);

  async function saveConfig(patch: Partial<AgentConfigRow>) {
    setSaving(true);
    const next = { ...config, ...patch };
    setConfig(next);
    try {
      await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 1500);
    } finally {
      setSaving(false);
    }
  }

  function moveProvider(index: number, direction: -1 | 1) {
    const order = [...config.preferred_provider_order];
    const target = index + direction;
    if (target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target], order[index]];
    saveConfig({ preferred_provider_order: order });
  }

  async function handleDisconnectGithub() {
    if (!confirm("Disconnect GitHub? Your agent will lose repo access.")) return;
    await fetch("/api/github/repos", { method: "DELETE" });
    window.location.reload();
  }

  return (
    <div>
      <PageHeader
        title="Settings"
        description="Control how your agents run."
        action={
          savedFlash ? (
            <span className="text-xs text-success flex items-center gap-1.5">
              <Check size={13} /> Saved
            </span>
          ) : undefined
        }
      />

      <div className="p-8 space-y-6 max-w-2xl">
        <div className="card p-5">
          <h3 className="text-sm font-medium text-text-primary mb-1">
            Concurrent agents
          </h3>
          <p className="text-xs text-text-muted mb-4">
            How many tasks can run at the same time across your keys.
          </p>
          <div className="flex items-center gap-4">
            <input
              type="range"
              min={1}
              max={20}
              value={config.max_concurrent_agents}
              onChange={(e) =>
                saveConfig({ max_concurrent_agents: Number(e.target.value) })
              }
              className="flex-1 accent-accent"
            />
            <span className="text-sm font-mono text-text-primary w-8 text-right">
              {config.max_concurrent_agents}
            </span>
          </div>
        </div>

        <div className="card p-5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-medium text-text-primary">
                Auto-failover
              </h3>
              <p className="text-xs text-text-muted mt-1">
                Automatically switch to the next key/model if one fails,
                without stopping the task.
              </p>
            </div>
            <button
              onClick={() => saveConfig({ failover_enabled: !config.failover_enabled })}
              className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                config.failover_enabled ? "bg-accent" : "bg-bg-overlay border border-border-subtle"
              }`}
            >
              <span
                className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
                  config.failover_enabled ? "translate-x-5" : "translate-x-0.5"
                }`}
              />
            </button>
          </div>
        </div>

        <div className="card p-5">
          <h3 className="text-sm font-medium text-text-primary mb-1">
            Provider priority order
          </h3>
          <p className="text-xs text-text-muted mb-4">
            When multiple providers are available, try them in this order.
          </p>
          <div className="space-y-1.5">
            {config.preferred_provider_order.map((provider, i) => (
              <div
                key={provider}
                className="flex items-center gap-3 px-3 py-2.5 bg-bg-overlay rounded-xl"
              >
                <GripVertical size={14} className="text-text-muted" />
                <span className="text-xs font-mono text-text-muted w-5">{i + 1}</span>
                <span className="text-sm text-text-primary flex-1">
                  {PROVIDER_LABELS[provider as Provider] ?? provider}
                </span>
                <button
                  onClick={() => moveProvider(i, -1)}
                  disabled={i === 0}
                  className="text-text-muted hover:text-text-primary disabled:opacity-30 px-1.5"
                >
                  ↑
                </button>
                <button
                  onClick={() => moveProvider(i, 1)}
                  disabled={i === config.preferred_provider_order.length - 1}
                  className="text-text-muted hover:text-text-primary disabled:opacity-30 px-1.5"
                >
                  ↓
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="card p-5">
          <h3 className="text-sm font-medium text-text-primary mb-1">
            GitHub connection
          </h3>
          {githubConnection ? (
            <div className="flex items-center justify-between mt-3">
              <p className="text-sm text-text-secondary">
                Connected as @{githubConnection.github_username}
              </p>
              <button onClick={handleDisconnectGithub} className="btn-danger text-xs px-3 py-1.5">
                Disconnect
              </button>
            </div>
          ) : (
            <p className="text-sm text-text-muted mt-2">Not connected.</p>
          )}
        </div>
      </div>
    </div>
  );
}
