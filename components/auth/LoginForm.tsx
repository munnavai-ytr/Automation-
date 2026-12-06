'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, CheckCircle2, KeyRound, Mail, AlertCircle, Loader2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

interface LoginFormProps {
  isSupabaseConfigured: boolean;
  initialError?: string | null;
  nextPath?: string;
}

type AuthMode = 'magic' | 'password';
type PasswordAction = 'signin' | 'signup';

export default function LoginForm({
  isSupabaseConfigured,
  initialError,
  nextPath = '/dashboard',
}: LoginFormProps) {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>('magic');
  const [passwordAction, setPasswordAction] = useState<PasswordAction>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!isSupabaseConfigured) {
      setError(
        'Supabase environment variables are not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.'
      );
      return;
    }

    setError(null);
    setNotice(null);
    setLoading(true);

    try {
      const supabase = createClient();
      const origin = window.location.origin;
      const safeNext = nextPath.startsWith('/') && !nextPath.startsWith('//') ? nextPath : '/dashboard';
      const redirectTo = `${origin}/api/auth/callback?next=${encodeURIComponent(safeNext)}`;

      if (mode === 'magic') {
        const { error: otpError } = await supabase.auth.signInWithOtp({
          email: email.trim(),
          options: {
            emailRedirectTo: redirectTo,
          },
        });
        if (otpError) {
          setError(otpError.message);
        } else {
          setNotice(`Magic sign-in link sent to ${email.trim()}. Check your inbox.`);
        }
      } else if (passwordAction === 'signin') {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInError) {
          setError(signInError.message);
        } else {
          router.push(safeNext);
          router.refresh();
        }
      } else {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: redirectTo,
          },
        });
        if (signUpError) {
          setError(signUpError.message);
        } else if (data.session) {
          router.push(safeNext);
          router.refresh();
        } else {
          setNotice(
            `Confirmation email sent to ${email.trim()}. Click the link inside to finish creating your account.`
          );
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#121521] p-6 shadow-2xl shadow-black/40 sm:p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-white">
          Automation
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
          Sign in to your personal multi-AI agent control center.
        </p>
      </div>

      {!isSupabaseConfigured && (
        <div className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-200">
          Supabase is not configured in this environment. Set{' '}
          <code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code> and{' '}
          <code className="font-mono">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to enable sign-in.
        </div>
      )}

      <div
        role="tablist"
        aria-label="Sign in method"
        className="mb-6 grid grid-cols-2 gap-1.5 rounded-xl bg-[#0B0D14] p-1 border border-white/[0.06]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'magic'}
          onClick={() => {
            setMode('magic');
            setError(null);
            setNotice(null);
          }}
          className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors whitespace-nowrap ${
            mode === 'magic'
              ? 'bg-[#6C5CE7] text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Mail className="h-4 w-4 shrink-0" />
          <span>Magic Link</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'password'}
          onClick={() => {
            setMode('password');
            setError(null);
            setNotice(null);
          }}
          className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors whitespace-nowrap ${
            mode === 'password'
              ? 'bg-[#6C5CE7] text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <KeyRound className="h-4 w-4 shrink-0" />
          <span>Password</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-sm text-red-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <span className="leading-snug">{error}</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="mb-4 flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-sm text-emerald-200"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <span className="leading-snug">{notice}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="auth-email"
            className="mb-1.5 block text-sm font-medium text-slate-300"
          >
            Email address
          </label>
          <input
            id="auth-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@domain.com"
            className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0D14] px-3.5 py-2.5 text-base text-white placeholder:text-slate-500 focus:border-[#6C5CE7] focus:outline-none focus:ring-2 focus:ring-[#6C5CE7]/30"
          />
        </div>

        {mode === 'password' && (
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label
                htmlFor="auth-password"
                className="block text-sm font-medium text-slate-300"
              >
                Password
              </label>
              <button
                type="button"
                onClick={() =>
                  setPasswordAction((prev) => (prev === 'signin' ? 'signup' : 'signin'))
                }
                className="text-xs font-medium text-[#9D91F8] hover:text-white transition-colors py-1"
              >
                {passwordAction === 'signin'
                  ? 'Need an account? Sign up'
                  : 'Already have an account? Sign in'}
              </button>
            </div>
            <input
              id="auth-password"
              type="password"
              required
              minLength={6}
              autoComplete={
                passwordAction === 'signin' ? 'current-password' : 'new-password'
              }
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0D14] px-3.5 py-2.5 text-base text-white placeholder:text-slate-500 focus:border-[#6C5CE7] focus:outline-none focus:ring-2 focus:ring-[#6C5CE7]/30"
            />
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#6C5CE7] px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-[#6C5CE7]/25 transition-all hover:bg-[#7D6FF0] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Working...</span>
            </>
          ) : (
            <>
              <span>
                {mode === 'magic'
                  ? 'Send Magic Link'
                  : passwordAction === 'signin'
                  ? 'Sign In'
                  : 'Create Account'}
              </span>
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>
    </div>
  );
}
