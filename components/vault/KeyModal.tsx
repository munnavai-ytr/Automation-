'use client';

import { useState, type FormEvent } from 'react';
import { X, Plus, Loader2, Check } from 'lucide-react';
import { PROVIDER_LIST, PROVIDERS } from '@/lib/ai/providers';
import type { ProviderId, PublicApiKey } from '@/types/database';

interface KeyModalProps {
  existingKey: PublicApiKey | null;
  onClose: () => void;
  onSaved: (key: PublicApiKey, isEdit: boolean) => void;
}

export default function KeyModal({ existingKey, onClose, onSaved }: KeyModalProps) {
  const isEdit = Boolean(existingKey);
  const [provider, setProvider] = useState<ProviderId>(
    existingKey?.provider ?? 'gemini'
  );
  const [label, setLabel] = useState(existingKey?.label ?? '');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState(existingKey?.base_url ?? '');
  const [selectedModels, setSelectedModels] = useState<string[]>(
    existingKey?.selected_models ?? [PROVIDERS.gemini.defaultModels[0]]
  );
  const [customModelInput, setCustomModelInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const providerMeta = PROVIDERS[provider];

  function handleProviderChange(nextProvider: ProviderId) {
    setProvider(nextProvider);
    if (!isEdit) {
      setSelectedModels([PROVIDERS[nextProvider].defaultModels[0]]);
      setBaseUrl(
        PROVIDERS[nextProvider].requiresBaseUrl
          ? ''
          : ''
      );
    }
  }

  function toggleModel(model: string) {
    setSelectedModels((prev) =>
      prev.includes(model) ? prev.filter((m) => m !== model) : [...prev, model]
    );
  }

  function handleAddCustomModel() {
    const trimmed = customModelInput.trim();
    if (!trimmed) return;
    if (!selectedModels.includes(trimmed)) {
      setSelectedModels((prev) => [...prev, trimmed]);
    }
    setCustomModelInput('');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (selectedModels.length === 0) {
      setError('Select or add at least one model.');
      return;
    }

    setSaving(true);
    try {
      const endpoint = isEdit ? `/api/vault/${existingKey!.id}` : '/api/vault';
      const method = isEdit ? 'PATCH' : 'POST';
      const payload: Record<string, unknown> = {
        label: label.trim(),
        selectedModels,
        baseUrl: baseUrl.trim() || null,
      };
      if (!isEdit) {
        payload.provider = provider;
        payload.apiKey = apiKey.trim();
      } else if (apiKey.trim()) {
        payload.apiKey = apiKey.trim();
      }

      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { key?: PublicApiKey; error?: string };

      if (!res.ok || !data.key) {
        setError(data.error ?? 'Failed to save API key');
        return;
      }

      onSaved(data.key, isEdit);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setSaving(false);
    }
  }

  const allDisplayedModels = Array.from(
    new Set([...providerMeta.defaultModels, ...selectedModels])
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="key-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-white/[0.1] bg-[#121521] p-5 shadow-2xl sm:rounded-2xl sm:p-6">
        <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] pb-4">
          <h2 id="key-modal-title" className="text-lg font-semibold text-white">
            {isEdit ? 'Edit Vault Key' : 'Add API Key to Vault'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-400 hover:bg-white/[0.06] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="vault-provider"
              className="mb-1.5 block text-sm font-medium text-slate-300"
            >
              Provider
            </label>
            <select
              id="vault-provider"
              disabled={isEdit}
              value={provider}
              onChange={(e) => handleProviderChange(e.target.value as ProviderId)}
              className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0D14] px-3.5 py-2.5 text-sm text-white focus:border-[#6C5CE7] focus:outline-none disabled:opacity-60"
            >
              {PROVIDER_LIST.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-xs text-slate-400">
              {providerMeta.quotaBadge}
            </p>
          </div>

          <div>
            <label
              htmlFor="vault-label"
              className="mb-1.5 block text-sm font-medium text-slate-300"
            >
              Key Label
            </label>
            <input
              id="vault-label"
              type="text"
              required
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={`e.g. Primary ${providerMeta.shortName} Key`}
              className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0D14] px-3.5 py-2.5 text-base text-white placeholder:text-slate-500 focus:border-[#6C5CE7] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="vault-secret"
              className="mb-1.5 block text-sm font-medium text-slate-300"
            >
              {isEdit ? 'Rotate API Key (leave blank to keep existing)' : 'API Key'}
            </label>
            <input
              id="vault-secret"
              type="password"
              required={!isEdit}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={
                isEdit ? existingKey?.key_hint : providerMeta.placeholderKey
              }
              autoComplete="off"
              className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0D14] px-3.5 py-2.5 font-mono text-sm text-white placeholder:text-slate-500 focus:border-[#6C5CE7] focus:outline-none"
            />
            <p className="mt-1.5 text-xs text-slate-400">
              Encrypted server-side with AES-256-GCM before storage. Never returned to the browser.
            </p>
          </div>

          {(providerMeta.requiresBaseUrl || baseUrl) && (
            <div>
              <label
                htmlFor="vault-baseurl"
                className="mb-1.5 block text-sm font-medium text-slate-300"
              >
                OpenAI-Compatible Base URL
              </label>
              <input
                id="vault-baseurl"
                type="url"
                required={providerMeta.requiresBaseUrl}
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.example.com/v1"
                className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0D14] px-3.5 py-2.5 font-mono text-sm text-white placeholder:text-slate-500 focus:border-[#6C5CE7] focus:outline-none"
              />
            </div>
          )}

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium text-slate-300">
                Selected Models ({selectedModels.length})
              </span>
              {providerMeta.sharedQuota && (
                <span className="text-xs text-[#9D91F8]">
                  Shared quota, add multiple freely
                </span>
              )}
            </div>
            <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#0B0D14] p-3">
              {allDisplayedModels.map((model) => {
                const checked = selectedModels.includes(model);
                return (
                  <button
                    key={model}
                    type="button"
                    onClick={() => toggleModel(model)}
                    className={`flex min-h-[44px] w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                      checked
                        ? 'bg-[#6C5CE7]/15 text-white border border-[#6C5CE7]/30'
                        : 'text-slate-400 hover:bg-white/[0.04] border border-transparent'
                    }`}
                  >
                    <span className="truncate font-mono text-xs sm:text-sm">
                      {model}
                    </span>
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                        checked
                          ? 'border-[#6C5CE7] bg-[#6C5CE7] text-white'
                          : 'border-white/20'
                      }`}
                    >
                      {checked && <Check className="h-3.5 w-3.5" />}
                    </span>
                  </button>
                );
              })}

              <div className="flex gap-2 pt-2">
                <input
                  type="text"
                  value={customModelInput}
                  onChange={(e) => setCustomModelInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomModel();
                    }
                  }}
                  placeholder="Add custom model ID..."
                  className="min-h-[44px] flex-1 rounded-lg border border-white/10 bg-[#121521] px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 focus:border-[#6C5CE7] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddCustomModel}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-white/10 bg-[#181C2C] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.08]"
                >
                  <Plus className="h-4 w-4" />
                  <span>Add</span>
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-white/10 px-4 py-2.5 text-sm font-medium text-slate-300 hover:bg-white/[0.05]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#6C5CE7] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#7D6FF0] disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{isEdit ? 'Save Changes' : 'Encrypt & Store Key'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
