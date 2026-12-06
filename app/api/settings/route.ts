import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { DEFAULT_SETTINGS, type SettingsFormValues } from '@/lib/types/database';

function validateSettingsPayload(body: unknown): {
  valid: boolean;
  data?: SettingsFormValues;
  error?: string;
} {
  if (!body || typeof body !== 'object') {
    return { valid: false, error: 'Invalid request body.' };
  }

  const record = body as Record<string, unknown>;
  const maxParallel = record.max_parallel_agents;
  const requirePermission = record.require_permission_for_new_agents;
  const maxRetries = record.max_retries;

  if (
    typeof maxParallel !== 'number' ||
    !Number.isInteger(maxParallel) ||
    maxParallel < 1 ||
    maxParallel > 50
  ) {
    return {
      valid: false,
      error: 'max_parallel_agents must be an integer between 1 and 50.',
    };
  }

  if (typeof requirePermission !== 'boolean') {
    return {
      valid: false,
      error: 'require_permission_for_new_agents must be a boolean.',
    };
  }

  if (
    typeof maxRetries !== 'number' ||
    !Number.isInteger(maxRetries) ||
    maxRetries < 0 ||
    maxRetries > 20
  ) {
    return {
      valid: false,
      error: 'max_retries must be an integer between 0 and 20.',
    };
  }

  return {
    valid: true,
    data: {
      max_parallel_agents: maxParallel,
      require_permission_for_new_agents: requirePermission,
      max_retries: maxRetries,
    },
  };
}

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

  const { data, error } = await supabase
    .from('settings')
    .select(
      'max_parallel_agents, require_permission_for_new_agents, max_retries'
    )
    .eq('user_id', user.id)
    .limit(1)
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: 'Failed to load settings.' },
      { status: 500 }
    );
  }

  return NextResponse.json({
    settings: data ?? DEFAULT_SETTINGS,
    exists: Boolean(data),
  });
}

export async function PUT(request: NextRequest) {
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

  const validation = validateSettingsPayload(body);
  if (!validation.valid || !validation.data) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const { data: existing, error: lookupError } = await supabase
    .from('settings')
    .select('user_id')
    .eq('user_id', user.id)
    .limit(1)
    .maybeSingle();

  if (lookupError) {
    return NextResponse.json(
      { error: 'Failed to check existing settings.' },
      { status: 500 }
    );
  }

  if (existing) {
    const { data: updated, error: updateError } = await supabase
      .from('settings')
      .update(validation.data)
      .eq('user_id', user.id)
      .select(
        'max_parallel_agents, require_permission_for_new_agents, max_retries'
      )
      .single();

    if (updateError) {
      return NextResponse.json(
        { error: 'Failed to update settings.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ settings: updated });
  }

  const { data: inserted, error: insertError } = await supabase
    .from('settings')
    .insert({
      user_id: user.id,
      ...validation.data,
    })
    .select(
      'max_parallel_agents, require_permission_for_new_agents, max_retries'
    )
    .single();

  if (insertError) {
    return NextResponse.json(
      { error: 'Failed to save settings.' },
      { status: 500 }
    );
  }

  return NextResponse.json({ settings: inserted });
}
