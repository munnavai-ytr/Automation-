import type { SupabaseClient } from '@supabase/supabase-js';
import { decryptSecret } from '@/lib/server/encryption';
import {
  formatModelError,
  isValidProvider,
  redactSecret,
} from '@/lib/server/providers';
import {
  DEFAULT_SETTINGS,
  type FailureCategory,
  type ProviderType,
} from '@/lib/types/database';

export interface RouterCandidate {
  modelId: string;
  keyId: string;
  keyLabel: string;
  provider: ProviderType;
  baseUrl: string | null;
  modelName: string;
  encryptedKey: string;
  failCount: number;
  lastUsedAt: string | null;
}

export async function getUserMaxRetries(
  supabase: SupabaseClient,
  userId: string
): Promise<number> {
  const { data, error } = await supabase
    .from('settings')
    .select('max_retries')
    .eq('user_id', userId)
    .limit(1)
    .maybeSingle();

  if (error || !data || typeof data.max_retries !== 'number') {
    return DEFAULT_SETTINGS.max_retries;
  }

  return Math.max(0, Math.min(20, Math.floor(data.max_retries)));
}

export async function candidates(
  supabase: SupabaseClient,
  userId: string,
  pinnedModelId?: string
): Promise<RouterCandidate[]> {
  const [{ data: keysData, error: keysError }, { data: modelsData, error: modelsError }] =
    await Promise.all([
      supabase
        .from('api_keys')
        .select('id, provider, label, encrypted_key, base_url, status')
        .eq('user_id', userId)
        .neq('status', 'failed'),
      supabase
        .from('key_models')
        .select(
          'id, key_id, model_name, enabled, status, cooldown_until, fail_count, last_used_at'
        )
        .eq('user_id', userId)
        .eq('enabled', true)
        .neq('status', 'failed'),
    ]);

  if (keysError || modelsError || !keysData || !modelsData) {
    return [];
  }

  const keyMap = new Map<
    string,
    {
      id: string;
      provider: ProviderType;
      label: string;
      encrypted_key: string;
      base_url: string | null;
    }
  >();

  for (const keyRow of keysData) {
    if (!isValidProvider(keyRow.provider)) continue;
    keyMap.set(keyRow.id, {
      id: keyRow.id,
      provider: keyRow.provider,
      label: keyRow.label,
      encrypted_key: keyRow.encrypted_key,
      base_url: keyRow.base_url,
    });
  }

  const nowMs = Date.now();
  const eligible: RouterCandidate[] = [];

  for (const modelRow of modelsData) {
    const parentKey = keyMap.get(modelRow.key_id);
    if (!parentKey) continue;

    if (modelRow.cooldown_until) {
      const cooldownMs = new Date(modelRow.cooldown_until).getTime();
      if (!Number.isNaN(cooldownMs) && cooldownMs > nowMs) {
        continue;
      }
    }

    eligible.push({
      modelId: modelRow.id,
      keyId: parentKey.id,
      keyLabel: parentKey.label,
      provider: parentKey.provider,
      baseUrl: parentKey.base_url,
      modelName: modelRow.model_name,
      encryptedKey: parentKey.encrypted_key,
      failCount: typeof modelRow.fail_count === 'number' ? modelRow.fail_count : 0,
      lastUsedAt: modelRow.last_used_at ?? null,
    });
  }

  eligible.sort((a, b) => {
    if (pinnedModelId) {
      if (a.modelId === pinnedModelId && b.modelId !== pinnedModelId) return -1;
      if (b.modelId === pinnedModelId && a.modelId !== pinnedModelId) return 1;
    }

    if (a.lastUsedAt === null && b.lastUsedAt !== null) return -1;
    if (a.lastUsedAt !== null && b.lastUsedAt === null) return 1;
    if (a.lastUsedAt !== null && b.lastUsedAt !== null) {
      const diff =
        new Date(a.lastUsedAt).getTime() - new Date(b.lastUsedAt).getTime();
      if (diff !== 0) return diff;
    }

    return a.modelName.localeCompare(b.modelName);
  });

  return eligible;
}

export function decryptCandidateKey(candidate: RouterCandidate): string {
  return decryptSecret(candidate.encryptedKey);
}

export async function recordCandidateFailure(
  supabase: SupabaseClient,
  userId: string,
  candidate: RouterCandidate,
  category: FailureCategory,
  rawMessage: string,
  httpStatus: number | null = null
): Promise<void> {
  const now = new Date();
  const nowIso = now.toISOString();
  const cleanMessage = redactSecret(rawMessage);
  const formattedError = formatModelError({
    ok: false,
    category,
    httpStatus,
    message: cleanMessage,
    latencyMs: 0,
  });

  const nextFailCount = candidate.failCount + 1;

  if (category === 'invalid_key') {
    await Promise.all([
      supabase
        .from('api_keys')
        .update({
          status: 'failed',
          last_error: formattedError,
          last_checked_at: nowIso,
        })
        .eq('id', candidate.keyId)
        .eq('user_id', userId),
      supabase
        .from('key_models')
        .update({
          fail_count: nextFailCount,
          last_error: formattedError,
          last_checked_at: nowIso,
        })
        .eq('id', candidate.modelId)
        .eq('user_id', userId),
    ]);
    return;
  }

  if (category === 'model_not_found') {
    await supabase
      .from('key_models')
      .update({
        status: 'failed',
        fail_count: nextFailCount,
        last_error: formattedError,
        last_checked_at: nowIso,
      })
      .eq('id', candidate.modelId)
      .eq('user_id', userId);
    return;
  }

  let cooldownMs = 30_000; // timeout, network, or unknown -> 30 s
  if (category === 'quota_exceeded') {
    cooldownMs = 60 * 60 * 1000; // 60 min
  } else if (category === 'rate_limited') {
    cooldownMs = 60 * 1000; // 60 s
  }

  const cooldownUntil = new Date(now.getTime() + cooldownMs).toISOString();

  await supabase
    .from('key_models')
    .update({
      cooldown_until: cooldownUntil,
      fail_count: nextFailCount,
      last_error: formattedError,
      last_checked_at: nowIso,
    })
    .eq('id', candidate.modelId)
    .eq('user_id', userId);
}

export async function recordCandidateSuccess(
  supabase: SupabaseClient,
  userId: string,
  candidate: RouterCandidate
): Promise<void> {
  const nowIso = new Date().toISOString();

  await supabase
    .from('key_models')
    .update({
      status: 'active',
      last_used_at: nowIso,
      fail_count: 0,
      cooldown_until: null,
      last_error: null,
      last_checked_at: nowIso,
    })
    .eq('id', candidate.modelId)
    .eq('user_id', userId);
}
