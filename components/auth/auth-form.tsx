'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { motion, useReducedMotion } from 'motion/react';
import { Boxes, Eye, EyeOff, MailCheck, AlertTriangle } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import {
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  GlassCard,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';

export interface AuthFormProps {
  mode: 'login' | 'signup';
  isSupabaseConfigured: boolean;
}

function sanitizeNextPath(nextPath: string | null): string {
  if (!nextPath || !nextPath.startsWith('/') || nextPath.startsWith('//')) {
    return '/keys-models';
  }
  return nextPath;
}

export function AuthForm({ mode, isSupabaseConfigured }: AuthFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const prefersReducedMotion = useReducedMotion();

  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [pendingConfirmationEmail, setPendingConfirmationEmail] =
    React.useState<string | null>(null);

  const isSignup = mode === 'signup';
  const nextPath = sanitizeNextPath(searchParams.get('next'));

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (!isSupabaseConfigured) {
      setErrorMessage(
        'Supabase environment variables are not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.'
      );
      return;
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }

    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters.');
      return;
    }

    if (isSignup && password !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }

    setSubmitting(true);

    try {
      const supabase = createClient();

      if (isSignup) {
        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        });

        if (error) {
          setErrorMessage(error.message);
          toast({
            title: 'Sign up failed',
            description: error.message,
            variant: 'error',
          });
          setSubmitting(false);
          return;
        }

        if (data.session) {
          toast({
            title: 'Account created',
            description: 'Welcome to AgentForge.',
            variant: 'success',
          });
          router.push('/keys-models');
          router.refresh();
          return;
        }

        setPendingConfirmationEmail(trimmedEmail);
        toast({
          title: 'Confirmation email sent',
          description: 'Verify your email address to complete sign up.',
          variant: 'info',
        });
        setSubmitting(false);
        return;
      }

      const { error } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (error) {
        setErrorMessage(error.message);
        toast({
          title: 'Sign in failed',
          description: error.message,
          variant: 'error',
        });
        setSubmitting(false);
        return;
      }

      toast({
        title: 'Signed in',
        description: 'Welcome back to AgentForge.',
        variant: 'success',
      });
      router.push(nextPath);
      router.refresh();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unexpected authentication error.';
      setErrorMessage(message);
      toast({
        title: 'Authentication error',
        description: message,
        variant: 'error',
      });
      setSubmitting(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center px-4 py-12 bg-[#07090e]">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 h-[420px] w-[580px] rounded-full bg-indigo-600/[0.1] blur-[130px]" />
        <div className="absolute bottom-0 right-1/4 h-[320px] w-[420px] rounded-full bg-sky-500/[0.05] blur-[120px]" />
      </div>

      <motion.div
        initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{
          duration: prefersReducedMotion ? 0 : 0.22,
          ease: [0.16, 1, 0.3, 1],
        }}
        className="relative z-10 w-full max-w-md space-y-6"
      >
        <div className="flex flex-col items-center text-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-indigo-400/25 bg-gradient-to-b from-indigo-500/25 to-indigo-600/10 text-indigo-300 shadow-[0_8px_24px_-6px_rgba(99,102,241,0.35)]">
            <Boxes className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-100">
              AgentForge
            </h1>
            <p className="text-sm text-slate-400">
              Personal AI agent workspace
            </p>
          </div>
        </div>

        {!isSupabaseConfigured && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.08] p-4 text-xs text-amber-200 leading-relaxed"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
            <div>
              <p className="font-medium text-amber-100">
                Supabase environment variables required
              </p>
              <p className="mt-1 text-amber-200/80">
                Set <span className="font-mono">NEXT_PUBLIC_SUPABASE_URL</span>{' '}
                and{' '}
                <span className="font-mono">
                  NEXT_PUBLIC_SUPABASE_ANON_KEY
                </span>{' '}
                to enable sign in and sign up.
              </p>
            </div>
          </div>
        )}

        {pendingConfirmationEmail ? (
          <GlassCard>
            <CardContent className="p-6 sm:p-8 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-300">
                <MailCheck className="h-5 w-5" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-lg font-semibold text-slate-100">
                  Check your inbox
                </h2>
                <p className="text-sm text-slate-400 leading-relaxed">
                  We sent a confirmation link to{' '}
                  <span className="font-medium text-slate-200">
                    {pendingConfirmationEmail}
                  </span>
                  . Confirm your email address to sign in.
                </p>
              </div>
              <div className="pt-2">
                <Link
                  href="/login"
                  className="inline-flex h-10 w-full items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.04] px-4 text-sm font-medium text-slate-200 transition-colors hover:bg-white/[0.08] hover:text-white"
                >
                  Back to sign in
                </Link>
              </div>
            </CardContent>
          </GlassCard>
        ) : (
          <GlassCard>
            <CardHeader className="border-b border-white/[0.06] pb-5">
              <CardTitle>
                {isSignup ? 'Create your account' : 'Sign in to your account'}
              </CardTitle>
              <CardDescription>
                {isSignup
                  ? 'Use your email and a password to set up your personal workspace.'
                  : 'Enter your email and password to access AgentForge.'}
              </CardDescription>
            </CardHeader>

            <CardContent className="pt-6">
              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                <Input
                  label="Email address"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={submitting}
                  required
                />

                <Input
                  label="Password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isSignup ? 'new-password' : 'current-password'}
                  placeholder="Minimum 6 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting}
                  required
                  rightElement={
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword ? 'Hide password' : 'Show password'
                      }
                      className="rounded-md p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-slate-200 transition-colors cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  }
                />

                {isSignup && (
                  <Input
                    label="Confirm password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Re-enter your password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    disabled={submitting}
                    required
                  />
                )}

                {errorMessage && (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-500/30 bg-red-500/[0.08] px-3.5 py-2.5 text-xs text-red-300 leading-relaxed"
                  >
                    {errorMessage}
                  </div>
                )}

                <Button
                  type="submit"
                  loading={submitting}
                  disabled={!isSupabaseConfigured}
                  className="w-full h-11 mt-2"
                >
                  {isSignup ? 'Create account' : 'Sign in'}
                </Button>
              </form>

              <div className="mt-6 border-t border-white/[0.06] pt-5 text-center text-xs text-slate-400">
                {isSignup ? (
                  <>
                    Already have an account?{' '}
                    <Link
                      href="/login"
                      className="font-medium text-indigo-300 hover:text-indigo-200 transition-colors"
                    >
                      Sign in
                    </Link>
                  </>
                ) : (
                  <>
                    Need an account?{' '}
                    <Link
                      href="/signup"
                      className="font-medium text-indigo-300 hover:text-indigo-200 transition-colors"
                    >
                      Create one
                    </Link>
                  </>
                )}
              </div>
            </CardContent>
          </GlassCard>
        )}
      </motion.div>
    </div>
  );
}
