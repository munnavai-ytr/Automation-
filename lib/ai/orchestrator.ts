import { createServiceRoleClient } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/crypto/vault";
import { PROVIDER_ADAPTERS } from "@/lib/ai/providers";
import type { ApiKeyRow, Provider } from "@/types/database";

export interface OrchestratorCandidate {
  keyRow: ApiKeyRow;
  model: string;
}

export interface OrchestratorResult {
  content: string;
  usedProvider: Provider;
  usedModel: string;
  usedKeyId: string;
  failoverHistory: Array<{
    provider: Provider;
    model: string;
    keyId: string;
    error: string;
  }>;
}

/**
 * Builds an ordered list of (key, model) candidates to try, honoring the
 * user's preferred_provider_order. Only active keys with at least one
 * selected model are included.
 */
export function buildCandidateQueue(
  keys: ApiKeyRow[],
  preferredOrder: Provider[]
): OrchestratorCandidate[] {
  const order = preferredOrder.length ? preferredOrder : [];
  const sortedKeys = [...keys]
    .filter((k) => k.is_active && k.selected_models.length > 0)
    .sort((a, b) => {
      const ai = order.indexOf(a.provider);
      const bi = order.indexOf(b.provider);
      const aRank = ai === -1 ? order.length : ai;
      const bRank = bi === -1 ? order.length : bi;
      return aRank - bRank;
    });

  const queue: OrchestratorCandidate[] = [];
  for (const keyRow of sortedKeys) {
    for (const model of keyRow.selected_models) {
      // Skip models we already know are broken for this key, to avoid
      // wasting a round trip on a known-bad combination.
      const status = keyRow.model_status?.[model]?.status;
      if (status === "error") continue;
      queue.push({ keyRow, model });
    }
  }
  // If everything was filtered out as "known error", fall back to trying
  // them anyway rather than failing with zero candidates (errors can be
  // transient / quota resets over time).
  if (queue.length === 0) {
    for (const keyRow of sortedKeys) {
      for (const model of keyRow.selected_models) {
        queue.push({ keyRow, model });
      }
    }
  }
  return queue;
}

/**
 * Runs a chat completion against the candidate queue, automatically
 * failing over to the next (key, model) pair on error, without surfacing
 * an interruption to the caller unless ALL candidates are exhausted.
 * Logs every failover to key_failover_log and updates model_status on
 * the failed key so future requests can skip it faster.
 */
export async function runWithFailover(params: {
  userId: string;
  sessionId: string | null;
  messages: { role: string; content: string }[];
  candidates: OrchestratorCandidate[];
}): Promise<OrchestratorResult> {
  const { userId, sessionId, messages, candidates } = params;
  const supabase = createServiceRoleClient();
  const failoverHistory: OrchestratorResult["failoverHistory"] = [];

  if (candidates.length === 0) {
    throw new Error(
      "No active API keys with selected models are available. Add a key and select at least one model first."
    );
  }

  for (let i = 0; i < candidates.length; i++) {
    const { keyRow, model } = candidates[i];
    try {
      const rawKey = decryptSecret({
        ciphertext: keyRow.encrypted_key,
        iv: keyRow.iv,
      });
      const adapter = PROVIDER_ADAPTERS[keyRow.provider];
      const result = await adapter.chat(rawKey, model, messages);

      // Success: if this wasn't the first candidate, we failed over -
      // persist history so the UI can show "switched after error".
      if (failoverHistory.length > 0) {
        await supabase.from("key_failover_log").insert(
          failoverHistory.map((f) => ({
            user_id: userId,
            session_id: sessionId,
            failed_key_id: f.keyId,
            failed_provider: f.provider,
            failed_model: f.model,
            error_reason: f.error,
            switched_to_key_id: keyRow.id,
            switched_to_provider: keyRow.provider,
            switched_to_model: model,
          }))
        );
      }

      return {
        content: result.content,
        usedProvider: keyRow.provider,
        usedModel: model,
        usedKeyId: keyRow.id,
        failoverHistory,
      };
    } catch (e) {
      const error = e instanceof Error ? e.message : "Unknown error";
      const code = (e as { code?: string })?.code ?? "UNKNOWN_ERROR";

      failoverHistory.push({
        provider: keyRow.provider,
        model,
        keyId: keyRow.id,
        error: `${code}: ${error}`,
      });

      // Mark this key+model combination as errored so future queue builds
      // can deprioritize it, and so the UI's "Test Keys" page reflects it.
      const updatedModelStatus = {
        ...keyRow.model_status,
        [model]: {
          status: "error" as const,
          error,
          tested_at: new Date().toISOString(),
        },
      };
      await supabase
        .from("api_keys")
        .update({ model_status: updatedModelStatus })
        .eq("id", keyRow.id);

      // Continue to next candidate - this is the "no interruption" guarantee.
      continue;
    }
  }

  // Every candidate failed.
  const summary = failoverHistory
    .map((f) => `${f.provider}/${f.model}: ${f.error}`)
    .join("; ");
  throw new Error(
    `All ${candidates.length} key/model combinations failed. Details: ${summary}`
  );
}
