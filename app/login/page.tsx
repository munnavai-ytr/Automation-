import LoginForm from '@/components/auth/LoginForm';
import { getSupabasePublicConfig } from '@/lib/supabase/env';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  const params = await searchParams;
  const { isConfigured } = getSupabasePublicConfig();

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#0B0D14] px-4 py-10">
      <div className="mb-8 text-center">
        <p className="text-xs font-medium tracking-wide text-slate-400">
          Personal AI Orchestration
        </p>
      </div>
      <LoginForm
        isSupabaseConfigured={isConfigured}
        initialError={params.error ?? null}
        nextPath={params.next ?? '/dashboard'}
      />
    </main>
  );
}
