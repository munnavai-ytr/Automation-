import { NextRequest, NextResponse } from 'next/server';
import { decryptSecret } from '@/lib/server/encryption';
import {
  isValidProvider,
  listModels,
  ProviderRequestError,
  redactSecret,
  validateCustomBaseUrl,
} from '@/lib/server/providers';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import type { ProviderType } from '@/lib/types/database';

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
  let provider: ProviderType;
  let apiKey: string;
  let baseUrl: string | null = null;

  if (typeof payload.keyId === 'string' && payload.keyId.trim()) {
    const { data: existingKey, error: keyError } = await supabase
      .from('api_keys')
      .select('id, provider, encrypted_key, base_url')
      .eq('id', payload.keyId.trim())
      .eq('user_id', user.id)
      .maybeSingle();

    if (keyError) {
      console.error('POST /api/keys/discover (select api_keys):', {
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

    if (!existingKey) {
      return NextResponse.json({ error: 'API key not found.' }, { status: 404 });
    }

    if (!isValidProvider(existingKey.provider)) {
      return NextResponse.json(
        { error: 'Unsupported provider.' },
        { status: 400 }
      );
    }

    provider = existingKey.provider;
    baseUrl = existingKey.base_url;
    try {
      apiKey = decryptSecret(existingKey.encrypted_key);
    } catch {
      return NextResponse.json(
        { error: 'Failed to decrypt stored API key.' },
        { status: 500 }
      );
    }
  } else {
    if (!isValidProvider(payload.provider)) {
      return NextResponse.json(
        { error: 'Invalid or unsupported provider.' },
        { status: 400 }
      );
    }

    if (typeof payload.apiKey !== 'string' || !payload.apiKey.trim()) {
      return NextResponse.json(
        { error: 'API key is required.' },
        { status: 400 }
      );
    }

    provider = payload.provider;
    apiKey = payload.apiKey.trim();

    if (provider === 'custom') {
      if (typeof payload.baseUrl !== 'string' || !payload.baseUrl.trim()) {
        return NextResponse.json(
          { error: 'Base URL is required for custom providers.' },
          { status: 400 }
        );
      }
      try {
        baseUrl = await validateCustomBaseUrl(payload.baseUrl);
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
  }

  try {
    const models = await listModels(provider, apiKey, baseUrl);
    return NextResponse.json({ models });
  } catch (err) {
    if (err instanceof ProviderRequestError) {
      const status =
        err.category === 'invalid_key'
          ? 401
          : err.category === 'rate_limited' || err.category === 'quota_exceeded'
            ? 429
            : err.category === 'timeout'
              ? 504
              : 502;
      return NextResponse.json(
        {
          error: redactSecret(err.message, apiKey),
          category: err.category,
          httpStatus: err.httpStatus,
        },
        { status }
      );
    }

    return NextResponse.json(
      { error: 'Failed to discover models from provider.' },
      { status: 502 }
    );
  }
}
