import { NextRequest, NextResponse } from 'next/server';
import { signOAuthState } from '@/lib/crypto';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export async function GET(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const clientId = process.env.GITHUB_CLIENT_ID?.trim();
    if (!clientId) {
      return NextResponse.json(
        {
          error:
            'GITHUB_CLIENT_ID is not configured in environment variables.',
        },
        { status: 500 }
      );
    }

    const baseUrl =
      process.env.APP_URL?.trim() ||
      process.env.NEXT_PUBLIC_APP_URL?.trim() ||
      new URL(request.url).origin;

    const redirectUri =
      process.env.GITHUB_REDIRECT_URI?.trim() ||
      `${baseUrl.replace(/\/+$/, '')}/api/github/callback`;

    const state = signOAuthState(user.id);

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'repo read:user',
      state,
    });

    const url = `https://github.com/login/oauth/authorize?${params.toString()}`;
    return NextResponse.json({ url, redirectUri });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to build GitHub OAuth URL' },
      { status: 500 }
    );
  }
}
