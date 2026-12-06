import { NextResponse } from 'next/server';
import { decryptSecret } from '@/lib/crypto';
import { listUserRepos } from '@/lib/github/client';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export async function GET() {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data: connection, error } = await supabase
      .from('github_connections')
      .select('encrypted_token')
      .eq('user_id', user.id)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    if (!connection) {
      return NextResponse.json(
        { error: 'GitHub account is not connected.' },
        { status: 400 }
      );
    }

    const token = decryptSecret(connection.encrypted_token);
    const repos = await listUserRepos(token);

    return NextResponse.json({ repos });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to list repositories' },
      { status: 500 }
    );
  }
}
