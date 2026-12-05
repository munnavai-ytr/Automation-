"use client";

import { useState } from "react";
import { X, Eye, EyeOff } from "lucide-react";
import { PROVIDER_LABELS, PROVIDER_MODELS, SHARED_QUOTA_PROVIDERS } from "@/lib/ai/providers";
import type { Provider } from "@/types/database";

export function AddKeyModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: () => void;
}) {
  const [provider, setProvider] = useState<Provider>("gemini");
  const [label, setLabel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [selectedModels, setSelectedModels] = useState<string[]>([]);
  const [customModel, setCustomModel] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sharedQuota = SHARED_QUOTA_PROVIDERS.includes(provider);
  const availableModels = PROVIDER_MODELS[provider];

  function toggleModel(model: string) {
    setSelectedModels((prev) =>
      prev.includes(model) ? prev.filter((m) => m !== model) : [...prev, model]
    );
  }

  function addCustomModel() {
    const trimmed = customModel.trim();
    if (trimmed && !selectedModels.includes(trimmed)) {
      setSelectedModels((prev) => [...prev, trimmed]);
      setCustomModel("");
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!apiKey.trim()) {
      setError("API key is required");
      return;
    }
    if (selectedModels.length === 0) {
      setError("Select at least one model");
      return;
    }
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          label: label || PROVIDER_LABELS[provider],
          apiKey: apiKey.trim(),
          selectedModels,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save key");
      onCreated();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-fade-in"
        onClick={onClose}
      />
      <div className="relative w-full max-w-lg card p-6 animate-slide-up max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-base font-semibold text-text-primary">
            Add API Key
          </h2>
          <button
            onClick={onClose}
            className="text-text-muted hover:text-text-primary p-1 rounded-lg hover:bg-bg-overlay"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-text-secondary mb-1.5">
              Provider
            </label>
            <select
              value={provider}
              onChange={(e) => {
                setProvider(e.target.value as Provider);
                setSelectedModels([]);
              }}
              className="input-base"
            >
              {Object.entries(PROVIDER_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-text-secondary mb-1.5">
              Label <span className="text-text-muted">(optional, to tell keys apart)</span>
            </label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={`e.g. "${PROVIDER_LABELS[provider]} — personal"`}
              className="input-base"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-text-secondary mb-1.5">
              API Key
            </label>
            <div className="relative">
              <input
                type={showKey ? "text" : "password"}
                required
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Paste your API key"
                className="input-base pr-10 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => setShowKey(!showKey)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-secondary"
              >
                {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
            <p className="text-xs text-text-muted mt-1.5">
              Encrypted before it ever touches the database. Never stored in
              plaintext.
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-medium text-text-secondary">
                Models to use with this key
              </label>
              {sharedQuota && (
                <span className="badge-success text-[10px] px-2 py-0.5">
                  Shared quota — add multiple freely
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto p-2.5 bg-bg-overlay rounded-xl border border-border-subtle">
              {availableModels.map((model) => (
                <button
                  key={model}
                  type="button"
                  onClick={() => toggleModel(model)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all border ${
                    selectedModels.includes(model)
                      ? "bg-accent/15 border-accent/30 text-accent"
                      : "bg-bg-raised border-border-subtle text-text-secondary hover:border-border"
                  }`}
                >
                  {model}
                </button>
              ))}
            </div>
            <div className="flex gap-2 mt-2">
              <input
                type="text"
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addCustomModel();
                  }
                }}
                placeholder="Or type a custom model id..."
                className="input-base text-xs flex-1"
              />
              <button type="button" onClick={addCustomModel} className="btn-secondary text-xs px-3">
                Add
              </button>
            </div>
            {selectedModels.length > 0 && (
              <p className="text-xs text-text-muted mt-2">
                {selectedModels.length} model{selectedModels.length > 1 ? "s" : ""} selected.
                We&apos;ll verify each one when you hit &quot;Test&quot; — nothing is
                assumed to work until checked.
              </p>
            )}
          </div>

          {error && (
            <div className="text-xs rounded-lg px-3 py-2 bg-danger/10 text-danger border border-danger/20">
              {error}
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose} className="btn-secondary flex-1">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn-primary flex-1">
              {submitting ? "Saving..." : "Save key"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
