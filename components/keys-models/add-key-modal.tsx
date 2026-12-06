'use client';

import * as React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import type {
  ApiKeyDTO,
  ModelTestResult,
  ProviderType,
} from '@/lib/types/database';
import { cn } from '@/lib/utils';
import {
  CATEGORY_LABELS,
  getProviderMeta,
  PROVIDER_OPTIONS,
} from './provider-meta';

export interface AddKeyModalProps {
  open: boolean;
  onClose: () => void;
  onKeySaved: (key: ApiKeyDTO) => void;
}

type WizardStep = 1 | 2 | 3;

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

export function AddKeyModal({ open, onClose, onKeySaved }: AddKeyModalProps) {
  const { toast } = useToast();
  const prefersReducedMotion = useReducedMotion();

  const [step, setStep] = React.useState<WizardStep>(1);
  const [provider, setProvider] = React.useState<ProviderType>('gemini');
  const [label, setLabel] = React.useState('');
  const [apiKey, setApiKey] = React.useState('');
  const [baseUrl, setBaseUrl] = React.useState('');
  const [showKey, setShowKey] = React.useState(false);

  const [discovering, setDiscovering] = React.useState(false);
  const [discoverError, setDiscoverError] = React.useState<UiErrorState | null>(
    null
  );
  const [discoveredModels, setDiscoveredModels] = React.useState<string[]>([]);
  const [selectedModels, setSelectedModels] = React.useState<string[]>([]);
  const [modelSearch, setModelSearch] = React.useState('');

  const [verifying, setVerifying] = React.useState(false);
  const [verifyError, setVerifyError] = React.useState<UiErrorState | null>(
    null
  );
  const [verifyResults, setVerifyResults] = React.useState<ModelTestResult[]>(
    []
  );
  const [savedKey, setSavedKey] = React.useState<ApiKeyDTO | null>(null);

  const resetState = React.useCallback(() => {
    setStep(1);
    setProvider('gemini');
    setLabel('');
    setApiKey('');
    setBaseUrl('');
    setShowKey(false);
    setDiscovering(false);
    setDiscoverError(null);
    setDiscoveredModels([]);
    setSelectedModels([]);
    setModelSearch('');
    setVerifying(false);
    setVerifyError(null);
    setVerifyResults([]);
    setSavedKey(null);
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !discovering && !verifying) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose, discovering, verifying]);

  const handleClose = () => {
    if (discovering || verifying) return;
    resetState();
    onClose();
  };

  const providerMeta = getProviderMeta(provider);

  const filteredModels = React.useMemo(() => {
    const query = modelSearch.trim().toLowerCase();
    if (!query) return discoveredModels;
    return discoveredModels.filter((m) => m.toLowerCase().includes(query));
  }, [discoveredModels, modelSearch]);

  async function handleDiscover(event: React.FormEvent) {
    event.preventDefault();
    setDiscoverError(null);

    const trimmedKey = apiKey.trim();
    if (trimmedKey.length < 6) {
      setDiscoverError({ message: 'Please paste a valid API key.' });
      return;
    }

    if (provider === 'custom' && !baseUrl.trim()) {
      setDiscoverError({
        message: 'HTTPS Base URL is required for custom providers.',
      });
      return;
    }

    setDiscovering(true);
    try {
      const response = await fetch('/api/keys/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          apiKey: trimmedKey,
          baseUrl: provider === 'custom' ? baseUrl.trim() : undefined,
        }),
      });
      const payload = await response.json();

      if (!response.ok) {
        throw new ApiRequestError(
          payload.error || 'Failed to fetch models.',
          formatErrorDetail(payload)
        );
      }

      const models = Array.isArray(payload.models)
        ? (payload.models as string[])
        : [];

      if (models.length === 0) {
        setDiscoverError({
          message: 'No compatible models were returned for this key.',
        });
        setDiscovering(false);
        return;
      }

      setDiscoveredModels(models);
      setSelectedModels([]);
      setModelSearch('');
      setStep(2);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to fetch models.';
      const detail = err instanceof ApiRequestError ? err.detail : undefined;
      setDiscoverError({ message, detail });
    } finally {
      setDiscovering(false);
    }
  }

  function toggleModel(modelName: string) {
    setSelectedModels((prev) =>
      prev.includes(modelName)
        ? prev.filter((item) => item !== modelName)
        : [...prev, modelName]
    );
  }

  function handleSelectFiltered() {
    setSelectedModels((prev) =>
      Array.from(new Set([...prev, ...filteredModels])).slice(0, 40)
    );
  }

  function handleClearSelection() {
    setSelectedModels([]);
  }

  async function handleVerifyAndSave() {
    if (selectedModels.length === 0 || verifying) return;

    const effectiveLabel = label.trim() || providerMeta.name;
    setStep(3);
    setVerifying(true);
    setVerifyError(null);
    setVerifyResults([]);
    setSavedKey(null);

    try {
      const response = await fetch('/api/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          label: effectiveLabel,
          apiKey: apiKey.trim(),
          baseUrl: provider === 'custom' ? baseUrl.trim() : undefined,
          models: selectedModels,
        }),
      });
      const payload = await response.json();

      if (!response.ok) {
        throw new ApiRequestError(
          payload.error || 'Verification failed.',
          formatErrorDetail(payload)
        );
      }

      const results = Array.isArray(payload.results)
        ? (payload.results as ModelTestResult[])
        : [];
      setVerifyResults(results);

      if (payload.saved && payload.key) {
        const created = payload.key as ApiKeyDTO;
        setSavedKey(created);
        onKeySaved(created);
        toast({
          title: 'Key verified and saved',
          description: `${created.label} saved with ${created.models.length} active model${created.models.length === 1 ? '' : 's'}.`,
          variant: 'success',
        });
      } else {
        toast({
          title: 'Key not saved',
          description: 'None of the selected models passed verification.',
          variant: 'error',
        });
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to verify models.';
      const detail = err instanceof ApiRequestError ? err.detail : undefined;
      setVerifyError({ message: msg, detail });
      toast({
        title: 'Verification error',
        description: msg,
        detail,
        variant: 'error',
      });
    } finally {
      setVerifying(false);
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-key-modal-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
            onClick={handleClose}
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
            className="relative z-10 w-full max-w-xl max-h-[calc(100dvh-1.5rem)] flex flex-col rounded-t-2xl sm:rounded-2xl border border-white/[0.1] bg-[#0d121d]/95 backdrop-blur-2xl shadow-[0_24px_70px_-16px_rgba(0,0,0,0.85)] overflow-y-auto overscroll-contain"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-4 border-b border-white/[0.07] px-5 sm:px-6 py-4">
              <div className="space-y-0.5">
                <h2
                  id="add-key-modal-title"
                  className="font-display text-lg font-semibold text-slate-100"
                >
                  Add Provider Key
                </h2>
                <p className="text-xs text-slate-400">
                  Step {step} of 3{' '}
                  <span aria-hidden="true">·</span>{' '}
                  {step === 1
                    ? 'Credentials'
                    : step === 2
                      ? 'Select models'
                      : 'Live verification'}
                </p>
              </div>

              <button
                type="button"
                onClick={handleClose}
                disabled={discovering || verifying}
                aria-label="Close modal"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 disabled:opacity-40 transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Step progress bar */}
            <div className="grid grid-cols-3 gap-1 px-5 sm:px-6 pt-3">
              {[1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className={cn(
                    'h-1 rounded-full transition-colors duration-200',
                    idx <= step ? 'bg-indigo-500' : 'bg-white/[0.08]'
                  )}
                />
              ))}
            </div>

            {/* Body */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-6 py-5">
              {step === 1 && (
                <form
                  id="discover-models-form"
                  onSubmit={handleDiscover}
                  className="space-y-5"
                >
                  <div className="space-y-2">
                    <span className="text-sm font-medium text-slate-200">
                      Provider
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {PROVIDER_OPTIONS.map((option) => {
                        const selected = provider === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            onClick={() => {
                              setProvider(option.id);
                              setDiscoverError(null);
                            }}
                            className={cn(
                              'flex flex-col items-start gap-0.5 rounded-xl border p-3.5 text-left transition-all duration-150 cursor-pointer',
                              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70',
                              selected
                                ? 'border-indigo-400/50 bg-indigo-500/[0.12] text-white'
                                : 'border-white/[0.08] bg-white/[0.02] text-slate-300 hover:border-white/[0.15] hover:bg-white/[0.04]'
                            )}
                          >
                            <span className="text-sm font-medium">
                              {option.name}
                            </span>
                            <span className="text-xs text-slate-400">
                              {option.shortDesc}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <Input
                    label="Label"
                    placeholder={`e.g. ${providerMeta.name} Personal`}
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    disabled={discovering}
                    maxLength={80}
                    hint="Friendly name shown on cards and error logs."
                  />

                  {provider === 'custom' && (
                    <Input
                      label="Base URL"
                      type="url"
                      placeholder="https://api.example.com/v1"
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      disabled={discovering}
                      mono
                      hint="Must use https://. Localhost and private network addresses are blocked."
                      required
                    />
                  )}

                  <Input
                    label="API Key"
                    type={showKey ? 'text' : 'password'}
                    placeholder={providerMeta.keyPlaceholder}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    disabled={discovering}
                    mono
                    autoComplete="off"
                    spellCheck={false}
                    required
                    rightElement={
                      <button
                        type="button"
                        onClick={() => setShowKey((prev) => !prev)}
                        aria-label={showKey ? 'Hide API key' : 'Show API key'}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-slate-200 transition-colors cursor-pointer"
                      >
                        {showKey ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    }
                  />

                  {discoverError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/[0.08] p-3.5 text-xs text-red-300 leading-relaxed"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
                      <div className="min-w-0 space-y-1">
                        <p>{discoverError.message}</p>
                        {discoverError.detail && (
                          <p className="font-mono text-[11px] text-red-200/80 break-words">
                            {discoverError.detail}
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </form>
              )}

              {step === 2 && (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                      <input
                        type="text"
                        value={modelSearch}
                        onChange={(e) => setModelSearch(e.target.value)}
                        placeholder="Search models..."
                        aria-label="Search discovered models"
                        className="w-full h-10 rounded-xl border border-white/[0.09] bg-[#080b12]/90 pl-10 pr-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-400/60 focus:ring-2 focus:ring-indigo-500/20"
                      />
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={handleSelectFiltered}
                        disabled={filteredModels.length === 0}
                      >
                        Select visible
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={handleClearSelection}
                        disabled={selectedModels.length === 0}
                      >
                        Clear
                      </Button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>
                      {discoveredModels.length} model
                      {discoveredModels.length === 1 ? '' : 's'} discovered
                    </span>
                    <span className="font-mono tabular-nums text-indigo-300">
                      {selectedModels.length} selected
                    </span>
                  </div>

                  <div className="max-h-72 overflow-y-auto rounded-xl border border-white/[0.08] bg-[#080b12]/75 divide-y divide-white/[0.06]">
                    {filteredModels.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-400">
                        No models match &ldquo;{modelSearch}&rdquo;.
                      </div>
                    ) : (
                      filteredModels.map((modelName) => {
                        const checked = selectedModels.includes(modelName);
                        return (
                          <button
                            key={modelName}
                            type="button"
                            onClick={() => toggleModel(modelName)}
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
                      })
                    )}
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-4">
                  {verifyError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/[0.08] p-3.5 text-xs text-red-300 leading-relaxed"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
                      <div className="min-w-0 space-y-1">
                        <p>{verifyError.message}</p>
                        {verifyError.detail && (
                          <p className="font-mono text-[11px] text-red-200/80 break-words">
                            {verifyError.detail}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {!verifying && !verifyError && verifyResults.length > 0 && (
                    <div
                      className={cn(
                        'rounded-xl border p-3.5 text-xs leading-relaxed',
                        savedKey
                          ? 'border-emerald-500/30 bg-emerald-500/[0.08] text-emerald-200'
                          : 'border-red-500/30 bg-red-500/[0.08] text-red-200'
                      )}
                    >
                      {savedKey
                        ? `Saved "${savedKey.label}" with ${savedKey.models.length} verified model${savedKey.models.length === 1 ? '' : 's'}. Failed models were excluded.`
                        : 'All selected models failed verification, so this key was not saved.'}
                    </div>
                  )}

                  <div className="max-h-72 overflow-y-auto rounded-xl border border-white/[0.08] bg-[#080b12]/75 divide-y divide-white/[0.06]">
                    {verifying
                      ? selectedModels.map((modelName) => (
                          <div
                            key={modelName}
                            className="flex items-center justify-between gap-3 px-4 py-3"
                          >
                            <span className="font-mono text-xs text-slate-200 truncate">
                              {modelName}
                            </span>
                            <span className="inline-flex items-center gap-1.5 text-xs text-indigo-300 shrink-0">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Testing...
                            </span>
                          </div>
                        ))
                      : verifyResults.map((res) => (
                          <div
                            key={res.model}
                            className="px-4 py-3 space-y-1"
                          >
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
                              <p className="pl-6 text-xs text-red-300 leading-relaxed">
                                {res.category
                                  ? `${CATEGORY_LABELS[res.category]}${res.httpStatus ? ` (HTTP ${res.httpStatus})` : ''}: `
                                  : ''}
                                {res.message}
                              </p>
                            )}
                          </div>
                        ))}
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="shrink-0 flex items-center justify-between gap-3 border-t border-white/[0.07] bg-white/[0.02] px-5 sm:px-6 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {step === 1 && (
                <>
                  <Button
                    variant="ghost"
                    onClick={handleClose}
                    disabled={discovering}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    form="discover-models-form"
                    loading={discovering}
                  >
                    Fetch models
                  </Button>
                </>
              )}

              {step === 2 && (
                <>
                  <Button
                    variant="ghost"
                    onClick={() => setStep(1)}
                    disabled={verifying}
                  >
                    <ArrowLeft className="h-4 w-4" />
                    <span>Back</span>
                  </Button>
                  <Button
                    onClick={handleVerifyAndSave}
                    disabled={selectedModels.length === 0}
                    loading={verifying}
                  >
                    Verify &amp; Save ({selectedModels.length})
                  </Button>
                </>
              )}

              {step === 3 && (
                <>
                  {!savedKey && !verifying ? (
                    <Button variant="secondary" onClick={() => setStep(2)}>
                      <ArrowLeft className="h-4 w-4" />
                      <span>Choose different models</span>
                    </Button>
                  ) : (
                    <span className="text-xs text-slate-400">
                      {verifying
                        ? `Testing ${selectedModels.length} model${selectedModels.length === 1 ? '' : 's'}...`
                        : 'Verification complete'}
                    </span>
                  )}

                  <Button onClick={handleClose} disabled={verifying}>
                    Done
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
