'use client';

import * as React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { KeyRound, Play, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CardContent, GlassCard } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import type {
  ApiKeyDTO,
  ErrorLogEntry,
  KeyModelDTO,
  ModelTestResult,
  VerificationStatus,
} from '@/lib/types/database';
import { AddKeyModal } from './add-key-modal';
import { AddModelsModal } from './add-models-modal';
import { ConfirmDeleteModal } from './confirm-delete-modal';
import { ErrorLogPanel } from './error-log-panel';
import { KeyCard } from './key-card';
import { buildErrorLogFromKeys } from './provider-meta';

async function runPool<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  let index = 0;
  async function next() {
    while (index < items.length) {
      const current = items[index++];
      await worker(current);
    }
  }
  const count = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(Array.from({ length: count }, () => next()));
}

function KeysModelsSkeleton() {
  return (
    <div className="space-y-4" aria-label="Loading keys and models">
      {[0, 1].map((item) => (
        <GlassCard key={item}>
          <div className="p-6 border-b border-white/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <Skeleton className="h-5 w-24 rounded-md" />
                <Skeleton className="h-5 w-16 rounded-md" />
              </div>
              <Skeleton className="h-6 w-48" />
            </div>
            <div className="flex items-center gap-2">
              <Skeleton className="h-9 w-24 rounded-lg" />
              <Skeleton className="h-9 w-24 rounded-lg" />
              <Skeleton className="h-9 w-20 rounded-lg" />
            </div>
          </div>
          <div className="divide-y divide-white/[0.06]">
            {[0, 1].map((row) => (
              <div
                key={row}
                className="px-6 py-3.5 flex items-center justify-between gap-4"
              >
                <Skeleton className="h-4 w-52" />
                <div className="flex items-center gap-3">
                  <Skeleton className="h-4 w-12" />
                  <Skeleton className="h-8 w-16 rounded-lg" />
                  <Skeleton className="h-7 w-12 rounded-full" />
                </div>
              </div>
            ))}
          </div>
        </GlassCard>
      ))}
    </div>
  );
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

export function KeysModelsClient() {
  const { toast } = useToast();
  const prefersReducedMotion = useReducedMotion();

  const [keys, setKeys] = React.useState<ApiKeyDTO[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<UiErrorState | null>(null);

  const [addKeyOpen, setAddKeyOpen] = React.useState(false);
  const [addModelsTarget, setAddModelsTarget] =
    React.useState<ApiKeyDTO | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<ApiKeyDTO | null>(
    null
  );
  const [deleting, setDeleting] = React.useState(false);

  const [testingModelIds, setTestingModelIds] = React.useState<Set<string>>(
    () => new Set()
  );
  const [togglingModelIds, setTogglingModelIds] = React.useState<Set<string>>(
    () => new Set()
  );
  const [retestingKeyIds, setRetestingKeyIds] = React.useState<Set<string>>(
    () => new Set()
  );
  const [latencies, setLatencies] = React.useState<Record<string, number>>({});
  const [errorLog, setErrorLog] = React.useState<ErrorLogEntry[]>([]);

  const [testAllProgress, setTestAllProgress] = React.useState<{
    completed: number;
    total: number;
  } | null>(null);

  const keysRef = React.useRef<ApiKeyDTO[]>(keys);
  React.useEffect(() => {
    keysRef.current = keys;
  }, [keys]);

  const fetchKeys = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetch('/api/keys', {
        method: 'GET',
        cache: 'no-store',
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new ApiRequestError(
          payload.error || 'Failed to load API keys.',
          formatErrorDetail(payload)
        );
      }
      const loadedKeys = Array.isArray(payload.keys)
        ? (payload.keys as ApiKeyDTO[])
        : [];
      setKeys(loadedKeys);
      setErrorLog(buildErrorLogFromKeys(loadedKeys));
    } catch (err) {
      setLoadError({
        message:
          err instanceof Error ? err.message : 'Unable to load API keys.',
        detail: err instanceof ApiRequestError ? err.detail : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let cancelled = false;

    async function loadInitial() {
      try {
        const response = await fetch('/api/keys', {
          method: 'GET',
          cache: 'no-store',
        });
        const payload = await response.json();
        if (!response.ok) {
          throw new ApiRequestError(
            payload.error || 'Failed to load API keys.',
            formatErrorDetail(payload)
          );
        }
        if (!cancelled) {
          const loadedKeys = Array.isArray(payload.keys)
            ? (payload.keys as ApiKeyDTO[])
            : [];
          setKeys(loadedKeys);
          setErrorLog(buildErrorLogFromKeys(loadedKeys));
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError({
            message:
              err instanceof Error ? err.message : 'Unable to load API keys.',
            detail: err instanceof ApiRequestError ? err.detail : undefined,
          });
          setLoading(false);
        }
      }
    }

    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, []);

  const enabledModelsCount = React.useMemo(
    () =>
      keys.reduce(
        (sum, k) => sum + k.models.filter((m) => m.enabled).length,
        0
      ),
    [keys]
  );

  const testSingleModel = React.useCallback(
    async (keyId: string, modelId: string): Promise<ModelTestResult | null> => {
      setTestingModelIds((prev) => {
        const next = new Set(prev);
        next.add(modelId);
        return next;
      });

      try {
        const response = await fetch(`/api/keys/${keyId}/test`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ modelId }),
        });
        const payload = await response.json();
        if (!response.ok) {
          throw new ApiRequestError(
            payload.error || 'Model test failed.',
            formatErrorDetail(payload)
          );
        }

        const results = Array.isArray(payload.results)
          ? (payload.results as ModelTestResult[])
          : [];
        const result = results[0] ?? null;
        const latestModels = Array.isArray(payload.models)
          ? (payload.models as KeyModelDTO[])
          : null;
        const keyStatus = payload.keyStatus as VerificationStatus | undefined;
        const keyLastError = payload.keyLastError as string | null | undefined;
        const lastCheckedAt = payload.lastCheckedAt as string | undefined;

        if (result) {
          setLatencies((prev) => ({
            ...prev,
            [modelId]: result.latencyMs,
          }));
        }

        setKeys((prev) =>
          prev.map((keyItem) => {
            if (keyItem.id !== keyId) return keyItem;
            return {
              ...keyItem,
              status: keyStatus ?? keyItem.status,
              last_error:
                keyLastError !== undefined ? keyLastError : keyItem.last_error,
              last_checked_at: lastCheckedAt ?? keyItem.last_checked_at,
              models: latestModels ?? keyItem.models,
            };
          })
        );

        const parentKey = keysRef.current.find((k) => k.id === keyId);
        const entryId = `${keyId}-${modelId}`;

        if (result && !result.ok && parentKey) {
          setErrorLog((prev) => {
            const filtered = prev.filter((item) => item.id !== entryId);
            return [
              {
                id: entryId,
                keyId,
                keyLabel: parentKey.label,
                provider: parentKey.provider,
                model: result.model,
                category: result.category ?? 'unknown',
                httpStatus: result.httpStatus,
                message: result.message,
                timestamp: lastCheckedAt ?? new Date().toISOString(),
              },
              ...filtered,
            ];
          });
        } else if (result && result.ok) {
          setErrorLog((prev) => prev.filter((item) => item.id !== entryId));
        }

        return result;
      } catch (err) {
        toast({
          title: 'Test request failed',
          description:
            err instanceof Error ? err.message : 'Unable to reach server.',
          detail: err instanceof ApiRequestError ? err.detail : undefined,
          variant: 'error',
        });
        return null;
      } finally {
        setTestingModelIds((prev) => {
          const next = new Set(prev);
          next.delete(modelId);
          return next;
        });
      }
    },
    [toast]
  );

  async function handleRetestModel(keyId: string, modelId: string) {
    const result = await testSingleModel(keyId, modelId);
    if (!result) return;

    if (result.ok) {
      toast({
        title: `${result.model} active`,
        description: `Verified in ${result.latencyMs} ms.`,
        variant: 'success',
      });
    } else {
      toast({
        title: `${result.model} failed`,
        description: result.message,
        variant: 'error',
      });
    }
  }

  async function handleRetestKey(keyId: string) {
    const targetKey = keys.find((k) => k.id === keyId);
    if (!targetKey || targetKey.models.length === 0) return;

    setRetestingKeyIds((prev) => {
      const next = new Set(prev);
      next.add(keyId);
      return next;
    });

    let passed = 0;
    let failed = 0;

    await runPool(targetKey.models, 2, async (model) => {
      const res = await testSingleModel(keyId, model.id);
      if (res?.ok) passed++;
      else failed++;
    });

    setRetestingKeyIds((prev) => {
      const next = new Set(prev);
      next.delete(keyId);
      return next;
    });

    toast({
      title: `Retested ${targetKey.label}`,
      description: `${passed} passed, ${failed} failed.`,
      variant: failed === 0 ? 'success' : 'error',
    });
  }

  async function handleTestAll() {
    if (testAllProgress !== null) return;

    const queue = keys.flatMap((keyItem) =>
      keyItem.models
        .filter((model) => model.enabled)
        .map((model) => ({ keyId: keyItem.id, modelId: model.id }))
    );

    if (queue.length === 0) {
      toast({
        title: 'No enabled models',
        description: 'Enable at least one model before running Test All.',
        variant: 'info',
      });
      return;
    }

    setTestAllProgress({ completed: 0, total: queue.length });

    let passed = 0;
    let failed = 0;

    await runPool(queue, 2, async (item) => {
      const res = await testSingleModel(item.keyId, item.modelId);
      if (res?.ok) passed++;
      else failed++;

      setTestAllProgress((prev) =>
        prev ? { ...prev, completed: prev.completed + 1 } : null
      );
    });

    setTestAllProgress(null);
    toast({
      title: 'Test All complete',
      description: `${passed} passed, ${failed} failed across ${queue.length} enabled model${queue.length === 1 ? '' : 's'}.`,
      variant: failed === 0 ? 'success' : 'error',
    });
  }

  async function handleToggleModel(model: KeyModelDTO, enabled: boolean) {
    setTogglingModelIds((prev) => {
      const next = new Set(prev);
      next.add(model.id);
      return next;
    });

    // Optimistic update
    setKeys((prev) =>
      prev.map((keyItem) => {
        if (keyItem.id !== model.key_id) return keyItem;
        return {
          ...keyItem,
          models: keyItem.models.map((m) =>
            m.id === model.id ? { ...m, enabled } : m
          ),
        };
      })
    );

    try {
      const response = await fetch(`/api/key-models/${model.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new ApiRequestError(
          payload.error || 'Failed to update model.',
          formatErrorDetail(payload)
        );
      }
    } catch (err) {
      // Revert optimistic update
      setKeys((prev) =>
        prev.map((keyItem) => {
          if (keyItem.id !== model.key_id) return keyItem;
          return {
            ...keyItem,
            models: keyItem.models.map((m) =>
              m.id === model.id ? { ...m, enabled: !enabled } : m
            ),
          };
        })
      );
      toast({
        title: 'Update failed',
        description:
          err instanceof Error ? err.message : 'Could not update model state.',
        detail: err instanceof ApiRequestError ? err.detail : undefined,
        variant: 'error',
      });
    } finally {
      setTogglingModelIds((prev) => {
        const next = new Set(prev);
        next.delete(model.id);
        return next;
      });
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);

    try {
      const response = await fetch(`/api/keys/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new ApiRequestError(
          payload.error || 'Failed to delete key.',
          formatErrorDetail(payload)
        );
      }

      const deletedId = deleteTarget.id;
      const deletedLabel = deleteTarget.label;
      setKeys((prev) => prev.filter((k) => k.id !== deletedId));
      setErrorLog((prev) => prev.filter((entry) => entry.keyId !== deletedId));
      setDeleteTarget(null);

      toast({
        title: 'Key deleted',
        description: `${deletedLabel} and its models have been removed.`,
        variant: 'info',
      });
    } catch (err) {
      toast({
        title: 'Delete failed',
        description:
          err instanceof Error ? err.message : 'Could not delete API key.',
        detail: err instanceof ApiRequestError ? err.detail : undefined,
        variant: 'error',
      });
    } finally {
      setDeleting(false);
    }
  }

  function handleKeySaved(created: ApiKeyDTO) {
    setKeys((prev) => [created, ...prev]);
  }

  function handleModelsAdded(keyId: string, addedModels: KeyModelDTO[]) {
    setKeys((prev) =>
      prev.map((k) => {
        if (k.id !== keyId) return k;
        const merged = [...k.models, ...addedModels].sort((a, b) =>
          a.model_name.localeCompare(b.model_name)
        );
        return {
          ...k,
          status: 'active',
          last_error: null,
          last_checked_at: new Date().toISOString(),
          models: merged,
        };
      })
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-medium text-indigo-300/90 tracking-wide">
            Provider Vault
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-slate-100 text-balance">
            Keys &amp; Models
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Button
            variant="secondary"
            onClick={handleTestAll}
            loading={testAllProgress !== null}
            disabled={loading || enabledModelsCount === 0}
          >
            {testAllProgress === null && <Play className="h-3.5 w-3.5" />}
            <span className="tabular-nums">
              {testAllProgress
                ? `${testAllProgress.completed}/${testAllProgress.total} tested`
                : 'Test All'}
            </span>
          </Button>

          <Button onClick={() => setAddKeyOpen(true)}>
            <Plus className="h-4 w-4" />
            <span>Add Key</span>
          </Button>
        </div>
      </div>

      {/* Main Content */}
      {loading ? (
        <KeysModelsSkeleton />
      ) : loadError ? (
        <GlassCard>
          <CardContent className="p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <h2 className="font-display text-base font-semibold text-slate-100">
                Unable to load keys
              </h2>
              <p className="text-sm text-red-300">{loadError.message}</p>
              {loadError.detail && (
                <p className="font-mono text-xs text-red-200/80 break-words">
                  {loadError.detail}
                </p>
              )}
            </div>
            <Button variant="secondary" onClick={() => void fetchKeys()}>
              Retry
            </Button>
          </CardContent>
        </GlassCard>
      ) : keys.length === 0 ? (
        <GlassCard className="overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 right-0 h-56 w-80 rounded-full bg-indigo-500/[0.09] blur-3xl"
          />
          <CardContent className="relative p-7 sm:p-10 flex flex-col items-center text-center space-y-5">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-indigo-400/20 bg-indigo-500/10 text-indigo-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
              <KeyRound className="h-5 w-5" />
            </div>
            <div className="space-y-2 max-w-md">
              <h2 className="font-display text-lg font-semibold text-slate-100">
                No provider keys configured
              </h2>
              <p className="text-sm text-slate-400 leading-relaxed">
                Add a Google Gemini, DeepSeek, OpenRouter, or custom HTTPS
                OpenAI-compatible API key. Models are verified live before
                saving, and keys stay encrypted on the server.
              </p>
            </div>
            <Button onClick={() => setAddKeyOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>Add Your First Key</span>
            </Button>
          </CardContent>
        </GlassCard>
      ) : (
        <div className="space-y-5">
          {keys.map((keyItem, index) => (
            <motion.div
              key={keyItem.id}
              initial={
                prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 10 }
              }
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: prefersReducedMotion ? 0 : 0.18,
                delay: prefersReducedMotion ? 0 : Math.min(index * 0.04, 0.2),
                ease: [0.16, 1, 0.3, 1],
              }}
            >
              <KeyCard
                apiKey={keyItem}
                testingModelIds={testingModelIds}
                togglingModelIds={togglingModelIds}
                retestingKey={retestingKeyIds.has(keyItem.id)}
                latencies={latencies}
                onRetestModel={handleRetestModel}
                onRetestKey={handleRetestKey}
                onToggleModel={handleToggleModel}
                onAddModels={(k) => setAddModelsTarget(k)}
                onDeleteKey={(k) => setDeleteTarget(k)}
              />
            </motion.div>
          ))}
        </div>
      )}

      {/* Error Log Panel */}
      {!loading && !loadError && (
        <ErrorLogPanel
          entries={errorLog}
          onClear={() => setErrorLog([])}
        />
      )}

      {/* Modals */}
      <AddKeyModal
        open={addKeyOpen}
        onClose={() => setAddKeyOpen(false)}
        onKeySaved={handleKeySaved}
      />

      <AddModelsModal
        targetKey={addModelsTarget}
        onClose={() => setAddModelsTarget(null)}
        onModelsAdded={handleModelsAdded}
      />

      <ConfirmDeleteModal
        targetKey={deleteTarget}
        deleting={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
