import { Suspense } from 'react';
import { AuthForm } from '@/components/auth/auth-form';
import { getSupabasePublicConfig } from '@/lib/supabase/config';

export default function LoginPage() {
  const { isConfigured } = getSupabasePublicConfig();

  return (
    <Suspense fallback={<div className="min-h-screen bg-[#07090e]" />}>
      <AuthForm mode="login" isSupabaseConfigured={isConfigured} />
    </Suspense>
  );
}
