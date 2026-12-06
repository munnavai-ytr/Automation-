import { NextRequest, NextResponse } from 'next/server';
import { decryptSecret } from '@/lib/crypto';
import { testProviderModel, type ModelTestResult } from '@/lib/ai/adapters';
import { getOrCreateAgentConfig } from '@/lib/ai/orchestrator';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { mapWithConcurrency } from '@/lib/utils/concurrency';
import type { ApiKeyRow, ModelStatusMap, ProviderId } from '@/types/database';

export interface KeyTestSummary {
  keyId: string;
  label: string;
  provider: ProviderId;
  results: ModelTestResult[];
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let includeInactive = false;
    try {
      const body = (await request.json()) as { includeInactive?: boolean };
      includeInactive = Boolean(body?.includeInactive);
    } catch {
      // Optional body
    }

    const [config, keysRes] = await Promise.all([
      getOrCreateAgentConfig(supabase, user.id),
      includeInactive
        ? supabase.from('api_keys').select('*').eq('user_id', user.id)
        : supabase.from('api_keys').select('*').eq('user_id', user.id).eq('is_active', true),
    ]);

    if (keysRes.error) {
      return NextResponse.json({ error: keysRes.error.message }, { status: 500 });
    }

    const keys = (keysRes.data ?? []).filter((k) => k.selected_models.length > 0);
    if (keys.length === 0) {
      return NextResponse.json({ summaries: [], totalTested: 0 });
    }

    // Flatten every (key, model) combo so each model is tested individually
    const tasks: Array<{ keyRow: ApiKeyRow; model: string; plaintextKey: string }> = [];
    const decryptFailures = new Map<string, string>();

    for (const keyRow of keys) {
      try {
        const plaintextKey = decryptSecret(keyRow.encrypted_key);
        for (const model of keyRow.selected_models) {
          tasks.push({ keyRow, model, plaintextKey });
        }
      } catch (err) {
        decryptFailures.set(
          keyRow.id,
          err instanceof Error ? err.message : 'Failed to decrypt key'
        );
      }
    }

    const taskResults = await mapWithConcurrency(
      tasks,
      config.concurrent_limit,
      async (task) => {
        const res = await testProviderModel({
          provider: task.keyRow.provider,
          model: task.model,
          apiKey: task.plaintextKey,
          baseUrl: task.keyRow.base_url,
        });
        return { keyId: task.keyRow.id, keyRow: task.keyRow, res };
      }
    );

    const resultsByKey = new Map<string, ModelTestResult[]>();
    for (const item of taskResults) {
      const arr = resultsByKey.get(item.keyId) ?? [];
      arr.push(item.res);
      resultsByKey.set(item.keyId, arr);
    }

    const summaries: KeyTestSummary[] = [];
    const testedAt = new Date().toISOString();

    for (const keyRow of keys) {
      const decryptErr = decryptFailures.get(keyRow.id);
      const modelResults: ModelTestResult[] = decryptErr
        ? keyRow.selected_models.map((m) => ({
            model: m,
            ok: false,
            error_type: 'auth_error',
            error: decryptErr,
            latency_ms: 0,
          }))
        : resultsByKey.get(keyRow.id) ?? [];

      const nextStatus: ModelStatusMap = { ...(keyRow.model_status ?? {}) };
      for (const mr of modelResults) {
        nextStatus[mr.model] = {
          status: mr.ok ? 'ok' : 'error',
          error: mr.error,
          error_type: mr.error_type,
          tested_at: testedAt,
          latency_ms: mr.latency_ms,
        };

        if (!mr.ok) {
          await supabase.from('key_failover_log').insert({
            user_id: user.id,
            api_key_id: keyRow.id,
            provider: keyRow.provider,
            model: mr.model,
            error_type: mr.error_type ?? 'server_error',
            error_message: mr.error ?? 'Model test failed',
            context: 'vault_test',
          });
        }
      }

      await supabase
        .from('api_keys')
        .update({ model_status: nextStatus })
        .eq('id', keyRow.id)
        .eq('user_id', user.id);

      summaries.push({
        keyId: keyRow.id,
        label: keyRow.label,
        provider: keyRow.provider,
        results: modelResults,
      });
    }

    return NextResponse.json({
      summaries,
      totalTested: tasks.length,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Test all failed' },
      { status: 500 }
    );
  }
}
