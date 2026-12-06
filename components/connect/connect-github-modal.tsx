'use client';

import * as React from 'react';
import Image from 'next/image';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Github,
  KeyRound,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import type { GitHubConnectionSummary } from '@/lib/types/database';
import { cn } from '@/lib/utils';
import { ConnectApiError, extractApiError } from './connect-helpers';

export interface ConnectGitHubModalProps {
  open: boolean;
  onClose: () => void;
  onConnected: (summary: GitHubConnectionSummary) => void;
  onOpenAddRepo?: () => void;
}

const GITHUB_PAT_NEW_URL =
  'https://github.com/settings/personal-access-tokens/new';

const REQUIRED_PERMISSIONS = [
  { scope: 'Contents', level: 'Read and write' },
  { scope: 'Pull requests', level: 'Read and write' },
  { scope: 'Issues', level: 'Read and write' },
  { scope: 'Actions', level: 'Read and write' },
  { scope: 'Workflows', level: 'Read and write' },
  { scope: 'Metadata', level: 'Read-only' },
] as const;

function ConnectGitHubModalContent({
  onClose,
  onConnected,
  onOpenAddRepo,
}: Omit<ConnectGitHubModalProps, 'open'>) {
  const { toast } = useToast();
  const prefersReducedMotion = useReducedMotion();

  const [step, setStep] = React.useState<1 | 2 | 3>(1);
  const [token, setToken] = React.useState('');
  const [showToken, setShowToken] = React.useState(false);
  const [verifying, setVerifying] = React.useState(false);
  const [errorState, setErrorState] = React.useState<{
    message: string;
    detail?: string;
  } | null>(null);
  const [verifiedSummary, setVerifiedSummary] =
    React.useState<GitHubConnectionSummary | null>(null);

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !verifying) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [verifying, onClose]);

  async function handleVerify(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = token.trim();
    if (trimmed.length < 10) {
      setErrorState({
        message: 'Paste your full GitHub fine-grained Personal Access Token.',
      });
      return;
    }

    setVerifying(true);
    setErrorState(null);

    try {
      const response = await fetch('/api/connections/github', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: trimmed }),
      });

      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw extractApiError(payload, 'GitHub token verification failed.');
      }

      const summary = payload as GitHubConnectionSummary;
      setVerifiedSummary(summary);
      setStep(3);
      onConnected(summary);
      toast({
        title: 'GitHub connected',
        description: summary.login
          ? `Authenticated as @${summary.login}.`
          : 'Your GitHub token is verified and stored.',
        variant: 'success',
      });
    } catch (err) {
      if (err instanceof ConnectApiError) {
        setErrorState({ message: err.message, detail: err.detail });
      } else {
        setErrorState({
          message:
            err instanceof Error
              ? err.message
              : 'Unable to verify GitHub token.',
        });
      }
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-github-modal-title"
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
        onClick={() => {
          if (!verifying) onClose();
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
            : { opacity: 0, y: 14, scale: 0.98 }
        }
        transition={{
          duration: prefersReducedMotion ? 0 : 0.2,
          ease: [0.16, 1, 0.3, 1],
        }}
        className="relative z-10 w-full max-w-xl max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain rounded-t-2xl sm:rounded-2xl border border-white/[0.1] bg-[#0d121d]/96 backdrop-blur-2xl shadow-[0_24px_64px_-16px_rgba(0,0,0,0.88)]"
      >
            {/* Header */}
            <div className="flex items-center justify-between gap-4 border-b border-white/[0.07] px-6 py-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.05] text-slate-100">
                  <Github className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="connect-github-modal-title"
                    className="font-display text-base font-semibold text-slate-100 truncate"
                  >
                    Connect GitHub
                  </h2>
                  <p className="text-xs text-slate-400">
                    Step {step} of 3 · Fine-grained Personal Access Token
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                disabled={verifying}
                aria-label="Close modal"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            {/* Step progress bar */}
            <div className="grid grid-cols-3 gap-1.5 px-6 pt-4">
              {[
                { num: 1 as const, label: '1. Create token' },
                { num: 2 as const, label: '2. Paste & verify' },
                { num: 3 as const, label: '3. Connected' },
              ].map((item) => (
                <div
                  key={item.num}
                  className={cn(
                    'rounded-lg border px-2.5 py-1.5 text-[11px] font-medium text-center transition-colors',
                    step === item.num
                      ? 'border-indigo-400/40 bg-indigo-500/15 text-indigo-200'
                      : step > item.num
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                        : 'border-white/[0.06] bg-white/[0.02] text-slate-500'
                  )}
                >
                  {item.label}
                </div>
              ))}
            </div>

            {/* Body */}
            <div className="p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
              {step === 1 && (
                <div className="space-y-5">
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-4 space-y-3.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium text-slate-100">
                          Generate a scoped GitHub token
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Create a fine-grained token limited only to the
                          repositories you want agents to access.
                        </p>
                      </div>
                      <a
                        href={GITHUB_PAT_NEW_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-indigo-400/35 bg-indigo-500/15 px-3 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25 transition-colors"
                      >
                        <span>Open GitHub</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>

                    <ol className="space-y-2.5 text-xs text-slate-300 border-t border-white/[0.07] pt-3.5">
                      <li className="flex items-start gap-2.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-[11px] font-semibold text-slate-200">
                          1
                        </span>
                        <span>
                          Set <strong className="text-slate-100">Expiration</strong>{' '}
                          to <strong className="text-slate-100">90 days</strong>{' '}
                          (you will see an expiry warning 14 days before it
                          lapses).
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-[11px] font-semibold text-slate-200">
                          2
                        </span>
                        <span>
                          Under <strong className="text-slate-100">Repository access</strong>,
                          choose{' '}
                          <strong className="text-slate-100">
                            Only select repositories
                          </strong>{' '}
                          and pick your target repositories.
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-[11px] font-semibold text-slate-200">
                          3
                        </span>
                        <div className="space-y-2 flex-1">
                          <span>
                            Grant these{' '}
                            <strong className="text-slate-100">
                              Repository permissions
                            </strong>
                            :
                          </span>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {REQUIRED_PERMISSIONS.map((perm) => (
                              <div
                                key={perm.scope}
                                className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#080b12]/80 px-2.5 py-1.5"
                              >
                                <span className="text-[11.5px] font-medium text-slate-200">
                                  {perm.scope}
                                </span>
                                <span
                                  className={cn(
                                    'rounded px-1.5 py-0.5 text-[10px] font-medium',
                                    perm.level === 'Read-only'
                                      ? 'bg-white/[0.06] text-slate-300'
                                      : 'bg-indigo-500/20 text-indigo-200'
                                  )}
                                >
                                  {perm.level}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </li>
                    </ol>
                  </div>

                  <div className="flex items-center justify-end gap-3">
                    <Button variant="ghost" onClick={onClose}>
                      Cancel
                    </Button>
                    <Button onClick={() => setStep(2)}>
                      <span>I have my token</span>
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )}

              {step === 2 && (
                <form onSubmit={(e) => void handleVerify(e)} className="space-y-5">
                  <Input
                    label="GitHub Personal Access Token"
                    type={showToken ? 'text' : 'password'}
                    value={token}
                    onChange={(e) => {
                      setToken(e.target.value);
                      if (errorState) setErrorState(null);
                    }}
                    placeholder="github_pat_..."
                    mono
                    autoComplete="off"
                    spellCheck={false}
                    disabled={verifying}
                    hint="Encrypted on the server with AES-256-GCM before saving. Only the last 4 characters are shown later."
                    rightElement={
                      <button
                        type="button"
                        onClick={() => setShowToken((prev) => !prev)}
                        aria-label={showToken ? 'Hide token' : 'Show token'}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 transition-colors cursor-pointer"
                      >
                        {showToken ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    }
                  />

                  {errorState && (
                    <div className="rounded-xl border border-red-500/35 bg-red-500/[0.08] p-3.5 flex items-start gap-2.5">
                      <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
                      <div className="min-w-0 space-y-1">
                        <p className="text-xs font-medium text-red-200">
                          {errorState.message}
                        </p>
                        {errorState.detail && (
                          <p className="text-[11px] font-mono text-red-300/85 break-words">
                            {errorState.detail}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-3 pt-1">
                    <Button
                      variant="ghost"
                      onClick={() => setStep(1)}
                      disabled={verifying}
                    >
                      <ArrowLeft className="h-4 w-4" />
                      <span>Back to guide</span>
                    </Button>

                    <Button
                      type="submit"
                      loading={verifying}
                      disabled={!token.trim()}
                    >
                      <KeyRound className="h-4 w-4" />
                      <span>Verify</span>
                    </Button>
                  </div>
                </form>
              )}

              {step === 3 && verifiedSummary && (
                <div className="space-y-5 text-center py-2">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-300 shadow-[0_0_24px_rgba(16,185,129,0.2)]">
                    <CheckCircle2 className="h-7 w-7" />
                  </div>

                  <div className="space-y-2">
                    <h3 className="font-display text-lg font-semibold text-slate-100">
                      GitHub account connected
                    </h3>
                    <p className="text-xs text-slate-400">
                      Your token was verified and saved securely.
                    </p>
                  </div>

                  <div className="mx-auto inline-flex items-center gap-3 rounded-xl border border-white/[0.09] bg-white/[0.03] px-4 py-2.5">
                    {verifiedSummary.avatarUrl ? (
                      <Image
                        src={verifiedSummary.avatarUrl}
                        alt={verifiedSummary.login ?? 'GitHub avatar'}
                        width={32}
                        height={32}
                        referrerPolicy="no-referrer"
                        className="h-8 w-8 rounded-full border border-white/15 object-cover"
                      />
                    ) : (
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.08] text-slate-200">
                        <Github className="h-4 w-4" />
                      </div>
                    )}
                    <div className="text-left">
                      <p className="text-sm font-semibold text-slate-100">
                        @{verifiedSummary.login}
                      </p>
                      <p className="text-[11px] text-emerald-300 inline-flex items-center gap-1">
                        <ShieldCheck className="h-3 w-3" />
                        <span>Active connection</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col-reverse sm:flex-row items-center justify-center gap-2.5 pt-2">
                    <Button
                      variant="secondary"
                      onClick={onClose}
                      className="w-full sm:w-auto"
                    >
                      Done
                    </Button>
                    {onOpenAddRepo && (
                      <Button
                        onClick={() => {
                          onClose();
                          onOpenAddRepo();
                        }}
                        className="w-full sm:w-auto"
                      >
                        <span>Add repository</span>
                        <ArrowRight className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </div>
  );
}

export function ConnectGitHubModal({
  open,
  onClose,
  onConnected,
  onOpenAddRepo,
}: ConnectGitHubModalProps) {
  return (
    <AnimatePresence>
      {open && (
        <ConnectGitHubModalContent
          onClose={onClose}
          onConnected={onConnected}
          onOpenAddRepo={onOpenAddRepo}
        />
      )}
    </AnimatePresence>
  );
}
