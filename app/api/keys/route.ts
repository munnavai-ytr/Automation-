import { NextResponse } from "next/server";
import { createClient, createServiceRoleClient } from "@/lib/supabase/server";
import { encryptSecret } from "@/lib/crypto/vault";
import type { Provider } from "@/types/database";

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data, error } = await supabase
    .from("api_keys")
    .select(
      "id, user_id, provider, label, selected_models, is_active, last_tested_at, last_test_status, last_test_error, model_status, created_at, updated_at"
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ keys: data });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json();
  const { provider, label, apiKey, selectedModels } = body as {
    provider: Provider;
    label: string;
    apiKey: string;
    selectedModels: string[];
  };

  if (!provider || !apiKey) {
    return NextResponse.json(
      { error: "provider and apiKey are required" },
      { status: 400 }
    );
  }

  const { ciphertext, iv } = encryptSecret(apiKey);

  // Use service role for the write so the raw key never has to round-trip
  // through anything client-visible, and so we can be sure RLS doesn't
  // accidentally block the service-side insert.
  const admin = createServiceRoleClient();
  const { data, error } = await admin
    .from("api_keys")
    .insert({
      user_id: user.id,
      provider,
      label: label || "",
      encrypted_key: ciphertext,
      iv,
      selected_models: selectedModels ?? [],
    })
    .select(
      "id, user_id, provider, label, selected_models, is_active, last_tested_at, last_test_status, last_test_error, model_status, created_at, updated_at"
    )
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ key: data });
}
