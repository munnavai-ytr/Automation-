import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getOrCreateAgentConfig } from '@/lib/ai/orchestrator';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import type { Database, ProviderId } from '@/types/database';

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

const updateSettingsSchema = z.object({
  concurrent_limit: z.number().int().min(1).max(20).optional(),
  auto_failover: z.boolean().optional(),
  provider_priority: z.array(z.enum(PROVIDER_VALUES)).min(1).optional(),
  system_prompt: z.string().trim().min(1).max(4000).optional(),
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

    const [config, githubRes] = await Promise.all([
      getOrCreateAgentConfig(supabase, user.id),
      supabase
        .from('github_connections')
        .select('id, user_id, github_user_id, github_username, avatar_url, scopes, created_at, updated_at')
        .eq('user_id', user.id)
        .maybeSingle(),
    ]);

    return NextResponse.json({
      config,
      githubConnection: githubRes.data ?? null,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load settings' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await getOrCreateAgentConfig(supabase, user.id);

    const body = await request.json();
    const parsed = updateSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid settings payload' },
        { status: 400 }
      );
    }

    const updates: Database['public']['Tables']['agent_configs']['Update'] = {};
    if (parsed.data.concurrent_limit !== undefined) {
      updates.concurrent_limit = parsed.data.concurrent_limit;
    }
    if (parsed.data.auto_failover !== undefined) {
      updates.auto_failover = parsed.data.auto_failover;
    }
    if (parsed.data.provider_priority !== undefined) {
      updates.provider_priority = Array.from(
        new Set(parsed.data.provider_priority)
      ) as ProviderId[];
    }
    if (parsed.data.system_prompt !== undefined) {
      updates.system_prompt = parsed.data.system_prompt;
    }

    const { data, error } = await supabase
      .from('agent_configs')
      .update(updates)
      .eq('user_id', user.id)
      .select('*')
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message ?? 'Failed to save settings' },
        { status: 500 }
      );
    }

    return NextResponse.json({ config: data });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update settings' },
      { status: 500 }
    );
  }
}
