'use client';

import { useState } from 'react';
import {
  Check,
  X,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  GitBranch,
  Loader2,
  FilePlus2,
  FileEdit,
  FileMinus2,
} from 'lucide-react';
import { PROVIDERS } from '@/lib/ai/providers';
import type { GithubTaskRunRow } from '@/types/database';

interface DiffReviewPanelProps {
  task: GithubTaskRunRow;
  committing: boolean;
  discarding: boolean;
  onApproveCommit: () => void;
  onDiscard: () => void;
}

export default function DiffReviewPanel({
  task,
  committing,
  discarding,
  onApproveCommit,
  onDiscard,
}: DiffReviewPanelProps) {
  const [expandedPaths, setExpandedPaths] = useState<Record<string, boolean>>({});

  function togglePath(filePath: string) {
    setExpandedPaths((prev) => ({ ...prev, [filePath]: !prev[filePath] }));
  }

  const actionMeta = {
    create: { label: 'Create', color: 'text-emerald-400', Icon: FilePlus2 },
    update: { label: 'Update', color: 'text-amber-300', Icon: FileEdit },
    delete: { label: 'Delete', color: 'text-red-400', Icon: FileMinus2 },
  } as const;

  return (
    <section className="rounded-2xl border border-white/[0.1] bg-[#121521] p-5 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-white/[0.08] pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-medium text-slate-400">
            <span>{task.repo_full_name}</span>
            <span aria-hidden="true"> · </span>
            <span>
              Base branch: <code className="font-mono text-slate-200">{task.base_branch}</code>
            </span>
            {task.model_used && (
              <>
                <span aria-hidden="true"> · </span>
                <span>
                  {PROVIDERS[task.provider_used ?? 'custom']?.shortName ?? task.provider_used}{' '}
                  ({task.model_used})
                </span>
              </>
            )}
          </p>
          <h2 className="text-lg font-semibold text-white">{task.instruction}</h2>
          {task.plan_summary && (
            <p className="text-sm text-slate-300 leading-relaxed">{task.plan_summary}</p>
          )}
        </div>

        <div className="shrink-0 text-xs font-medium text-slate-300 capitalize">
          Status: {task.status.replace('_', ' ')}
        </div>
      </div>

      {/* Completed Banner */}
      {task.status === 'completed' && task.compare_url && (
        <div className="flex flex-col gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1 text-sm text-emerald-100">
            <p className="font-semibold">
              Committed to new branch{' '}
              <code className="font-mono text-emerald-300">{task.target_branch}</code>
            </p>
            <p className="text-xs text-emerald-200/80">
              Base branch: <code className="font-mono">{task.base_branch}</code>
              {task.commit_sha && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="font-mono">{task.commit_sha.slice(0, 7)}</span>
                </>
              )}
            </p>
          </div>

          <a
            href={task.compare_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500"
          >
            <span>Open Compare / PR</span>
            <ExternalLink className="h-4 w-4" />
          </a>
        </div>
      )}

      {/* Proposed File Changes */}
      <div className="space-y-2.5">
        <h3 className="text-sm font-semibold text-white">
          Proposed Changes ({task.proposed_changes.length})
        </h3>

        <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#0B0D14]">
          {task.proposed_changes.map((change) => {
            const meta = actionMeta[change.action];
            const Icon = meta.Icon;
            const isOpen = Boolean(expandedPaths[change.path]);

            return (
              <div key={change.path} className="p-3.5 sm:p-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <Icon className={`h-4 w-4 shrink-0 ${meta.color}`} />
                      <span className={`text-xs font-semibold shrink-0 ${meta.color}`}>
                        {meta.label}
                      </span>
                      <span className="truncate font-mono text-xs text-white sm:text-sm">
                        {change.path}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300">{change.summary}</p>
                    <p className="text-xs text-slate-500">{change.reason}</p>
                  </div>

                  {change.action !== 'delete' && (
                    <button
                      type="button"
                      onClick={() => togglePath(change.path)}
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 self-start rounded-xl border border-white/10 bg-[#121521] px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.06] sm:self-center"
                    >
                      <span>{isOpen ? 'Hide Content' : 'Inspect File'}</span>
                      {isOpen ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}
                </div>

                {isOpen && change.content !== undefined && (
                  <pre className="mt-3 max-h-96 overflow-auto rounded-xl border border-white/[0.08] bg-[#080A10] p-3.5 font-mono text-xs leading-relaxed text-slate-200">
                    <code>{change.content}</code>
                  </pre>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Explicit Safety Gate Actions */}
      {task.status === 'awaiting_review' && (
        <div className="flex flex-col-reverse gap-3 border-t border-white/[0.08] pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-slate-400">
            Changes will be committed to a new branch off{' '}
            <code className="font-mono text-slate-200">{task.base_branch}</code> — never directly to the base branch.
          </p>
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={onDiscard}
              disabled={committing || discarding}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#0B0D14] px-4 py-2.5 text-sm font-medium text-slate-300 hover:bg-white/[0.06] disabled:opacity-50"
            >
              {discarding ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <X className="h-4 w-4" />
              )}
              <span>Discard</span>
            </button>
            <button
              type="button"
              onClick={onApproveCommit}
              disabled={committing || discarding}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#6C5CE7] px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#6C5CE7]/25 hover:bg-[#7D6FF0] disabled:opacity-50"
            >
              {committing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <GitBranch className="h-4 w-4" />
              )}
              <span>
                {committing ? 'Committing to New Branch...' : 'Approve & Commit to New Branch'}
              </span>
              {!committing && <Check className="h-4 w-4" />}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
