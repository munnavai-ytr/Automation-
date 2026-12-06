import type {
  ApiKeyDTO,
  ErrorLogEntry,
  FailureCategory,
  ProviderType,
  VerificationStatus,
} from '@/lib/types/database';

export interface ProviderMeta {
  id: ProviderType;
  name: string;
  shortDesc: string;
  keyPlaceholder: string;
  badgeClass: string;
}

export const PROVIDER_OPTIONS: ProviderMeta[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    shortDesc: 'Gemini Developer API',
    keyPlaceholder: 'AIzaSy...',
    badgeClass: 'border-sky-400/25 bg-sky-500/10 text-sky-300',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    shortDesc: 'DeepSeek Chat & Reasoner',
    keyPlaceholder: 'sk-...',
    badgeClass: 'border-indigo-400/25 bg-indigo-500/10 text-indigo-300',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    shortDesc: 'Unified multi-model gateway',
    keyPlaceholder: 'sk-or-v1-...',
    badgeClass: 'border-violet-400/25 bg-violet-500/10 text-violet-300',
  },
  {
    id: 'custom',
    name: 'Custom (OpenAI)',
    shortDesc: 'HTTPS OpenAI-compatible endpoint',
    keyPlaceholder: 'sk-...',
    badgeClass: 'border-amber-400/25 bg-amber-500/10 text-amber-300',
  },
];

export function getProviderMeta(provider: ProviderType): ProviderMeta {
  return (
    PROVIDER_OPTIONS.find((p) => p.id === provider) ?? PROVIDER_OPTIONS[3]
  );
}

export const STATUS_META: Record<
  VerificationStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  active: {
    label: 'Active',
    badgeClass: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300',
    dotClass: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.55)]',
  },
  failed: {
    label: 'Failed',
    badgeClass: 'border-red-500/30 bg-red-500/10 text-red-300',
    dotClass: 'bg-red-400 shadow-[0_0_8px_rgba(248,113,113,0.55)]',
  },
  unverified: {
    label: 'Unverified',
    badgeClass: 'border-white/[0.12] bg-white/[0.05] text-slate-300',
    dotClass: 'bg-slate-400',
  },
};

export const CATEGORY_LABELS: Record<FailureCategory, string> = {
  invalid_key: 'Invalid key',
  quota_exceeded: 'Quota exceeded',
  model_not_found: 'Model not found',
  rate_limited: 'Rate limited',
  timeout: 'Timeout',
  network: 'Network',
  unknown: 'Error',
};

const VALID_CATEGORIES = new Set<FailureCategory>([
  'invalid_key',
  'quota_exceeded',
  'model_not_found',
  'rate_limited',
  'timeout',
  'network',
  'unknown',
]);

export function parseStoredModelError(rawError: string): {
  category: FailureCategory;
  httpStatus: number | null;
  message: string;
} {
  const match = rawError.match(
    /^\[([a-z_]+)(?:\s*·\s*HTTP\s*(\d{3}))?\]\s*(.*)$/i
  );
  if (match) {
    const rawCat = match[1].toLowerCase() as FailureCategory;
    const category: FailureCategory = VALID_CATEGORIES.has(rawCat)
      ? rawCat
      : 'unknown';
    const httpStatus = match[2] ? Number.parseInt(match[2], 10) : null;
    const message = match[3]?.trim() || rawError;
    return { category, httpStatus, message };
  }

  return {
    category: 'unknown',
    httpStatus: null,
    message: rawError,
  };
}

export function buildErrorLogFromKeys(keys: ApiKeyDTO[]): ErrorLogEntry[] {
  const entries: ErrorLogEntry[] = [];

  for (const key of keys) {
    for (const model of key.models) {
      if (model.status === 'failed' && model.last_error) {
        const parsed = parseStoredModelError(model.last_error);
        entries.push({
          id: `${key.id}-${model.id}`,
          keyId: key.id,
          keyLabel: key.label,
          provider: key.provider,
          model: model.model_name,
          category: parsed.category,
          httpStatus: parsed.httpStatus,
          message: parsed.message,
          timestamp: model.last_checked_at ?? key.last_checked_at ?? key.created_at,
        });
      }
    }
  }

  return entries.sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );
}

export function formatTimeShort(isoString: string | null | undefined): string {
  if (!isoString) return 'Never';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return 'Never';

  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;

  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
