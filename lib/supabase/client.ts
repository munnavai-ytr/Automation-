"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

export function createClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    const err = {
      message:
        "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
    };
    return {
      auth: {
        signInWithOtp: async () => ({ data: null, error: err }),
        signInWithPassword: async () => ({ data: null, error: err }),
        signUp: async () => ({ data: null, error: err }),
        signOut: async () => ({ error: null }),
        getUser: async () => ({ data: { user: null }, error: null }),
      },
    } as unknown as ReturnType<typeof createSupabaseClient<Database>>;
  }

  return createBrowserClient(url, key) as unknown as ReturnType<
    typeof createSupabaseClient<Database>
  >;
}
