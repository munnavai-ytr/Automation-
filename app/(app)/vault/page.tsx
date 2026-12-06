import VaultClient from '@/components/vault/VaultClient';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function VaultPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return null;
  }

  const { data } = await supabase
    .from('api_keys')
    .select(
      'id, user_id, label, provider, base_url, key_hint, selected_models, model_status, is_active, priority, created_at, updated_at'
    )
    .eq('user_id', user.id)
    .order('priority', { ascending: true })
    .order('created_at', { ascending: false });

  return <VaultClient initialKeys={data ?? []} />;
}
