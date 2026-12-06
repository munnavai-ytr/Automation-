import type {
  RepoAccessMode,
  RunState,
  StagedChange,
  TaskStatus,
} from '@/lib/types/database';

export const MAX_RUN_STEPS = 30;

export class WorkspaceApiError extends Error {
  detail?: string;
  code?: string | null;

  constructor(message: string, detail?: string, code?: string | null) {
    super(message);
    this.name = 'WorkspaceApiError';
    this.detail = detail;
    this.code = code ?? null;
  }
}

export function extractWorkspaceApiError(
  payload: unknown,
  fallbackMessage: string
): WorkspaceApiError {
  if (!payload || typeof payload !== 'object') {
    return new WorkspaceApiError(fallbackMessage);
  }
  const obj = payload as Record<string, unknown>;
  const message =
    typeof obj.error === 'string' && obj.error.trim()
      ? obj.error.trim()
      : fallbackMessage;
  const detail =
    typeof obj.detail === 'string' && obj.detail.trim()
      ? obj.detail.trim()
      : undefined;
  const code =
    typeof obj.code === 'string' && obj.code.trim() ? obj.code.trim() : null;

  return new WorkspaceApiError(message, detail, code);
}

export const STATUS_BADGE_MAP: Record<
  TaskStatus,
  { label: string; className: string; dotClass: string }
> = {
  idle: {
    label: 'Idle',
    className: 'border-slate-500/30 bg-slate-500/10 text-slate-300',
    dotClass: 'bg-slate-400',
  },
  running: {
    label: 'Running',
    className: 'border-indigo-400/35 bg-indigo-500/15 text-indigo-200',
    dotClass: 'bg-indigo-400 animate-pulse',
  },
  paused: {
    label: 'Paused',
    className: 'border-amber-400/35 bg-amber-500/15 text-amber-200',
    dotClass: 'bg-amber-400',
  },
  done: {
    label: 'Done',
    className: 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200',
    dotClass: 'bg-emerald-400',
  },
  failed: {
    label: 'Failed',
    className: 'border-red-400/35 bg-red-500/15 text-red-200',
    dotClass: 'bg-red-400',
  },
  stopped: {
    label: 'Stopped',
    className: 'border-slate-500/30 bg-white/[0.04] text-slate-400',
    dotClass: 'bg-slate-500',
  },
};

export const ACCESS_MODE_LABELS: Record<RepoAccessMode, string> = {
  read_only: 'Read only',
  branch_pr: 'Branch & PR',
  direct: 'Direct push',
};

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return 'Just now';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString();
}

export function parseRunState(rawState: unknown): RunState {
  const obj =
    rawState && typeof rawState === 'object' && !Array.isArray(rawState)
      ? (rawState as Record<string, unknown>)
      : {};

  return {
    baseBranch:
      typeof obj.baseBranch === 'string' && obj.baseBranch.trim()
        ? obj.baseBranch.trim()
        : 'main',
    plan: Array.isArray(obj.plan)
      ? obj.plan.filter((s): s is string => typeof s === 'string')
      : [],
    history: Array.isArray(obj.history)
      ? (obj.history as RunState['history'])
      : [],
    filesRead:
      obj.filesRead && typeof obj.filesRead === 'object' && !Array.isArray(obj.filesRead)
        ? (obj.filesRead as Record<string, string>)
        : {},
    staged:
      obj.staged && typeof obj.staged === 'object' && !Array.isArray(obj.staged)
        ? (obj.staged as Record<string, StagedChange>)
        : {},
    tree: Array.isArray(obj.tree)
      ? obj.tree.filter((s): s is string => typeof s === 'string')
      : [],
    summary: typeof obj.summary === 'string' ? obj.summary : undefined,
  };
}
