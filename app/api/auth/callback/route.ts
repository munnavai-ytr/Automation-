import { NextRequest, NextResponse } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { createServerSupabaseClient } from '@/lib/supabase/server';

function getSafeNextPath(rawNext: string | null): string {
  if (!rawNext) return '/dashboard';
  if (rawNext.startsWith('/') && !rawNext.startsWith('//')) {
    return rawNext;
  }
  return '/dashboard';
}

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const tokenHash = searchParams.get('token_hash');
  const type = searchParams.get('type') as EmailOtpType | null;
  const nextPath = getSafeNextPath(searchParams.get('next'));
  const authError = searchParams.get('error_description') || searchParams.get('error');

  if (authError) {
    const errorUrl = new URL('/login', origin);
    errorUrl.searchParams.set('error', authError);
    return NextResponse.redirect(errorUrl);
  }

  try {
    const supabase = await createServerSupabaseClient();

    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) {
        const errorUrl = new URL('/login', origin);
        errorUrl.searchParams.set('error', error.message);
        return NextResponse.redirect(errorUrl);
      }
      return NextResponse.redirect(new URL(nextPath, origin));
    }

    if (tokenHash && type) {
      const { error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type,
      });
      if (error) {
        const errorUrl = new URL('/login', origin);
        errorUrl.searchParams.set('error', error.message);
        return NextResponse.redirect(errorUrl);
      }
      return NextResponse.redirect(new URL(nextPath, origin));
    }

    const errorUrl = new URL('/login', origin);
    errorUrl.searchParams.set('error', 'Missing authentication code or verification token.');
    return NextResponse.redirect(errorUrl);
  } catch (err) {
    const errorUrl = new URL('/login', origin);
    errorUrl.searchParams.set(
      'error',
      err instanceof Error ? err.message : 'Authentication callback failed.'
    );
    return NextResponse.redirect(errorUrl);
  }
}
