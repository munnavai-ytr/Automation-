'use client';

import * as React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Loader2,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import type {
  ApiKeyDTO,
  KeyModelDTO,
  ModelTestResult,
} from '@/lib/types/database';
import { cn } from '@/lib/utils';
import { CATEGORY_LABELS } from './provider-meta';

export interface AddModelsModalProps {
  targetKey: ApiKeyDTO | null;
  onClose: () => void;
  onModelsAdded: (keyId: string, addedModels: KeyModelDTO[]) => void;
}

interface UiErrorState {
  message: string;
  detail?: string;
}

class ApiRequestError extends Error {
  detail?: string;

  constructor(message: string, detail?: string) {
    super(message);
    this.detail = detail;
  }
}

function formatErrorDetail(payload: unknown): string | undefined {
  if (!payload || typeof payload !== 'object') return undefined;
  const record = payload as Record<string, unknown>;
  const detail =
    typeof record.detail === 'string' && record.detail.trim()
      ? record.detail.trim()
      : '';
  const code =
    typeof record.code === 'string' && record.code.trim()
      ? record.code.trim()
      : '';
  if (detail && code) return `[${code}] ${detail}`;
  if (detail) return detail;
  if (code) return `Code: ${code}`;
  return undefined;
}

export function AddModelsModal({
  targetKey,
  onClose,
  onModelsAdded,
}: AddModelsModalProps) {
  const { toast } = useToast();
  const prefersReducedMotion = useReducedMotion();

  const [loadingModels, setLoadingModels] = React.useState(false);
  const [loadError, setLoadError] = React.useState<UiErrorState | null>(null);
  const [availableModels, setAvailableModels] = React.useState<string[]>([]);
  const [selectedModels, setSelectedModels] = React.useState<string[]>([]);
  const [search, setSearch] = React.useState('');

  const [submitting, setSubmitting] = React.useState(false);
  const [results, setResults] = React.useState<ModelTestResult[] | null>(null);

  React.useEffect(() => {
    if (!targetKey) return;
    let cancelled = false;

    async function loadAvailable() {
      if (!targetKey) return;
      setLoadingModels(true);
      setLoadError(null);
      setAvailableModels([]);
      setSelectedModels([]);
      setSearch('');
      setResults(null);

      try {
        const response = await fetch('/api/keys/discover', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ keyId: targetKey.id }),
        });
        const payload = await response.json();
        if (!response.ok) {
          throw new ApiRequestError(
            payload.error || 'Failed to load models.',
            formatErrorDetail(payload)
          );
        }

        if (!cancelled) {
          const existingNames = new Set(
            targetKey.models.map((m) => m.model_name)
          );
          const allModels = Array.isArray(payload.models)
            ? (payload.models as string[])
            : [];
          setAvailableModels(
            allModels.filter((name) => !existingNames.has(name))
          );
          setLoadingModels(false);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError({
            message:
              err instanceof Error ? err.message : 'Unable to discover models.',
            detail: err instanceof ApiRequestError ? err.detail : undefined,
          });
          setLoadingModels(false);
        }
      }
    }

    void loadAvailable();
    return () => {
      cancelled = true;
    };
  }, [targetKey]);

  React.useEffect(() => {
    if (!targetKey) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [targetKey, submitting, onClose]);

  const filteredModels = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return availableModels;
    return availableModels.filter((m) => m.toLowerCase().includes(q));
  }, [availableModels, search]);

  function toggleModel(name: string) {
    setSelectedModels((prev) =>
      prev.includes(name) ? prev.filter((m) => m !== name) : [...prev, name]
    );
  }

  async function handleVerifyAndAdd() {
    if (!targetKey || selectedModels.length === 0 || submitting) return;
    setSubmitting(true);
    setResults(null);

    try {
      const response = await fetch(`/api/keys/${targetKey.id}/models`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ models: selectedModels }),
      });
      const payload = await response.json();

      if (!response.ok) {
        throw new ApiRequestError(
          payload.error || 'Failed to verify models.',
          formatErrorDetail(payload)
        );
      }

      const added = Array.isArray(payload.addedModels)
        ? (payload.addedModels as KeyModelDTO[])
        : [];
      const testResults = Array.isArray(payload.results)
        ? (payload.results as ModelTestResult[])
        : [];

      setResults(testResults);
      if (added.length > 0) {
        onModelsAdded(targetKey.id, added);
        toast({
          title: 'Models added',
          description: `Verified and added ${added.length} model${added.length === 1 ? '' : 's'} to ${targetKey.label}.`,
          variant: 'success',
        });
      } else {
        toast({
          title: 'No models added',
          description: 'None of the selected models passed verification.',
          variant: 'error',
        });
      }
    } catch (err) {
      toast({
        title: 'Verification failed',
        description:
          err instanceof Error ? err.message : 'Could not verify models.',
        detail: err instanceof ApiRequestError ? err.detail : undefined,
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AnimatePresence>
      {targetKey && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-models-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
            onClick={() => {
              if (!submitting) onClose();
            }}
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
          />

          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 1 }
                : { opacity: 0, y: 20, scale: 0.98 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 16, scale: 0.98 }
            }
            transition={{
              duration: prefersReducedMotion ? 0 : 0.2,
              ease: [0.16, 1, 0.3, 1],
            }}
            className="relative z-10 w-full max-w-lg max-h-[calc(100dvh-1.5rem)] flex flex-col rounded-t-2xl sm:rounded-2xl border border-white/[0.1] bg-[#0d121d]/95 backdrop-blur-2xl shadow-[0_24px_70px_-16px_rgba(0,0,0,0.85)] overflow-y-auto overscroll-contain"
          >
            <div className="flex items-center justify-between gap-4 border-b border-white/[0.07] px-5 sm:px-6 py-4">
              <div className="min-w-0">
                <h2
                  id="add-models-title"
                  className="font-display text-lg font-semibold text-slate-100 truncate"
                >
                  Add Models · {targetKey.label}
                </h2>
                <p className="text-xs text-slate-400">
                  Only models that pass a live check will be added.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!submitting) onClose();
                }}
                disabled={submitting}
                aria-label="Close modal"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-6 py-5 space-y-4">
              {loadingModels ? (
                <div className="flex items-center justify-center gap-2.5 py-10 text-sm text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                  <span>Fetching available models...</span>
                </div>
              ) : loadError ? (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/[0.08] p-3.5 text-xs text-red-300"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
                  <div className="min-w-0 space-y-1">
                    <p>{loadError.message}</p>
                    {loadError.detail && (
                      <p className="font-mono text-[11px] text-red-200/80 break-words">
                        {loadError.detail}
                      </p>
                    )}
                  </div>
                </div>
              ) : results ? (
                <div className="max-h-72 overflow-y-auto rounded-xl border border-white/[0.08] bg-[#080b12]/75 divide-y divide-white/[0.06]">
                  {results.map((res) => (
                    <div key={res.model} className="px-4 py-3 space-y-1">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 min-w-0">
                          {res.ok ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                          ) : (
                            <XCircle className="h-4 w-4 shrink-0 text-red-400" />
                          )}
                          <span className="font-mono text-xs text-slate-100 truncate">
                            {res.model}
                          </span>
                        </div>
                        <span className="font-mono text-xs tabular-nums text-slate-400 shrink-0">
                          {res.latencyMs} ms
                        </span>
                      </div>
                      {!res.ok && (
                        <p className="pl-6 text-xs text-red-300">
                          {res.category
                            ? `${CATEGORY_LABELS[res.category]}${res.httpStatus ? ` (HTTP ${res.httpStatus})` : ''}: `
                            : ''}
                          {res.message}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ) : availableModels.length === 0 ? (
                <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-6 text-center text-sm text-slate-400">
                  All discovered models for this key have already been added.
                </div>
              ) : (
                <>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Filter models..."
                      className="w-full h-10 rounded-xl border border-white/[0.09] bg-[#080b12]/90 pl-10 pr-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-400/60 focus:ring-2 focus:ring-indigo-500/20"
                    />
                  </div>

                  <div className="max-h-64 overflow-y-auto rounded-xl border border-white/[0.08] bg-[#080b12]/75 divide-y divide-white/[0.06]">
                    {filteredModels.map((modelName) => {
                      const checked = selectedModels.includes(modelName);
                      return (
                        <button
                          key={modelName}
                          type="button"
                          onClick={() => toggleModel(modelName)}
                          disabled={submitting}
                          className={cn(
                            'flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors cursor-pointer',
                            checked
                              ? 'bg-indigo-500/[0.1] text-white'
                              : 'text-slate-300 hover:bg-white/[0.04]'
                          )}
                        >
                          <span className="font-mono text-xs truncate">
                            {modelName}
                          </span>
                          <span
                            aria-hidden="true"
                            className={cn(
                              'flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border transition-colors',
                              checked
                                ? 'border-indigo-400 bg-indigo-500 text-white'
                                : 'border-white/[0.2] bg-transparent'
                            )}
                          >
                            {checked && <Check className="h-3 w-3" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            <div className="shrink-0 flex items-center justify-end gap-3 border-t border-white/[0.07] bg-white/[0.02] px-5 sm:px-6 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {results ? (
                <Button onClick={onClose}>Done</Button>
              ) : (
                <>
                  <Button
                    variant="ghost"
                    onClick={onClose}
                    disabled={submitting}
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={handleVerifyAndAdd}
                    disabled={
                      loadingModels ||
                      Boolean(loadError) ||
                      selectedModels.length === 0
                    }
                    loading={submitting}
                  >
                    Verify &amp; Add ({selectedModels.length})
                  </Button>
                </>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
