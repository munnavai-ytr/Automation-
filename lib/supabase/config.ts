export interface SupabasePublicConfig {
  url: string;
  anonKey: string;
  isConfigured: boolean;
}

export function getSupabasePublicConfig(): SupabasePublicConfig {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';

  const hasValidUrl =
    url.startsWith('https://') && !url.includes('your-project-id');
  const hasValidKey =
    anonKey.length > 20 && !anonKey.includes('your-supabase-anon-key');

  return {
    url,
    anonKey,
    isConfigured: hasValidUrl && hasValidKey,
  };
}
