export function getSupabasePublicConfig(): {
  url: string;
  anonKey: string;
  isConfigured: boolean;
} {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? '';
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? '';

  let validUrl = false;
  if (url && !url.includes('your-project-ref')) {
    try {
      const parsed = new URL(url);
      validUrl = parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      validUrl = false;
    }
  }

  const validAnonKey = Boolean(anonKey && !anonKey.includes('your-supabase-anon-key'));
  return {
    url,
    anonKey,
    isConfigured: validUrl && validAnonKey,
  };
}
