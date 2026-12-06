import { SettingsForm } from '@/components/settings/settings-form';
import { createClient } from '@/lib/supabase/server';
import { DEFAULT_SETTINGS, type SettingsFormValues } from '@/lib/types/database';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let initialSettings: SettingsFormValues = DEFAULT_SETTINGS;
  let initiallyLoaded = false;

  if (user) {
    const { data, error } = await supabase
      .from('settings')
      .select(
        'max_parallel_agents, require_permission_for_new_agents, max_retries'
      )
      .eq('user_id', user.id)
      .limit(1)
      .maybeSingle();

    if (!error) {
      initialSettings = data ?? DEFAULT_SETTINGS;
      initiallyLoaded = true;
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1.5">
        <p className="text-xs font-medium text-indigo-300/90 tracking-wide">
          Workspace Preferences
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-slate-100 text-balance">
          Settings
        </h1>
      </div>

      <SettingsForm
        initialSettings={initialSettings}
        initiallyLoaded={initiallyLoaded}
      />
    </div>
  );
}
