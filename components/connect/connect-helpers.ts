import type { RepoAccessMode } from '@/lib/types/database';

export class ConnectApiError extends Error {
  detail?: string;
  code?: string | null;

  constructor(message: string, detail?: string, code?: string | null) {
    super(message);
    this.detail = detail;
    this.code = code;
  }
}

export function extractApiError(
  payload: unknown,
  fallback: string
): ConnectApiError {
  if (!payload || typeof payload !== 'object') {
    return new ConnectApiError(fallback);
  }
  const rec = payload as Record<string, unknown>;
  const msg =
    typeof rec.error === 'string' && rec.error.trim()
      ? rec.error.trim()
      : fallback;
  const detailRaw =
    typeof rec.detail === 'string' && rec.detail.trim()
      ? rec.detail.trim()
      : '';
  const codeRaw =
    typeof rec.code === 'string' && rec.code.trim() ? rec.code.trim() : '';

  const formattedDetail =
    detailRaw && codeRaw
      ? `[${codeRaw}] ${detailRaw}`
      : detailRaw
        ? detailRaw
        : codeRaw
          ? `Code: ${codeRaw}`
          : undefined;

  return new ConnectApiError(msg, formattedDetail, codeRaw || null);
}

export interface AccessModeMeta {
  value: RepoAccessMode;
  label: string;
  recommended?: boolean;
  description: string;
}

export const ACCESS_MODE_OPTIONS: AccessModeMeta[] = [
  {
    value: 'read_only',
    label: 'Read only',
    description:
      'Agents can read files and inspect history without creating branches or commits.',
  },
  {
    value: 'branch_pr',
    label: 'Branch + PR',
    recommended: true,
    description:
      'Agents push changes to feature branches and open pull requests for review.',
  },
  {
    value: 'direct',
    label: 'Direct push',
    description:
      'Agents can push commits directly to the repository default branch.',
  },
];

export interface ExpiryBadgeInfo {
  label: string;
  tone: 'neutral' | 'warning' | 'danger' | 'ok';
}

export function getTokenExpiryInfo(
  expiresAt: string | null
): ExpiryBadgeInfo {
  if (!expiresAt) {
    return { label: 'No expiration header', tone: 'neutral' };
  }
  const ts = Date.parse(expiresAt);
  if (Number.isNaN(ts)) {
    return { label: 'Unknown expiry', tone: 'neutral' };
  }

  const diffMs = ts - Date.now();
  const daysLeft = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  const formattedDate = new Date(ts).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  if (daysLeft <= 0) {
    return { label: `Expired (${formattedDate})`, tone: 'danger' };
  }
  if (daysLeft <= 14) {
    return {
      label: `Expires in ${daysLeft}d (${formattedDate})`,
      tone: 'warning',
    };
  }
  return { label: `Expires ${formattedDate}`, tone: 'ok' };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 10 ? 0 : 1)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}
