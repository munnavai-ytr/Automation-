import { NextRequest, NextResponse } from 'next/server';
import { encryptSecret } from '@/lib/server/encryption';
import {
  isValidProvider,
  redactSecret,
  runWithConcurrency,
  testModel,
  validateCustomBaseUrl,
} from '@/lib/server/providers';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import type {
  ApiKeyDTO,
  KeyModelDTO,
  ModelTestResult,
} from '@/lib/types/database';

const SAFE_KEY_COLUMNS =
  'id, user_id, provider, label, key_hint, base_url, status, last_error, last_checked_at, created_at';
const SAFE_MODEL_COLUMNS =
  'id, key_id, user_id, model_name, enabled, status, last_error, last_checked_at';

export async function GET() {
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

  const { data: keysData, error: keysError } = await supabase
    .from('api_keys')
    .select(SAFE_KEY_COLUMNS)
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  if (keysError) {
    console.error('GET /api/keys (select api_keys):', {
      message: redactSecret(keysError.message ?? ''),
      code: keysError.code ?? null,
      details: keysError.details ? redactSecret(keysError.details) : null,
      hint: keysError.hint ? redactSecret(keysError.hint) : null,
    });
    return NextResponse.json(
      {
        error: 'Failed to load API keys.',
        detail: redactSecret(keysError.message ?? ''),
        code: keysError.code ?? null,
      },
      { status: 500 }
    );
  }

  const { data: modelsData, error: modelsError } = await supabase
    .from('key_models')
    .select(SAFE_MODEL_COLUMNS)
    .eq('user_id', user.id)
    .order('model_name', { ascending: true });

  if (modelsError) {
    console.error('GET /api/keys (select key_models):', {
      message: redactSecret(modelsError.message ?? ''),
      code: modelsError.code ?? null,
      details: modelsError.details ? redactSecret(modelsError.details) : null,
      hint: modelsError.hint ? redactSecret(modelsError.hint) : null,
    });
    return NextResponse.json(
      {
        error: 'Failed to load key models.',
        detail: redactSecret(modelsError.message ?? ''),
        code: modelsError.code ?? null,
      },
      { status: 500 }
    );
  }

  const modelsByKey = new Map<string, KeyModelDTO[]>();
  for (const model of (modelsData ?? []) as KeyModelDTO[]) {
    const list = modelsByKey.get(model.key_id) ?? [];
    list.push(model);
    modelsByKey.set(model.key_id, list);
  }

  const keys: ApiKeyDTO[] = (keysData ?? []).map((key) => ({
    ...(key as Omit<ApiKeyDTO, 'models'>),
    models: modelsByKey.get(key.id) ?? [],
  }));

  return NextResponse.json({ keys });
}

export async function POST(request: NextRequest) {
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

  if (!isValidProvider(payload.provider)) {
    return NextResponse.json(
      { error: 'Invalid or unsupported provider.' },
      { status: 400 }
    );
  }
  const provider = payload.provider;

  const rawLabel = typeof payload.label === 'string' ? payload.label.trim() : '';
  if (!rawLabel || rawLabel.length > 80) {
    return NextResponse.json(
      { error: 'Label is required and must be 80 characters or fewer.' },
      { status: 400 }
    );
  }

  const rawKey = typeof payload.apiKey === 'string' ? payload.apiKey.trim() : '';
  if (rawKey.length < 6) {
    return NextResponse.json(
      { error: 'A valid API key is required.' },
      { status: 400 }
    );
  }

  let normalizedBaseUrl: string | null = null;
  if (provider === 'custom') {
    if (typeof payload.baseUrl !== 'string' || !payload.baseUrl.trim()) {
      return NextResponse.json(
        { error: 'Base URL is required for custom providers.' },
        { status: 400 }
      );
    }
    try {
      normalizedBaseUrl = await validateCustomBaseUrl(payload.baseUrl);
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error ? err.message : 'Invalid custom Base URL.',
        },
        { status: 400 }
      );
    }
  }

  if (!Array.isArray(payload.models) || payload.models.length === 0) {
    return NextResponse.json(
      { error: 'Select at least one model to verify.' },
      { status: 400 }
    );
  }

  const uniqueModels = Array.from(
    new Set(
      payload.models
        .filter((m): m is string => typeof m === 'string')
        .map((m) => m.trim())
        .filter((m) => m.length > 0)
    )
  ).slice(0, 40);

  if (uniqueModels.length === 0) {
    return NextResponse.json(
      { error: 'Select at least one valid model.' },
      { status: 400 }
    );
  }

  let encryptedKey: string;
  try {
    encryptedKey = encryptSecret(rawKey);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Server encryption configuration error.',
      },
      { status: 500 }
    );
  }

  const results: ModelTestResult[] = await runWithConcurrency(
    uniqueModels,
    3,
    async (model) => {
      const outcome = await testModel(
        provider,
        rawKey,
        model,
        normalizedBaseUrl
      );
      return {
        model,
        ok: outcome.ok,
        category: outcome.category,
        httpStatus: outcome.httpStatus,
        message: redactSecret(outcome.message, rawKey),
        latencyMs: outcome.latencyMs,
      };
    }
  );

  const passingResults = results.filter((r) => r.ok);

  if (passingResults.length === 0) {
    return NextResponse.json(
      {
        saved: false,
        key: null,
        results,
      },
      { status: 200 }
    );
  }

  const now = new Date().toISOString();
  const keyHint = rawKey.slice(-4);

  const sanitize = (value?: string | null) =>
    value ? redactSecret(value.split(encryptedKey).join('[REDACTED]'), rawKey) : null;

  const { data: insertedKey, error: insertKeyError } = await supabase
    .from('api_keys')
    .insert({
      user_id: user.id,
      provider,
      label: rawLabel,
      encrypted_key: encryptedKey,
      key_hint: keyHint,
      base_url: normalizedBaseUrl,
      status: 'active',
      last_error: null,
      last_checked_at: now,
    })
    .select(SAFE_KEY_COLUMNS)
    .single();

  if (insertKeyError) {
    console.error('POST /api/keys (insert api_keys):', {
      message: sanitize(insertKeyError.message) ?? '',
      code: insertKeyError.code ?? null,
      details: sanitize(insertKeyError.details),
      hint: sanitize(insertKeyError.hint),
    });
    return NextResponse.json(
      {
        error: 'Failed to save API key.',
        detail: sanitize(insertKeyError.message) ?? '',
        code: insertKeyError.code ?? null,
      },
      { status: 500 }
    );
  }

  if (!insertedKey) {
    console.error('POST /api/keys (insert api_keys):', {
      message: 'Insert returned no row.',
      code: null,
      details: null,
      hint: null,
    });
    return NextResponse.json(
      {
        error: 'Failed to save API key.',
        detail: 'Insert returned no row.',
        code: null,
      },
      { status: 500 }
    );
  }

  const modelRows = passingResults.map((item) => ({
    key_id: insertedKey.id,
    user_id: user.id,
    model_name: item.model,
    enabled: true,
    status: 'active' as const,
    last_error: null,
    last_checked_at: now,
  }));

  const { data: insertedModels, error: insertModelsError } = await supabase
    .from('key_models')
    .insert(modelRows)
    .select(SAFE_MODEL_COLUMNS);

  if (insertModelsError) {
    console.error('POST /api/keys (insert key_models):', {
      message: sanitize(insertModelsError.message) ?? '',
      code: insertModelsError.code ?? null,
      details: sanitize(insertModelsError.details),
      hint: sanitize(insertModelsError.hint),
    });

    const { error: rollbackError } = await supabase
      .from('api_keys')
      .delete()
      .eq('id', insertedKey.id)
      .eq('user_id', user.id);

    if (rollbackError) {
      console.error('POST /api/keys (rollback delete api_keys):', {
        message: sanitize(rollbackError.message) ?? '',
        code: rollbackError.code ?? null,
        details: sanitize(rollbackError.details),
        hint: sanitize(rollbackError.hint),
      });
    }

    return NextResponse.json(
      {
        error: 'Failed to save verified models.',
        detail: sanitize(insertModelsError.message) ?? '',
        code: insertModelsError.code ?? null,
      },
      { status: 500 }
    );
  }

  const savedKey: ApiKeyDTO = {
    ...(insertedKey as Omit<ApiKeyDTO, 'models'>),
    models: (insertedModels ?? []) as KeyModelDTO[],
  };

  return NextResponse.json(
    {
      saved: true,
      key: savedKey,
      results,
    },
    { status: 201 }
  );
}
