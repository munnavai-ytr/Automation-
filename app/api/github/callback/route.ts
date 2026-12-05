import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient, createServiceRoleClient } from "@/lib/supabase/server";
import { encryptSecret } from "@/lib/crypto/vault";
import { getAuthenticatedUser } from "@/lib/github/client";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");

  const cookieStore = await cookies();
  const expectedState = cookieStore.get("gh_oauth_state")?.value;

  if (!code || !state || state !== expectedState) {
    return NextResponse.redirect(`${origin}/github?error=invalid_state`);
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(`${origin}/login`);

  // Exchange code for access token.
  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: process.env.GITHUB_CLIENT_ID,
      client_secret: process.env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: process.env.NEXT_PUBLIC_GITHUB_REDIRECT_URI,
    }),
  });

  const tokenData = await tokenRes.json();
  if (!tokenRes.ok || tokenData.error || !tokenData.access_token) {
    return NextResponse.redirect(
      `${origin}/github?error=${encodeURIComponent(tokenData.error_description || "token_exchange_failed")}`
    );
  }

  const accessToken: string = tokenData.access_token;
  const scopes: string[] = (tokenData.scope || "").split(",").filter(Boolean);

  const ghUser = await getAuthenticatedUser(accessToken);
  const { ciphertext, iv } = encryptSecret(accessToken);

  const admin = createServiceRoleClient();
  await admin.from("github_connections").upsert(
    {
      user_id: user.id,
      github_username: ghUser.login,
      github_user_id: ghUser.id,
      encrypted_token: ciphertext,
      iv,
      scopes,
    },
    { onConflict: "user_id" }
  );

  const response = NextResponse.redirect(`${origin}/github?connected=1`);
  response.cookies.delete("gh_oauth_state");
  return response;
}
