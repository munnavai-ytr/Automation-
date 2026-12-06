import { NextRequest, NextResponse } from 'next/server';
import { decryptSecret } from '@/lib/server/encryption';
import {
  isValidProvider,
  redactSecret,
  runWithConcurrency,
  testModel,
} from '@/lib/server/providers';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import type { KeyModelDTO, ModelTestResult } from '@/lib/types/database';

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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const payload = body as Record<string, unknown>;
  if (!Array.isArray(payload.models) || payload.models.length === 0) {
    return NextResponse.json(
      { error: 'Select at least one model to add.' },
      { status: 400 }
    );
  }

  const { data: keyRecord, error: keyError } = await supabase
    .from('api_keys')
    .select('id, provider, encrypted_key, base_url')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle();

  if (keyError) {
    console.error('POST /api/keys/[id]/models (select api_keys):', {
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

  const { data: existingModels, error: existingError } = await supabase
    .from('key_models')
    .select('model_name')
    .eq('key_id', id)
    .eq('user_id', user.id);

  if (existingError) {
    console.error('POST /api/keys/[id]/models (select key_models):', {
      message: redactSecret(existingError.message ?? ''),
      code: existingError.code ?? null,
      details: existingError.details
        ? redactSecret(existingError.details)
        : null,
      hint: existingError.hint ? redactSecret(existingError.hint) : null,
    });
    return NextResponse.json(
      {
        error: 'Failed to check existing models.',
        detail: redactSecret(existingError.message ?? ''),
        code: existingError.code ?? null,
      },
      { status: 500 }
    );
  }

  const existingSet = new Set(
    (existingModels ?? []).map((m) => m.model_name)
  );
  const candidateModels = Array.from(
    new Set(
      payload.models
        .filter((m): m is string => typeof m === 'string')
        .map((m) => m.trim())
        .filter((m) => m.length > 0 && !existingSet.has(m))
    )
  ).slice(0, 40);

  if (candidateModels.length === 0) {
    return NextResponse.json(
      { error: 'Selected models are already added to this key.' },
      { status: 400 }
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
  const results: ModelTestResult[] = await runWithConcurrency(
    candidateModels,
    3,
    async (model) => {
      const outcome = await testModel(
        provider,
        plainKey,
        model,
        keyRecord.base_url
      );
      return {
        model,
        ok: outcome.ok,
        category: outcome.category,
        httpStatus: outcome.httpStatus,
        message: redactSecret(outcome.message, plainKey),
        latencyMs: outcome.latencyMs,
      };
    }
  );

  const passing = results.filter((r) => r.ok);
  const now = new Date().toISOString();

  if (passing.length === 0) {
    return NextResponse.json({
      addedModels: [],
      results,
    });
  }

  const { data: insertedModels, error: insertError } = await supabase
    .from('key_models')
    .insert(
      passing.map((item) => ({
        key_id: id,
        user_id: user.id,
        model_name: item.model,
        enabled: true,
        status: 'active' as const,
        last_error: null,
        last_checked_at: now,
      }))
    )
    .select(SAFE_MODEL_COLUMNS);

  if (insertError) {
    console.error('POST /api/keys/[id]/models (insert key_models):', {
      message: sanitize(insertError.message) ?? '',
      code: insertError.code ?? null,
      details: sanitize(insertError.details),
      hint: sanitize(insertError.hint),
    });
    return NextResponse.json(
      {
        error: 'Failed to save verified models.',
        detail: sanitize(insertError.message) ?? '',
        code: insertError.code ?? null,
      },
      { status: 500 }
    );
  }

  const { error: updateKeyError } = await supabase
    .from('api_keys')
    .update({
      status: 'active',
      last_error: null,
      last_checked_at: now,
    })
    .eq('id', id)
    .eq('user_id', user.id);

  if (updateKeyError) {
    console.error('POST /api/keys/[id]/models (update api_keys):', {
      message: sanitize(updateKeyError.message) ?? '',
      code: updateKeyError.code ?? null,
      details: sanitize(updateKeyError.details),
      hint: sanitize(updateKeyError.hint),
    });
    return NextResponse.json(
      {
        error: 'Failed to update API key status.',
        detail: sanitize(updateKeyError.message) ?? '',
        code: updateKeyError.code ?? null,
      },
      { status: 500 }
    );
  }

  return NextResponse.json({
    addedModels: (insertedModels ?? []) as KeyModelDTO[],
    results,
  });
}
