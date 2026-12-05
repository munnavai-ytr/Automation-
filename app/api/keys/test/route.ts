import { NextResponse } from "next/server";
import { createClient, createServiceRoleClient } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/crypto/vault";
import { PROVIDER_ADAPTERS } from "@/lib/ai/providers";
import type { ApiKeyRow, ModelStatusEntry } from "@/types/database";

/**
 * POST /api/keys/test
 * Body: { keyId?: string }  -- if omitted, tests ALL of the user's keys.
 *
 * Tests every selected model for the given key(s) individually and returns
 * a clear per-key, per-model result so the user can see exactly which key
 * and which model failed and why.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const { keyId } = body as { keyId?: string };

  const admin = createServiceRoleClient();
  let query = admin.from("api_keys").select("*").eq("user_id", user.id);
  if (keyId) query = query.eq("id", keyId);
  const { data: keys, error } = await query;

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const results: Array<{
    keyId: string;
    provider: string;
    label: string;
    modelResults: Array<{
      model: string;
      ok: boolean;
      error?: string;
      errorCode?: string;
      latencyMs?: number;
    }>;
  }> = [];

  for (const keyRow of (keys ?? []) as ApiKeyRow[]) {
    const adapter = PROVIDER_ADAPTERS[keyRow.provider];
    let rawKey: string;
    try {
      rawKey = decryptSecret({ ciphertext: keyRow.encrypted_key, iv: keyRow.iv });
    } catch {
      results.push({
        keyId: keyRow.id,
        provider: keyRow.provider,
        label: keyRow.label,
        modelResults: keyRow.selected_models.map((m) => ({
          model: m,
          ok: false,
          error: "Could not decrypt stored key — vault encryption key may have changed.",
          errorCode: "DECRYPT_ERROR",
        })),
      });
      continue;
    }

    const modelResults: {
      model: string;
      ok: boolean;
      error?: string;
      errorCode?: string;
      latencyMs?: number;
    }[] = [];
    const modelStatus: Record<string, ModelStatusEntry> = { ...keyRow.model_status };

    for (const model of keyRow.selected_models) {
      const testResult = await adapter.testKey(rawKey, model);
      modelResults.push({ model, ...testResult });
      modelStatus[model] = {
        status: testResult.ok ? "ok" : "error",
        error: testResult.ok ? null : testResult.error ?? "Unknown error",
        tested_at: new Date().toISOString(),
      };
    }

    const overallOk = modelResults.length > 0 && modelResults.every((m) => m.ok);
    const firstError = modelResults.find((m) => !m.ok)?.error ?? null;

    await admin
      .from("api_keys")
      .update({
        model_status: modelStatus,
        last_tested_at: new Date().toISOString(),
        last_test_status: modelResults.length === 0 ? "untested" : overallOk ? "ok" : "error",
        last_test_error: firstError,
      })
      .eq("id", keyRow.id);

    results.push({
      keyId: keyRow.id,
      provider: keyRow.provider,
      label: keyRow.label,
      modelResults,
    });
  }

  return NextResponse.json({ results });
}
