'use client';

import * as React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  FileCode2,
  FileWarning,
  Folder,
  GitBranch,
  Link2,
  Package,
  RefreshCw,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import type {
  ConnectedRepoRecord,
  GitHubContentEntry,
} from '@/lib/types/database';
import {
  ConnectApiError,
  extractApiError,
  formatBytes,
} from './connect-helpers';

type ContentsResponse =
  | {
      kind: 'dir';
      path: string;
      entries: GitHubContentEntry[];
    }
  | {
      kind: 'file';
      name: string;
      path: string;
      size: number;
      content: string;
    }
  | {
      kind: 'binary_or_too_large';
      name: string;
      path: string;
      size: number;
      message: string;
    };

export interface BrowseFilesDrawerProps {
  repo: ConnectedRepoRecord | null;
  onClose: () => void;
}

function BrowseFilesDrawerContent({
  repo,
  onClose,
}: {
  repo: ConnectedRepoRecord;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const prefersReducedMotion = useReducedMotion();

  const [currentPath, setCurrentPath] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [errorState, setErrorState] = React.useState<{
    message: string;
    detail?: string;
  } | null>(null);
  const [data, setData] = React.useState<ContentsResponse | null>(null);
  const [copied, setCopied] = React.useState(false);

  const requestCounterRef = React.useRef(0);

  const fetchContents = React.useCallback(
    async (
      targetRepo: ConnectedRepoRecord,
      targetPath: string,
      requestId: number
    ) => {
      try {
        const params = new URLSearchParams({
          repo: targetRepo.full_name,
          path: targetPath,
          ref: targetRepo.default_branch,
        });
        const response = await fetch(`/api/github/contents?${params.toString()}`, {
          method: 'GET',
          cache: 'no-store',
        });
        const payload = await response.json().catch(() => null);

        if (requestId !== requestCounterRef.current) return;

        if (!response.ok) {
          throw extractApiError(payload, 'Failed to load repository contents.');
        }

        setData(payload as ContentsResponse);
        setCurrentPath(targetPath);
        setErrorState(null);
      } catch (err) {
        if (requestId !== requestCounterRef.current) return;
        if (err instanceof ConnectApiError) {
          setErrorState({ message: err.message, detail: err.detail });
        } else {
          setErrorState({
            message:
              err instanceof Error
                ? err.message
                : 'Unable to load repository contents.',
          });
        }
      } finally {
        if (requestId === requestCounterRef.current) {
          setLoading(false);
        }
      }
    },
    []
  );

  const loadPath = React.useCallback(
    (targetRepo: ConnectedRepoRecord, targetPath: string) => {
      const requestId = ++requestCounterRef.current;
      setLoading(true);
      setErrorState(null);
      setCopied(false);
      return fetchContents(targetRepo, targetPath, requestId);
    },
    [fetchContents]
  );

  React.useEffect(() => {
    const requestId = ++requestCounterRef.current;
    async function init() {
      try {
        const params = new URLSearchParams({
          repo: repo.full_name,
          path: '',
          ref: repo.default_branch,
        });
        const response = await fetch(
          `/api/github/contents?${params.toString()}`,
          {
            method: 'GET',
            cache: 'no-store',
          }
        );
        const payload = await response.json().catch(() => null);

        if (requestId !== requestCounterRef.current) return;

        if (!response.ok) {
          throw extractApiError(payload, 'Failed to load repository contents.');
        }

        setData(payload as ContentsResponse);
        setCurrentPath('');
        setErrorState(null);
      } catch (err) {
        if (requestId !== requestCounterRef.current) return;
        if (err instanceof ConnectApiError) {
          setErrorState({ message: err.message, detail: err.detail });
        } else {
          setErrorState({
            message:
              err instanceof Error
                ? err.message
                : 'Unable to load repository contents.',
          });
        }
      } finally {
        if (requestId === requestCounterRef.current) {
          setLoading(false);
        }
      }
    }
    void init();
    return () => {
      requestCounterRef.current += 1;
    };
  }, [repo]);

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const segments = currentPath ? currentPath.split('/').filter(Boolean) : [];

  function handleGoUp() {
    if (!repo || segments.length === 0) return;
    const parentPath = segments.slice(0, -1).join('/');
    void loadPath(repo, parentPath);
  }

  async function handleCopyFile(content: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast({
        title: 'Copy failed',
        description: 'Clipboard permission is unavailable.',
        variant: 'error',
      });
    }
  }

  function renderEntryIcon(type: GitHubContentEntry['type']) {
    if (type === 'dir') {
      return <Folder className="h-4 w-4 shrink-0 text-indigo-300" />;
    }
    if (type === 'symlink') {
      return <Link2 className="h-4 w-4 shrink-0 text-sky-300" />;
    }
    if (type === 'submodule') {
      return <Package className="h-4 w-4 shrink-0 text-amber-300" />;
    }
    return <FileCode2 className="h-4 w-4 shrink-0 text-slate-400" />;
  }

  return (
    <div
      className="fixed inset-0 z-50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="browse-files-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
          />

          <motion.aside
            initial={
              prefersReducedMotion
                ? { opacity: 1 }
                : { opacity: 0, y: 28 }
            }
            animate={{ opacity: 1, y: 0 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 24 }
            }
            transition={{
              duration: prefersReducedMotion ? 0 : 0.22,
              ease: [0.16, 1, 0.3, 1],
            }}
            className="fixed inset-x-0 bottom-0 sm:inset-y-0 sm:right-0 sm:left-auto z-10 flex h-[calc(100dvh-1.5rem)] max-h-[calc(100dvh-1.5rem)] sm:h-full sm:max-h-full w-full sm:max-w-2xl flex-col overflow-y-auto overscroll-contain rounded-t-2xl sm:rounded-none sm:rounded-l-2xl border-t sm:border-t-0 sm:border-l border-white/[0.1] bg-[#0b101b]/98 backdrop-blur-2xl shadow-[0_-18px_60px_rgba(0,0,0,0.85)]"
          >
            {/* Header */}
            <div className="shrink-0 flex items-center justify-between gap-3 border-b border-white/[0.08] px-4 sm:px-6 py-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <h2
                    id="browse-files-title"
                    className="font-display text-base font-semibold text-slate-100 truncate"
                  >
                    {repo.full_name}
                  </h2>
                  <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[11px] font-mono text-slate-300 shrink-0">
                    <GitBranch className="h-3 w-3 text-slate-400" />
                    <span>{repo.default_branch}</span>
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Read-only repository file browser
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void loadPath(repo, currentPath)}
                  disabled={loading}
                  aria-label="Refresh directory"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
                  />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close file browser"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 transition-colors cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Breadcrumbs */}
            <div className="shrink-0 flex items-center gap-1.5 overflow-x-auto border-b border-white/[0.06] bg-[#080c14]/70 px-4 sm:px-6 py-2.5 text-xs">
              {segments.length > 0 && (
                <button
                  type="button"
                  onClick={handleGoUp}
                  disabled={loading}
                  aria-label="Go to parent directory"
                  className="mr-1 inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.04] px-2 text-slate-300 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Up</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void loadPath(repo, '')}
                disabled={loading || segments.length === 0}
                className={`rounded px-1.5 py-0.5 font-mono transition-colors shrink-0 ${
                  segments.length === 0
                    ? 'font-semibold text-indigo-300 cursor-default'
                    : 'text-slate-300 hover:bg-white/[0.06] hover:text-white cursor-pointer'
                }`}
              >
                root
              </button>

              {segments.map((segment, index) => {
                const subPath = segments.slice(0, index + 1).join('/');
                const isLast = index === segments.length - 1;
                return (
                  <React.Fragment key={subPath}>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-600" />
                    <button
                      type="button"
                      onClick={() => {
                        if (!isLast) void loadPath(repo, subPath);
                      }}
                      disabled={loading || isLast}
                      className={`rounded px-1.5 py-0.5 font-mono truncate max-w-[180px] transition-colors ${
                        isLast
                          ? 'font-semibold text-indigo-300 cursor-default'
                          : 'text-slate-300 hover:bg-white/[0.06] hover:text-white cursor-pointer'
                      }`}
                    >
                      {segment}
                    </button>
                  </React.Fragment>
                );
              })}
            </div>

            {/* Content Viewport */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6">
              {loading ? (
                <div className="space-y-2.5" aria-label="Loading contents">
                  {[0, 1, 2, 3, 4, 5].map((idx) => (
                    <Skeleton key={idx} className="h-11 w-full rounded-xl" />
                  ))}
                </div>
              ) : errorState ? (
                <div className="rounded-xl border border-red-500/30 bg-red-500/[0.08] p-6 text-center space-y-3">
                  <AlertCircle className="mx-auto h-6 w-6 text-red-400" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-red-200">
                      {errorState.message}
                    </p>
                    {errorState.detail && (
                      <p className="text-xs font-mono text-red-300/80 break-words">
                        {errorState.detail}
                      </p>
                    )}
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void loadPath(repo, currentPath)}
                  >
                    Retry
                  </Button>
                </div>
              ) : !data ? null : data.kind === 'dir' ? (
                data.entries.length === 0 ? (
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-8 text-center">
                    <Folder className="mx-auto h-6 w-6 text-slate-500" />
                    <p className="mt-2 text-sm font-medium text-slate-300">
                      This directory is empty
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-white/[0.08] bg-[#080b12]/70 divide-y divide-white/[0.06] overflow-hidden">
                    {data.entries.map((entry) => (
                      <button
                        key={entry.path}
                        type="button"
                        onClick={() => void loadPath(repo, entry.path)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-white/[0.045] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {renderEntryIcon(entry.type)}
                          <span className="truncate text-sm text-slate-200 font-mono">
                            {entry.name}
                            {entry.type === 'dir' ? '/' : ''}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 text-xs text-slate-500">
                          {entry.type === 'file' && (
                            <span className="tabular-nums">
                              {formatBytes(entry.size)}
                            </span>
                          )}
                          <ChevronRight className="h-4 w-4 text-slate-600" />
                        </div>
                      </button>
                    ))}
                  </div>
                )
              ) : data.kind === 'binary_or_too_large' ? (
                <div className="rounded-xl border border-amber-400/25 bg-amber-500/[0.07] p-6 text-center space-y-2.5">
                  <FileWarning className="mx-auto h-7 w-7 text-amber-300" />
                  <p className="text-sm font-medium text-slate-100 font-mono">
                    {data.name}
                  </p>
                  <p className="text-xs text-amber-200/90 leading-relaxed">
                    {data.message}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Size: {formatBytes(data.size)}
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-white/[0.08] bg-[#070a10] overflow-hidden">
                  <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] bg-white/[0.025] px-4 py-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileCode2 className="h-4 w-4 shrink-0 text-indigo-300" />
                      <span className="truncate text-xs font-mono font-medium text-slate-200">
                        {data.name}
                      </span>
                      <span className="text-[11px] text-slate-500 shrink-0 tabular-nums">
                        {formatBytes(data.size)}
                      </span>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleCopyFile(data.content)}
                      className="h-8 px-2.5 text-xs"
                    >
                      {copied ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                          <span className="text-emerald-300">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </Button>
                  </div>
                  <pre className="overflow-x-auto p-4 text-[12.5px] leading-relaxed font-mono text-slate-200 whitespace-pre">
                    {data.content || '(Empty file)'}
                  </pre>
                </div>
              )}
            </div>
          </motion.aside>
        </div>
  );
}

export function BrowseFilesDrawer({ repo, onClose }: BrowseFilesDrawerProps) {
  return (
    <AnimatePresence>
      {repo && (
        <BrowseFilesDrawerContent
          key={repo.id}
          repo={repo}
          onClose={onClose}
        />
      )}
    </AnimatePresence>
  );
}
