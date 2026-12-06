import { NextRequest, NextResponse } from 'next/server';
import { redactSecret } from '@/lib/server/providers';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';

const SAFE_MODEL_COLUMNS =
  'id, key_id, user_id, model_name, enabled, status, last_error, last_checked_at';

export async function PATCH(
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
    return NextResponse.json({ error: 'Model ID is required.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  if (
    !body ||
    typeof body !== 'object' ||
    typeof (body as Record<string, unknown>).enabled !== 'boolean'
  ) {
    return NextResponse.json(
      { error: 'enabled must be a boolean.' },
      { status: 400 }
    );
  }

  const enabled = (body as Record<string, boolean>).enabled;

  const { data: updated, error: updateError } = await supabase
    .from('key_models')
    .update({ enabled })
    .eq('id', id)
    .eq('user_id', user.id)
    .select(SAFE_MODEL_COLUMNS)
    .maybeSingle();

  if (updateError) {
    console.error('PATCH /api/key-models/[id] (update key_models):', {
      message: redactSecret(updateError.message ?? ''),
      code: updateError.code ?? null,
      details: updateError.details ? redactSecret(updateError.details) : null,
      hint: updateError.hint ? redactSecret(updateError.hint) : null,
    });
    return NextResponse.json(
      {
        error: 'Failed to update model status.',
        detail: redactSecret(updateError.message ?? ''),
        code: updateError.code ?? null,
      },
      { status: 500 }
    );
  }

  if (!updated) {
    return NextResponse.json({ error: 'Model not found.' }, { status: 404 });
  }

  return NextResponse.json({ model: updated });
}
