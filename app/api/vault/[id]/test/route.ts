import { NextRequest, NextResponse } from 'next/server';
import { decryptSecret } from '@/lib/crypto';
import { testProviderModel, type ModelTestResult } from '@/lib/ai/adapters';
import { getOrCreateAgentConfig } from '@/lib/ai/orchestrator';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { mapWithConcurrency } from '@/lib/utils/concurrency';
import type { ModelStatusMap } from '@/types/database';

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const [config, keyRes] = await Promise.all([
      getOrCreateAgentConfig(supabase, user.id),
      supabase
        .from('api_keys')
        .select('*')
        .eq('id', id)
        .eq('user_id', user.id)
        .maybeSingle(),
    ]);

    if (keyRes.error || !keyRes.data) {
      return NextResponse.json({ error: 'API key not found' }, { status: 404 });
    }

    const keyRow = keyRes.data;
    const plaintextKey = decryptSecret(keyRow.encrypted_key);

    const results: ModelTestResult[] = await mapWithConcurrency(
      keyRow.selected_models,
      config.concurrent_limit,
      async (model) =>
        testProviderModel({
          provider: keyRow.provider,
          model,
          apiKey: plaintextKey,
          baseUrl: keyRow.base_url,
        })
    );

    const testedAt = new Date().toISOString();
    const nextStatus: ModelStatusMap = { ...(keyRow.model_status ?? {}) };

    for (const mr of results) {
      nextStatus[mr.model] = {
        status: mr.ok ? 'ok' : 'error',
        error: mr.error,
        error_type: mr.error_type,
        tested_at: testedAt,
        latency_ms: mr.latency_ms,
      };
    }

    const { data: updated, error: updateErr } = await supabase
      .from('api_keys')
      .update({ model_status: nextStatus })
      .eq('id', keyRow.id)
      .eq('user_id', user.id)
      .select(
        'id, user_id, label, provider, base_url, key_hint, selected_models, model_status, is_active, priority, created_at, updated_at'
      )
      .single();

    if (updateErr || !updated) {
      return NextResponse.json(
        { error: updateErr?.message ?? 'Failed to save test results' },
        { status: 500 }
      );
    }

    return NextResponse.json({ key: updated, results });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to test API key' },
      { status: 500 }
    );
  }
}
