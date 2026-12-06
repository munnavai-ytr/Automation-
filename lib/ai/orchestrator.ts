import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { decryptSecret } from '@/lib/crypto';
import type {
  AgentConfigRow,
  ApiKeyRow,
  Database,
  FailoverContext,
  ModelStatusMap,
  OrchestrationAttempt,
  ProviderId,
} from '@/types/database';
import { callProviderModel, ProviderCallError, type ChatTurnMessage } from './adapters';
import { DEFAULT_PROVIDER_PRIORITY, ERROR_TYPE_LABELS, PROVIDERS } from './providers';

export class OrchestrationExhaustedError extends Error {
  readonly attempts: OrchestrationAttempt[];

  constructor(message: string, attempts: OrchestrationAttempt[]) {
    super(message);
    this.name = 'OrchestrationExhaustedError';
    this.attempts = attempts;
  }
}

export async function getOrCreateAgentConfig(
  supabase: SupabaseClient<Database>,
  userId: string
): Promise<AgentConfigRow> {
  const { data: existing, error: fetchError } = await supabase
    .from('agent_configs')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  if (fetchError) {
    throw new Error(`Failed to load agent config: ${fetchError.message}`);
  }
  if (existing) {
    return existing;
  }

  const { data: created, error: insertError } = await supabase
    .from('agent_configs')
    .insert({
      user_id: userId,
      concurrent_limit: 3,
      auto_failover: true,
      provider_priority: DEFAULT_PROVIDER_PRIORITY,
    })
    .select('*')
    .single();

  if (insertError || !created) {
    throw new Error(`Failed to create default agent config: ${insertError?.message}`);
  }
  return created;
}

export interface CandidatePair {
  keyRow: ApiKeyRow;
  model: string;
  isPreviouslyBroken: boolean;
}

export function buildCandidateQueue(
  keys: ApiKeyRow[],
  priorityOrder: ProviderId[]
): CandidatePair[] {
  const priorityMap = new Map<ProviderId, number>();
  priorityOrder.forEach((p, idx) => priorityMap.set(p, idx));

  const activeKeys = keys
    .filter((k) => k.is_active && k.selected_models.length > 0)
    .sort((a, b) => {
      const pa = priorityMap.get(a.provider) ?? 999;
      const pb = priorityMap.get(b.provider) ?? 999;
      if (pa !== pb) return pa - pb;
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.created_at.localeCompare(b.created_at);
    });

  const healthy: CandidatePair[] = [];
  const brokenFallback: CandidatePair[] = [];

  for (const keyRow of activeKeys) {
    for (const model of keyRow.selected_models) {
      const status = keyRow.model_status?.[model]?.status;
      if (status === 'error') {
        brokenFallback.push({ keyRow, model, isPreviouslyBroken: true });
      } else {
        healthy.push({ keyRow, model, isPreviouslyBroken: false });
      }
    }
  }

  // Try healthy/untested combos first; fall back to previously broken combos since quotas reset.
  return [...healthy, ...brokenFallback];
}

export interface FailoverRunResult {
  text: string;
  providerUsed: ProviderId;
  modelUsed: string;
  keyLabel: string;
  failoverOccurred: boolean;
  failoverNote: string | null;
  attempts: OrchestrationAttempt[];
}

export async function runWithFailover(params: {
  supabase: SupabaseClient<Database>;
  userId: string;
  context: FailoverContext;
  messages: ChatTurnMessage[];
  systemPrompt?: string;
  maxTokens?: number;
  temperature?: number;
}): Promise<FailoverRunResult> {
  const { supabase, userId, context, messages, maxTokens, temperature } = params;

  const [config, keysRes] = await Promise.all([
    getOrCreateAgentConfig(supabase, userId),
    supabase.from('api_keys').select('*').eq('user_id', userId).eq('is_active', true),
  ]);

  if (keysRes.error) {
    throw new Error(`Failed to load API keys: ${keysRes.error.message}`);
  }

  const queue = buildCandidateQueue(keysRes.data ?? [], config.provider_priority);
  if (queue.length === 0) {
    throw new OrchestrationExhaustedError(
      'No active API keys with selected models are available. Add and configure a key in the Vault.',
      []
    );
  }

  const candidatesToTry = config.auto_failover ? queue : [queue[0]];
  const attempts: OrchestrationAttempt[] = [];
  const failedLogIds: string[] = [];
  const systemPrompt = params.systemPrompt ?? config.system_prompt;

  for (const candidate of candidatesToTry) {
    const { keyRow, model } = candidate;
    const started = Date.now();

    let plaintextKey: string;
    try {
      plaintextKey = decryptSecret(keyRow.encrypted_key);
    } catch (decryptErr) {
      const msg =
        decryptErr instanceof Error ? decryptErr.message : 'Failed to decrypt API key.';
      attempts.push({
        api_key_id: keyRow.id,
        key_label: keyRow.label,
        provider: keyRow.provider,
        model,
        success: false,
        error_type: 'auth_error',
        error_message: msg,
        latency_ms: Date.now() - started,
      });
      continue;
    }

    try {
      const text = await callProviderModel({
        provider: keyRow.provider,
        model,
        apiKey: plaintextKey,
        baseUrl: keyRow.base_url,
        messages,
        systemPrompt,
        maxTokens,
        temperature,
      });

      const latency_ms = Date.now() - started;
      attempts.push({
        api_key_id: keyRow.id,
        key_label: keyRow.label,
        provider: keyRow.provider,
        model,
        success: true,
        latency_ms,
      });

      // Clear previous error status on this model if it succeeded
      if (keyRow.model_status?.[model]?.status !== 'ok') {
        const nextStatus: ModelStatusMap = {
          ...(keyRow.model_status ?? {}),
          [model]: {
            status: 'ok',
            tested_at: new Date().toISOString(),
            latency_ms,
          },
        };
        await supabase
          .from('api_keys')
          .update({ model_status: nextStatus })
          .eq('id', keyRow.id)
          .eq('user_id', userId);
      }

      // Update failover logs with the winning fallback target
      if (failedLogIds.length > 0) {
        await supabase
          .from('key_failover_log')
          .update({
            switched_to_provider: keyRow.provider,
            switched_to_model: model,
          })
          .in('id', failedLogIds)
          .eq('user_id', userId);
      }

      const failoverOccurred = attempts.length > 1;
      const failoverNote = failoverOccurred
        ? `Switched to ${PROVIDERS[keyRow.provider].shortName} (${model}) after ${
            attempts.length - 1
          } ${attempts.length - 1 === 1 ? 'key error' : 'key errors'}`
        : null;

      return {
        text,
        providerUsed: keyRow.provider,
        modelUsed: model,
        keyLabel: keyRow.label,
        failoverOccurred,
        failoverNote,
        attempts,
      };
    } catch (err) {
      const latency_ms = Date.now() - started;
      const errorType =
        err instanceof ProviderCallError ? err.errorType : 'network_error';
      const errorMessage =
        err instanceof Error ? err.message : 'Unknown provider failure';

      attempts.push({
        api_key_id: keyRow.id,
        key_label: keyRow.label,
        provider: keyRow.provider,
        model,
        success: false,
        error_type: errorType,
        error_message: errorMessage,
        latency_ms,
      });

      const updatedModelStatus: ModelStatusMap = {
        ...(keyRow.model_status ?? {}),
        [model]: {
          status: 'error',
          error_type: errorType,
          error: errorMessage,
          tested_at: new Date().toISOString(),
          latency_ms,
        },
      };
      keyRow.model_status = updatedModelStatus;

      await supabase
        .from('api_keys')
        .update({ model_status: updatedModelStatus })
        .eq('id', keyRow.id)
        .eq('user_id', userId);

      const { data: logRow } = await supabase
        .from('key_failover_log')
        .insert({
          user_id: userId,
          api_key_id: keyRow.id,
          provider: keyRow.provider,
          model,
          error_type: errorType,
          error_message: errorMessage,
          context,
        })
        .select('id')
        .single();

      if (logRow?.id) {
        failedLogIds.push(logRow.id);
      }
    }
  }

  const summaryLines = attempts.map(
    (a) =>
      `• ${a.key_label} (${PROVIDERS[a.provider].shortName} / ${a.model}): ${
        ERROR_TYPE_LABELS[a.error_type ?? 'server_error']
      } — ${a.error_message}`
  );

  throw new OrchestrationExhaustedError(
    `All ${attempts.length} candidate model(s) failed:\n${summaryLines.join('\n')}`,
    attempts
  );
}
