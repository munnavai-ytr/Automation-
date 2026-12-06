import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { encryptSecret, makeKeyHint } from '@/lib/crypto';
import { validateSafeExternalBaseUrl, ProviderCallError } from '@/lib/ai/adapters';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import type { ModelStatusMap, ProviderId } from '@/types/database';

const PROVIDER_VALUES = [
  'gemini',
  'openrouter',
  'deepseek',
  'openai',
  'anthropic',
  'groq',
  'mistral',
  'custom',
] as const;

const createKeySchema = z.object({
  label: z.string().trim().min(1, 'Label is required').max(80),
  provider: z.enum(PROVIDER_VALUES),
  apiKey: z.string().trim().min(4, 'API key is too short').max(512),
  baseUrl: z.string().trim().max(300).optional().nullable(),
  selectedModels: z.array(z.string().trim().min(1).max(120)).min(1, 'Select at least one model'),
  priority: z.number().int().min(0).max(999).optional(),
});

export async function GET() {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data, error } = await supabase
      .from('api_keys')
      .select(
        'id, user_id, label, provider, base_url, key_hint, selected_models, model_status, is_active, priority, created_at, updated_at'
      )
      .eq('user_id', user.id)
      .order('priority', { ascending: true })
      .order('created_at', { ascending: false });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ keys: data ?? [] });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch keys' },
      { status: 500 }
    );
  }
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

    const body = await request.json();
    const parsed = createKeySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid input' },
        { status: 400 }
      );
    }

    const { label, provider, apiKey, baseUrl, selectedModels, priority } = parsed.data;
    let normalizedBaseUrl: string | null = null;

    if (provider === 'custom') {
      if (!baseUrl) {
        return NextResponse.json(
          { error: 'Base URL is required for Custom OpenAI-compatible providers.' },
          { status: 400 }
        );
      }
      try {
        normalizedBaseUrl = validateSafeExternalBaseUrl(baseUrl);
      } catch (err) {
        const msg = err instanceof ProviderCallError ? err.message : 'Invalid Base URL';
        return NextResponse.json({ error: msg }, { status: 400 });
      }
    } else if (baseUrl) {
      try {
        normalizedBaseUrl = validateSafeExternalBaseUrl(baseUrl);
      } catch (err) {
        const msg = err instanceof ProviderCallError ? err.message : 'Invalid Base URL';
        return NextResponse.json({ error: msg }, { status: 400 });
      }
    }

    const uniqueModels = Array.from(new Set(selectedModels.map((m) => m.trim())));
    const initialStatus: ModelStatusMap = {};
    for (const model of uniqueModels) {
      initialStatus[model] = { status: 'untested' };
    }

    const encryptedKey = encryptSecret(apiKey);
    const keyHint = makeKeyHint(apiKey);

    const { data, error } = await supabase
      .from('api_keys')
      .insert({
        user_id: user.id,
        label,
        provider: provider as ProviderId,
        base_url: normalizedBaseUrl,
        encrypted_key: encryptedKey,
        key_hint: keyHint,
        selected_models: uniqueModels,
        model_status: initialStatus,
        is_active: true,
        priority: priority ?? 0,
      })
      .select(
        'id, user_id, label, provider, base_url, key_hint, selected_models, model_status, is_active, priority, created_at, updated_at'
      )
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message ?? 'Failed to store API key' },
        { status: 500 }
      );
    }

    return NextResponse.json({ key: data }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to store API key' },
      { status: 500 }
    );
  }
}
