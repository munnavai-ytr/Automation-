"use client";

import { useState, useEffect, useCallback } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { AddKeyModal } from "@/components/keys/AddKeyModal";
import { KeyCard } from "@/components/keys/KeyCard";
import { Plus, Loader2, PlayCircle } from "lucide-react";
import type { ApiKeyRow } from "@/types/database";

export function KeysClient({ initialKeys }: { initialKeys: ApiKeyRow[] }) {
  const [keys, setKeys] = useState<ApiKeyRow[]>(initialKeys);
  const [showAddModal, setShowAddModal] = useState(false);
  const [testingAll, setTestingAll] = useState(false);
  const [testingKeyId, setTestingKeyId] = useState<string | null>(null);
  const [lastTestSummary, setLastTestSummary] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/keys");
    const data = await res.json();
    if (res.ok) setKeys(data.keys);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function handleTestAll() {
    setTestingAll(true);
    setLastTestSummary(null);
    try {
      const res = await fetch("/api/keys/test", { method: "POST" });
      const data = await res.json();
      if (res.ok) {
        const totalModels = data.results.reduce(
          (sum: number, r: { modelResults: unknown[] }) => sum + r.modelResults.length,
          0
        );
        const failedModels = data.results.reduce(
          (sum: number, r: { modelResults: { ok: boolean }[] }) =>
            sum + r.modelResults.filter((m) => !m.ok).length,
          0
        );
        setLastTestSummary(
          failedModels === 0
            ? `All ${totalModels} model checks passed.`
            : `${failedModels} of ${totalModels} model checks failed — see details below.`
        );
        await refresh();
      }
    } finally {
      setTestingAll(false);
    }
  }

  async function handleTestOne(keyId: string) {
    setTestingKeyId(keyId);
    try {
      await fetch("/api/keys/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keyId }),
      });
      await refresh();
    } finally {
      setTestingKeyId(null);
    }
  }

  async function handleToggleActive(keyId: string, active: boolean) {
    await fetch(`/api/keys/${keyId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_active: active }),
    });
    await refresh();
  }

  return (
    <div>
      <PageHeader
        title="API Keys"
        description="Manage multiple AI provider keys. Keys auto-failover during tasks — one failing never stops the work."
        action={
          <div className="flex gap-2">
            <button
              onClick={handleTestAll}
              disabled={testingAll || keys.length === 0}
              className="btn-secondary"
            >
              {testingAll ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <PlayCircle size={15} />
              )}
              Test All
            </button>
            <button onClick={() => setShowAddModal(true)} className="btn-primary">
              <Plus size={15} />
              Add Key
            </button>
          </div>
        }
      />

      <div className="p-8">
        {lastTestSummary && (
          <div className="mb-4 text-sm rounded-xl px-4 py-3 bg-bg-overlay border border-border-subtle text-text-secondary">
            {lastTestSummary}
          </div>
        )}

        {keys.length === 0 ? (
          <div className="card p-10 text-center">
            <p className="text-text-secondary mb-1">No API keys yet</p>
            <p className="text-sm text-text-muted mb-4">
              Add a key from Gemini, DeepSeek, OpenRouter, or another provider
              to get started.
            </p>
            <button
              onClick={() => setShowAddModal(true)}
              className="btn-primary inline-flex"
            >
              <Plus size={15} />
              Add your first key
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {keys.map((key) => (
              <KeyCard
                key={key.id}
                keyRow={key}
                testing={testingKeyId === key.id}
                onDeleted={refresh}
                onToggleActive={(active) => handleToggleActive(key.id, active)}
                onTestOne={() => handleTestOne(key.id)}
              />
            ))}
          </div>
        )}
      </div>

      {showAddModal && (
        <AddKeyModal onClose={() => setShowAddModal(false)} onCreated={refresh} />
      )}
    </div>
  );
}
