import { NextResponse } from "next/server";
import { createClient, createServiceRoleClient } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/crypto/vault";
import { listUserRepos } from "@/lib/github/client";

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const admin = createServiceRoleClient();
  const { data: conn } = await admin
    .from("github_connections")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!conn) {
    return NextResponse.json({ error: "GitHub not connected" }, { status: 400 });
  }

  try {
    const token = decryptSecret({ ciphertext: conn.encrypted_token, iv: conn.iv });
    const repos = await listUserRepos(token);
    return NextResponse.json({ repos });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to list repos" },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await supabase.from("github_connections").delete().eq("user_id", user.id);
  return NextResponse.json({ success: true });
}
