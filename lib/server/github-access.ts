import { redactGitHubToken } from '@/lib/server/github';
import { createClient } from '@/lib/supabase/server';
import type {
  ConnectedRepoRecord,
  GitHubRepoAction,
  RepoAccessMode,
} from '@/lib/types/database';

export type RepoAccessErrorCode =
  | 'not_connected'
  | 'disabled'
  | 'mode_denied'
  | 'db_error';

export class RepoAccessError extends Error {
  code: RepoAccessErrorCode;
  status: number;
  detail?: string;
  dbCode?: string | null;

  constructor(
    code: RepoAccessErrorCode,
    message: string,
    status: number,
    detail?: string,
    dbCode?: string | null
  ) {
    super(message);
    this.name = 'RepoAccessError';
    this.code = code;
    this.status = status;
    this.detail = detail;
    this.dbCode = dbCode;
  }
}

const SAFE_CONNECTED_REPO_COLUMNS =
  'id, user_id, connection_id, full_name, default_branch, is_private, access_mode, enabled, created_at';

function isActionAllowed(
  mode: RepoAccessMode,
  action: GitHubRepoAction
): boolean {
  if (mode === 'read_only') {
    return action === 'read';
  }
  if (mode === 'branch_pr') {
    return action === 'read' || action === 'write_branch';
  }
  if (mode === 'direct') {
    return (
      action === 'read' ||
      action === 'write_branch' ||
      action === 'push_default'
    );
  }
  return false;
}

export async function assertRepoAccess(
  userId: string,
  fullName: string,
  action: GitHubRepoAction
): Promise<ConnectedRepoRecord> {
  if (typeof window !== 'undefined') {
    throw new Error('assertRepoAccess must only execute on the server.');
  }

  const supabase = await createClient();
  const { data: repoRow, error } = await supabase
    .from('connected_repos')
    .select(SAFE_CONNECTED_REPO_COLUMNS)
    .eq('user_id', userId)
    .eq('full_name', fullName)
    .maybeSingle();

  if (error) {
    console.error('assertRepoAccess (select connected_repos):', {
      message: redactGitHubToken(error.message ?? ''),
      code: error.code ?? null,
      details: error.details ? redactGitHubToken(error.details) : null,
      hint: error.hint ? redactGitHubToken(error.hint) : null,
    });
    throw new RepoAccessError(
      'db_error',
      'Failed to verify repository access.',
      500,
      redactGitHubToken(error.message ?? ''),
      error.code ?? null
    );
  }

  if (!repoRow) {
    throw new RepoAccessError(
      'not_connected',
      `Repository "${fullName}" is not connected.`,
      403
    );
  }

  const record = repoRow as ConnectedRepoRecord;

  if (!record.enabled) {
    throw new RepoAccessError(
      'disabled',
      `Repository "${record.full_name}" is currently disabled.`,
      403
    );
  }

  if (!isActionAllowed(record.access_mode, action)) {
    throw new RepoAccessError(
      'mode_denied',
      `Access mode "${record.access_mode}" does not allow "${action}" on "${record.full_name}".`,
      403
    );
  }

  return record;
}
