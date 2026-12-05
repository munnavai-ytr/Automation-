import { createClient } from "@/lib/supabase/server";
import { KeysClient } from "./KeysClient";
import type { ApiKeyRow } from "@/types/database";

export default async function KeysPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: keys } = await supabase
    .from("api_keys")
    .select(
      "id, user_id, provider, label, selected_models, is_active, last_tested_at, last_test_status, last_test_error, model_status, created_at, updated_at"
    )
    .eq("user_id", user!.id)
    .order("created_at", { ascending: false });

  return <KeysClient initialKeys={(keys ?? []) as ApiKeyRow[]} />;
}
