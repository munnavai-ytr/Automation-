import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { encryptSecret, makeKeyHint } from '@/lib/crypto';
import { validateSafeExternalBaseUrl, ProviderCallError } from '@/lib/ai/adapters';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import type { Database, ModelStatusMap } from '@/types/database';

const updateKeySchema = z.object({
  label: z.string().trim().min(1).max(80).optional(),
  apiKey: z.string().trim().min(4).max(512).optional(),
  baseUrl: z.string().trim().max(300).optional().nullable(),
  selectedModels: z.array(z.string().trim().min(1).max(120)).min(1).optional(),
  isActive: z.boolean().optional(),
  priority: z.number().int().min(0).max(999).optional(),
});

export async function PATCH(
  request: NextRequest,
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

    const { data: existing, error: findError } = await supabase
      .from('api_keys')
      .select('*')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle();

    if (findError || !existing) {
      return NextResponse.json({ error: 'API key not found' }, { status: 404 });
    }

    const body = await request.json();
    const parsed = updateKeySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid update payload' },
        { status: 400 }
      );
    }

    const updates: Database['public']['Tables']['api_keys']['Update'] = {};
    if (parsed.data.label !== undefined) updates.label = parsed.data.label;
    if (parsed.data.isActive !== undefined) updates.is_active = parsed.data.isActive;
    if (parsed.data.priority !== undefined) updates.priority = parsed.data.priority;

    if (parsed.data.apiKey) {
      updates.encrypted_key = encryptSecret(parsed.data.apiKey);
      updates.key_hint = makeKeyHint(parsed.data.apiKey);
    }

    if (parsed.data.baseUrl !== undefined) {
      if (parsed.data.baseUrl) {
        try {
          updates.base_url = validateSafeExternalBaseUrl(parsed.data.baseUrl);
        } catch (err) {
          const msg = err instanceof ProviderCallError ? err.message : 'Invalid Base URL';
          return NextResponse.json({ error: msg }, { status: 400 });
        }
      } else {
        updates.base_url = null;
      }
    }

    if (parsed.data.selectedModels) {
      const uniqueModels = Array.from(new Set(parsed.data.selectedModels));
      const nextStatus: ModelStatusMap = {};
      for (const m of uniqueModels) {
        nextStatus[m] = existing.model_status?.[m] ?? { status: 'untested' };
      }
      updates.selected_models = uniqueModels;
      updates.model_status = nextStatus;
    }

    const { data, error } = await supabase
      .from('api_keys')
      .update(updates)
      .eq('id', id)
      .eq('user_id', user.id)
      .select(
        'id, user_id, label, provider, base_url, key_hint, selected_models, model_status, is_active, priority, created_at, updated_at'
      )
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message ?? 'Failed to update key' },
        { status: 500 }
      );
    }

    return NextResponse.json({ key: data });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update key' },
      { status: 500 }
    );
  }
}

export async function DELETE(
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

    const { error } = await supabase
      .from('api_keys')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ deleted: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to delete key' },
      { status: 500 }
    );
  }
}
