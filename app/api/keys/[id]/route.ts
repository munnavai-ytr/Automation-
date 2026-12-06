import { NextRequest, NextResponse } from 'next/server';
import { redactSecret } from '@/lib/server/providers';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { isConfigured } = getSupabasePublicConfig();
  if (!isConfigured) {
    return NextResponse.json(
      { error: 'Supabase is not configured.' },
      { status: 503 }
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json({ error: 'Key ID is required.' }, { status: 400 });
  }

  const { data: deleted, error: deleteError } = await supabase
    .from('api_keys')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)
    .select('id')
    .maybeSingle();

  if (deleteError) {
    console.error('DELETE /api/keys/[id] (delete api_keys):', {
      message: redactSecret(deleteError.message ?? ''),
      code: deleteError.code ?? null,
      details: deleteError.details ? redactSecret(deleteError.details) : null,
      hint: deleteError.hint ? redactSecret(deleteError.hint) : null,
    });
    return NextResponse.json(
      {
        error: 'Failed to delete API key.',
        detail: redactSecret(deleteError.message ?? ''),
        code: deleteError.code ?? null,
      },
      { status: 500 }
    );
  }

  if (!deleted) {
    return NextResponse.json({ error: 'API key not found.' }, { status: 404 });
  }

  return NextResponse.json({ deleted: true, id: deleted.id });
}
