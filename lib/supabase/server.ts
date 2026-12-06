import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { Database } from "@/types/database";

function createMissingEnvStub() {
  const err = { message: "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY." };
  const queryChain: unknown = new Proxy(
    {},
    {
      get: (_target, prop) => {
        if (prop === "then") {
          return (resolve: (val: unknown) => void) =>
            resolve({ data: null, error: err });
        }
        return () => queryChain;
      },
    }
  );

  return {
    auth: {
      getUser: async () => ({ data: { user: null }, error: null }),
      exchangeCodeForSession: async () => ({ data: { session: null, user: null }, error: err }),
      signOut: async () => ({ error: null }),
    },
    from: () => queryChain,
  } as unknown as ReturnType<typeof createSupabaseClient<Database>>;
}

/**
 * Server-side Supabase client for use in Server Components, Route Handlers,
 * and Server Actions. Reads/writes auth cookies via next/headers.
 */
export async function createClient() {
  const cookieStore = await cookies();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    return createMissingEnvStub();
  }

  return createServerClient(url, key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(
        cookiesToSet: Array<{
          name: string;
          value: string;
          options: CookieOptions;
        }>
      ) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Called from a Server Component - middleware handles refresh instead.
        }
      },
    },
  }) as unknown as ReturnType<typeof createSupabaseClient<Database>>;
}

/**
 * Service-role client that bypasses RLS. ONLY use this in trusted server-side
 * code (route handlers) where you've already verified the user's identity,
 * e.g. to decrypt/encrypt vault keys or perform admin writes.
 * NEVER import this into a Client Component or expose it to the browser.
 */
export function createServiceRoleClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return createMissingEnvStub() as unknown as ReturnType<
      typeof createSupabaseClient<Database>
    >;
  }

  return createSupabaseClient<Database>(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
