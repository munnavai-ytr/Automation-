import { redirect } from 'next/navigation';
import { AppShell } from '@/components/layout/app-shell';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isConfigured } = getSupabasePublicConfig();
  if (!isConfigured) {
    redirect('/login');
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  return (
    <AppShell userEmail={user.email ?? 'Signed-in user'}>{children}</AppShell>
  );
}
