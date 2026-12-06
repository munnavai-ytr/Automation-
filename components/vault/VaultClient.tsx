'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import {
  Plus,
  Play,
  Trash2,
  Pencil,
  CheckCircle2,
  AlertCircle,
  Clock,
  Loader2,
  Power,
  KeyRound,
} from 'lucide-react';
import { ERROR_TYPE_LABELS, PROVIDERS } from '@/lib/ai/providers';
import type { PublicApiKey } from '@/types/database';
import type { KeyTestSummary } from '@/app/api/vault/test-all/route';

const LazyKeyModal = dynamic(() => import('./KeyModal'), {
  ssr: false,
});

interface VaultClientProps {
  initialKeys: PublicApiKey[];
}

export default function VaultClient({ initialKeys }: VaultClientProps) {
  const [keys, setKeys] = useState<PublicApiKey[]>(initialKeys);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingKey, setEditingKey] = useState<PublicApiKey | null>(null);
  const [testingAll, setTestingAll] = useState(false);
  const [testingKeyId, setTestingKeyId] = useState<string | null>(null);
  const [summaries, setSummaries] = useState<KeyTestSummary[] | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  async function refreshKeys() {
    const res = await fetch('/api/vault');
    if (res.ok) {
      const data = (await res.json()) as { keys: PublicApiKey[] };
      setKeys(data.keys);
    }
  }

  async function handleTestAll() {
    setTestingAll(true);
    setBannerError(null);
    setSummaries(null);

    try {
      const res = await fetch('/api/vault/test-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ includeInactive: false }),
      });
      const data = (await res.json()) as {
        summaries?: KeyTestSummary[];
        error?: string;
      };
      if (!res.ok) {
        setBannerError(data.error ?? 'Failed to test keys');
        return;
      }
      setSummaries(data.summaries ?? []);
      await refreshKeys();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Test request failed');
    } finally {
      setTestingAll(false);
    }
  }

  async function handleTestSingleKey(keyId: string) {
    setTestingKeyId(keyId);
    setBannerError(null);
    try {
      const res = await fetch(`/api/vault/${keyId}/test`, { method: 'POST' });
      const data = (await res.json()) as { key?: PublicApiKey; error?: string };
      if (!res.ok || !data.key) {
        setBannerError(data.error ?? 'Failed to test key');
        return;
      }
      setKeys((prev) => prev.map((k) => (k.id === keyId ? data.key! : k)));
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Test failed');
    } finally {
      setTestingKeyId(null);
    }
  }

  async function handleToggleActive(key: PublicApiKey) {
    const res = await fetch(`/api/vault/${key.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: !key.is_active }),
    });
    if (res.ok) {
      const data = (await res.json()) as { key: PublicApiKey };
      setKeys((prev) => prev.map((k) => (k.id === key.id ? data.key : k)));
    }
  }

  async function handleDelete(keyId: string) {
    const res = await fetch(`/api/vault/${keyId}`, { method: 'DELETE' });
    if (res.ok) {
      setKeys((prev) => prev.filter((k) => k.id !== keyId));
    }
  }

  const totalSelectedCombos = keys
    .filter((k) => k.is_active)
    .reduce((acc, k) => acc + k.selected_models.length, 0);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            API Key Vault
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Keys are encrypted with AES-256-GCM. Select multiple models per key and verify each one individually.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={handleTestAll}
            disabled={testingAll || totalSelectedCombos === 0}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#121521] px-4 py-2.5 text-sm font-medium text-slate-100 transition-colors hover:bg-white/[0.06] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {testingAll ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#9D91F8]" />
            ) : (
              <Play className="h-4 w-4 text-[#9D91F8]" />
            )}
            <span>{testingAll ? 'Testing All Models...' : `Test All (${totalSelectedCombos})`}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingKey(null);
              setModalOpen(true);
            }}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#6C5CE7] px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#6C5CE7]/20 transition-colors hover:bg-[#7D6FF0]"
          >
            <Plus className="h-4 w-4" />
            <span>Add API Key</span>
          </button>
        </div>
      </div>

      {bannerError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <span>{bannerError}</span>
        </div>
      )}

      {/* Test All Summary Report */}
      {summaries && (
        <section className="rounded-2xl border border-white/[0.08] bg-[#121521] p-5">
          <div className="flex items-center justify-between gap-4 border-b border-white/[0.06] pb-3">
            <h2 className="text-sm font-semibold text-white">
              Last Test Run Summary
            </h2>
            <button
              type="button"
              onClick={() => setSummaries(null)}
              className="text-xs text-slate-400 hover:text-white py-1"
            >
              Dismiss
            </button>
          </div>

          <div className="mt-3 space-y-3">
            {summaries.map((s) => (
              <div key={s.keyId} className="space-y-1.5">
                <p className="text-xs font-medium text-slate-300">
                  {s.label} · {PROVIDERS[s.provider]?.shortName ?? s.provider}
                </p>
                <div className="space-y-1">
                  {s.results.map((r) => (
                    <div
                      key={`${s.keyId}-${r.model}`}
                      className="flex flex-col gap-1 rounded-xl border border-white/[0.06] bg-[#0B0D14] px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {r.ok ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                        ) : (
                          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                        )}
                        <span className="truncate font-mono text-slate-200">
                          {r.model}
                        </span>
                      </div>
                      <div className="text-slate-400 sm:text-right">
                        {r.ok ? (
                          <span className="text-emerald-400 tabular-nums">
                            Passed · {r.latency_ms}ms
                          </span>
                        ) : (
                          <span className="text-red-300">
                            {ERROR_TYPE_LABELS[r.error_type ?? 'server_error']} — {r.error}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Keys List */}
      {keys.length === 0 ? (
        <div className="rounded-2xl border border-white/[0.08] bg-[#121521] p-10 text-center">
          <KeyRound className="mx-auto h-8 w-8 text-[#9D91F8]" />
          <h2 className="mt-3 text-base font-semibold text-white">
            Your Vault is empty
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-400">
            Add at least one AI provider key to power Agent Chat and GitHub Automation. Add backup keys across providers for silent failover.
          </p>
          <button
            type="button"
            onClick={() => {
              setEditingKey(null);
              setModalOpen(true);
            }}
            className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#6C5CE7] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#7D6FF0]"
          >
            <Plus className="h-4 w-4" />
            <span>Add Your First Key</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {keys.map((key) => {
            const meta = PROVIDERS[key.provider];
            const isTestingThis = testingKeyId === key.id;

            return (
              <article
                key={key.id}
                className={`rounded-2xl border bg-[#121521] p-5 transition-opacity ${
                  key.is_active ? 'border-white/[0.08]' : 'border-white/[0.04] opacity-65'
                }`}
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-white">
                        {key.label}
                      </h3>
                      <span className="font-mono text-xs text-slate-400">
                        {key.key_hint}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      <span>{meta?.name ?? key.provider}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{key.is_active ? 'Active' : 'Paused'}</span>
                      {meta?.sharedQuota && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="text-[#9D91F8]">
                            Shared quota, add multiple freely
                          </span>
                        </>
                      )}
                    </p>
                    {key.base_url && (
                      <p className="mt-1 truncate font-mono text-xs text-slate-500">
                        {key.base_url}
                      </p>
                    )}
                  </div>

                  {/* Action Buttons (44px touch targets) */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleTestSingleKey(key.id)}
                      disabled={isTestingThis}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#0B0D14] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.06] disabled:opacity-50"
                    >
                      {isTestingThis ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9D91F8]" />
                      ) : (
                        <Play className="h-3.5 w-3.5 text-[#9D91F8]" />
                      )}
                      <span>Test Key</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleActive(key)}
                      aria-label={key.is_active ? 'Pause key' : 'Activate key'}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/10 bg-[#0B0D14] px-3 text-xs font-medium text-slate-300 hover:bg-white/[0.06]"
                    >
                      <Power
                        className={`h-4 w-4 ${
                          key.is_active ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setEditingKey(key);
                        setModalOpen(true);
                      }}
                      aria-label="Edit key"
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/10 bg-[#0B0D14] text-slate-300 hover:bg-white/[0.06]"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDelete(key.id)}
                      aria-label="Delete key"
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/10 bg-[#0B0D14] text-slate-400 hover:border-red-500/40 hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Per-Model Status Breakdown */}
                <div className="mt-4 divide-y divide-white/[0.06] rounded-xl border border-white/[0.06] bg-[#0B0D14]">
                  {key.selected_models.map((model) => {
                    const st = key.model_status?.[model];
                    const status = st?.status ?? 'untested';
                    return (
                      <div
                        key={model}
                        className="flex flex-col gap-1.5 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {status === 'ok' && (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                          )}
                          {status === 'error' && (
                            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                          )}
                          {status === 'untested' && (
                            <Clock className="h-4 w-4 shrink-0 text-slate-500" />
                          )}
                          <span className="truncate font-mono text-xs text-slate-200 sm:text-sm">
                            {model}
                          </span>
                        </div>

                        <div className="text-xs sm:text-right">
                          {status === 'ok' && (
                            <span className="text-emerald-400 tabular-nums">
                              Nominal{st?.latency_ms ? ` · ${st.latency_ms}ms` : ''}
                            </span>
                          )}
                          {status === 'untested' && (
                            <span className="text-slate-500">Untested</span>
                          )}
                          {status === 'error' && (
                            <span className="text-red-300">
                              {ERROR_TYPE_LABELS[st?.error_type ?? 'server_error']}
                              {st?.error ? ` — ${st.error}` : ''}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <LazyKeyModal
          existingKey={editingKey}
          onClose={() => {
            setModalOpen(false);
            setEditingKey(null);
          }}
          onSaved={(savedKey, isEdit) => {
            if (isEdit) {
              setKeys((prev) => prev.map((k) => (k.id === savedKey.id ? savedKey : k)));
            } else {
              setKeys((prev) => [savedKey, ...prev]);
            }
            setModalOpen(false);
            setEditingKey(null);
          }}
        />
      )}
    </div>
  );
}
