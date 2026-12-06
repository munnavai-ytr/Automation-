import { NextRequest, NextResponse } from 'next/server';
import { encryptSecret, verifyOAuthState } from '@/lib/crypto';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { createServerSupabaseClient } from '@/lib/supabase/server';

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderPopupHtml(success: boolean, message: string, username?: string) {
  const payload = JSON.stringify(
    success
      ? { type: 'GITHUB_OAUTH_SUCCESS', username: username ?? '' }
      : { type: 'GITHUB_OAUTH_ERROR', error: message }
  );

  return new NextResponse(
    `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>GitHub Connection</title>
    <style>
      body {
        margin: 0;
        font-family: system-ui, -apple-system, sans-serif;
        background: #0b0d14;
        color: #f1f5f9;
        display: flex;
        min-height: 100vh;
        align-items: center;
        justify-content: center;
        padding: 24px;
        text-align: center;
      }
      .box {
        max-width: 380px;
        background: #121521;
        border: 1px solid rgba(255,255,255,0.1);
        border-radius: 16px;
        padding: 24px;
      }
      p { color: #94a3b8; font-size: 14px; line-height: 1.5; }
    </style>
  </head>
  <body>
    <div class="box">
      <h2 style="margin:0 0 8px 0;font-size:18px;">${
        success ? 'GitHub Connected' : 'GitHub Connection Failed'
      }</h2>
      <p>${escapeHtml(message)}</p>
    </div>
    <script>
      (function () {
        var msg = ${payload};
        if (window.opener) {
          window.opener.postMessage(msg, '*');
          setTimeout(function () { window.close(); }, 350);
        } else {
          window.location.href = ${
            success ? "'/github?connected=1'" : "'/github?error=oauth_failed'"
          };
        }
      })();
    </script>
  </body>
</html>`,
    {
      status: success ? 200 : 400,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    }
  );
}

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const oauthError = searchParams.get('error_description') || searchParams.get('error');

  if (oauthError) {
    return renderPopupHtml(false, oauthError);
  }
  if (!code || !state) {
    return renderPopupHtml(false, 'Missing authorization code or state parameter.');
  }

  const verifiedState = verifyOAuthState(state);
  if (!verifiedState) {
    return renderPopupHtml(false, 'Invalid or expired OAuth state. Please try connecting again.');
  }

  const clientId = process.env.GITHUB_CLIENT_ID?.trim();
  const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return renderPopupHtml(false, 'GitHub OAuth environment variables are not configured.');
  }

  const baseUrl =
    process.env.APP_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    origin;
  const redirectUri =
    process.env.GITHUB_REDIRECT_URI?.trim() ||
    `${baseUrl.replace(/\/+$/, '')}/api/github/callback`;

  try {
    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: redirectUri,
      }),
    });

    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      scope?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenJson.access_token) {
      return renderPopupHtml(
        false,
        tokenJson.error_description || tokenJson.error || 'Failed to exchange GitHub code.'
      );
    }

    const userRes = await fetch('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${tokenJson.access_token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'Automation-Control-Center',
      },
    });

    if (!userRes.ok) {
      return renderPopupHtml(false, 'Failed to fetch GitHub user profile.');
    }

    const ghUser = (await userRes.json()) as {
      id: number;
      login: string;
      avatar_url?: string;
    };

    const encryptedToken = encryptSecret(tokenJson.access_token);

    // Prefer admin client (works in popup even if iframe cookie isolation applies),
    // with fallback to session client if service role key is not set.
    let dbErrorMessage: string | null = null;
    if (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
      const admin = createAdminSupabaseClient();
      const { error } = await admin.from('github_connections').upsert(
        {
          user_id: verifiedState.userId,
          github_user_id: ghUser.id,
          github_username: ghUser.login,
          avatar_url: ghUser.avatar_url ?? null,
          encrypted_token: encryptedToken,
          scopes: tokenJson.scope ?? null,
        },
        { onConflict: 'user_id' }
      );
      if (error) dbErrorMessage = error.message;
    } else {
      const supabase = await createServerSupabaseClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user || user.id !== verifiedState.userId) {
        return renderPopupHtml(
          false,
          'Session mismatch. Set SUPABASE_SERVICE_ROLE_KEY or stay signed in.'
        );
      }
      const { error } = await supabase.from('github_connections').upsert(
        {
          user_id: user.id,
          github_user_id: ghUser.id,
          github_username: ghUser.login,
          avatar_url: ghUser.avatar_url ?? null,
          encrypted_token: encryptedToken,
          scopes: tokenJson.scope ?? null,
        },
        { onConflict: 'user_id' }
      );
      if (error) dbErrorMessage = error.message;
    }

    if (dbErrorMessage) {
      return renderPopupHtml(false, `Failed to save GitHub connection: ${dbErrorMessage}`);
    }

    return renderPopupHtml(
      true,
      `Connected as @${ghUser.login}. This window will close automatically.`,
      ghUser.login
    );
  } catch (err) {
    return renderPopupHtml(
      false,
      err instanceof Error ? err.message : 'Unexpected GitHub OAuth error.'
    );
  }
}
