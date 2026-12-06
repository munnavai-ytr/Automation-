import { NextRequest, NextResponse } from 'next/server';
import { decryptSecret } from '@/lib/server/encryption';
import {
  formatModelError,
  isValidProvider,
  redactSecret,
  runWithConcurrency,
  testModel,
} from '@/lib/server/providers';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import type {
  KeyModelDTO,
  ModelTestResult,
  VerificationStatus,
} from '@/lib/types/database';

const SAFE_MODEL_COLUMNS =
  'id, key_id, user_id, model_name, enabled, status, last_error, last_checked_at';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { isConfigured } = getSupabasePublicConfig();
  if (!isConfigured) {
    return NextResponse.json(
      { error: 'Supabase is not configured.' },
      { status: 503 }
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json({ error: 'Key ID is required.' }, { status: 400 });
  }

  let modelId: string | undefined;
  try {
    const raw = await request.text();
    if (raw.trim()) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (typeof parsed.modelId === 'string' && parsed.modelId.trim()) {
        modelId = parsed.modelId.trim();
      }
    }
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const { data: keyRecord, error: keyError } = await supabase
    .from('api_keys')
    .select('id, provider, encrypted_key, base_url')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle();

  if (keyError) {
    console.error('POST /api/keys/[id]/test (select api_keys):', {
      message: redactSecret(keyError.message ?? ''),
      code: keyError.code ?? null,
      details: keyError.details ? redactSecret(keyError.details) : null,
      hint: keyError.hint ? redactSecret(keyError.hint) : null,
    });
    return NextResponse.json(
      {
        error: 'Failed to load API key.',
        detail: redactSecret(keyError.message ?? ''),
        code: keyError.code ?? null,
      },
      { status: 500 }
    );
  }

  if (!keyRecord) {
    return NextResponse.json({ error: 'API key not found.' }, { status: 404 });
  }

  if (!isValidProvider(keyRecord.provider)) {
    return NextResponse.json(
      { error: 'Unsupported provider.' },
      { status: 400 }
    );
  }

  let modelsQuery = supabase
    .from('key_models')
    .select(SAFE_MODEL_COLUMNS)
    .eq('key_id', id)
    .eq('user_id', user.id);

  if (modelId) {
    modelsQuery = modelsQuery.eq('id', modelId);
  }

  const { data: targetModels, error: modelsError } = await modelsQuery;
  if (modelsError) {
    console.error('POST /api/keys/[id]/test (select target key_models):', {
      message: redactSecret(modelsError.message ?? ''),
      code: modelsError.code ?? null,
      details: modelsError.details ? redactSecret(modelsError.details) : null,
      hint: modelsError.hint ? redactSecret(modelsError.hint) : null,
    });
    return NextResponse.json(
      {
        error: 'Failed to load models for testing.',
        detail: redactSecret(modelsError.message ?? ''),
        code: modelsError.code ?? null,
      },
      { status: 500 }
    );
  }

  const modelsToTest = (targetModels ?? []) as KeyModelDTO[];
  if (modelsToTest.length === 0) {
    return NextResponse.json(
      { error: modelId ? 'Model not found.' : 'No models found on this key.' },
      { status: 404 }
    );
  }

  let plainKey: string;
  try {
    plainKey = decryptSecret(keyRecord.encrypted_key);
  } catch {
    return NextResponse.json(
      { error: 'Failed to decrypt stored API key.' },
      { status: 500 }
    );
  }

  const sanitize = (value?: string | null) =>
    value
      ? redactSecret(
          value.split(keyRecord.encrypted_key).join('[REDACTED]'),
          plainKey
        )
      : null;

  const provider = keyRecord.provider;
  const now = new Date().toISOString();
  let modelUpdateFailure: { detail: string; code: string | null } | null = null;

  const results: ModelTestResult[] = await runWithConcurrency(
    modelsToTest,
    3,
    async (modelRow) => {
      const outcome = await testModel(
        provider,
        plainKey,
        modelRow.model_name,
        keyRecord.base_url
      );

      const cleanMessage = redactSecret(outcome.message, plainKey);
      const cleanOutcome = { ...outcome, message: cleanMessage };
      const status: VerificationStatus = cleanOutcome.ok ? 'active' : 'failed';
      const storedError = cleanOutcome.ok
        ? null
        : formatModelError(cleanOutcome);

      const { error: modelUpdateError } = await supabase
        .from('key_models')
        .update({
          status,
          last_error: storedError,
          last_checked_at: now,
        })
        .eq('id', modelRow.id)
        .eq('user_id', user.id);

      if (modelUpdateError) {
        console.error('POST /api/keys/[id]/test (update key_models):', {
          message: sanitize(modelUpdateError.message) ?? '',
          code: modelUpdateError.code ?? null,
          details: sanitize(modelUpdateError.details),
          hint: sanitize(modelUpdateError.hint),
        });
        if (!modelUpdateFailure) {
          modelUpdateFailure = {
            detail: sanitize(modelUpdateError.message) ?? '',
            code: modelUpdateError.code ?? null,
          };
        }
      }

      return {
        model: modelRow.model_name,
        modelId: modelRow.id,
        ok: cleanOutcome.ok,
        category: cleanOutcome.category,
        httpStatus: cleanOutcome.httpStatus,
        message: cleanMessage,
        latencyMs: cleanOutcome.latencyMs,
      };
    }
  );

  if (modelUpdateFailure) {
    const failure: { detail: string; code: string | null } = modelUpdateFailure;
    return NextResponse.json(
      {
        error: 'Failed to save model test results.',
        detail: failure.detail,
        code: failure.code,
      },
      { status: 500 }
    );
  }

  const { data: allKeyModels, error: allModelsError } = await supabase
    .from('key_models')
    .select(SAFE_MODEL_COLUMNS)
    .eq('key_id', id)
    .eq('user_id', user.id)
    .order('model_name', { ascending: true });

  if (allModelsError) {
    console.error('POST /api/keys/[id]/test (select all key_models):', {
      message: sanitize(allModelsError.message) ?? '',
      code: allModelsError.code ?? null,
      details: sanitize(allModelsError.details),
      hint: sanitize(allModelsError.hint),
    });
    return NextResponse.json(
      {
        error: 'Failed to reload models after testing.',
        detail: sanitize(allModelsError.message) ?? '',
        code: allModelsError.code ?? null,
      },
      { status: 500 }
    );
  }

  const latestModels = (allKeyModels ?? []) as KeyModelDTO[];
  const hasActive = latestModels.some((m) => m.status === 'active');
  const firstFailed = latestModels.find((m) => m.status === 'failed');

  let keyStatus: VerificationStatus = 'unverified';
  let keyLastError: string | null = null;

  if (hasActive) {
    keyStatus = 'active';
    keyLastError = null;
  } else if (firstFailed) {
    keyStatus = 'failed';
    keyLastError = firstFailed.last_error;
  }

  const { error: keyUpdateError } = await supabase
    .from('api_keys')
    .update({
      status: keyStatus,
      last_error: keyLastError,
      last_checked_at: now,
    })
    .eq('id', id)
    .eq('user_id', user.id);

  if (keyUpdateError) {
    console.error('POST /api/keys/[id]/test (update api_keys):', {
      message: sanitize(keyUpdateError.message) ?? '',
      code: keyUpdateError.code ?? null,
      details: sanitize(keyUpdateError.details),
      hint: sanitize(keyUpdateError.hint),
    });
    return NextResponse.json(
      {
        error: 'Failed to update API key status.',
        detail: sanitize(keyUpdateError.message) ?? '',
        code: keyUpdateError.code ?? null,
      },
      { status: 500 }
    );
  }

  return NextResponse.json({
    results,
    keyStatus,
    keyLastError,
    lastCheckedAt: now,
    models: latestModels,
  });
}
