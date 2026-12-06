export interface SettingsRecord {
  user_id: string;
  max_parallel_agents: number;
  require_permission_for_new_agents: boolean;
  max_retries: number;
  created_at?: string;
  updated_at?: string;
}

export interface SettingsFormValues {
  max_parallel_agents: number;
  require_permission_for_new_agents: boolean;
  max_retries: number;
}

export const DEFAULT_SETTINGS: SettingsFormValues = {
  max_parallel_agents: 3,
  require_permission_for_new_agents: true,
  max_retries: 2,
};

export type ProviderType = 'gemini' | 'deepseek' | 'openrouter' | 'custom';

export type VerificationStatus = 'unverified' | 'active' | 'failed';

export type FailureCategory =
  | 'invalid_key'
  | 'quota_exceeded'
  | 'model_not_found'
  | 'rate_limited'
  | 'timeout'
  | 'network'
  | 'unknown';

export interface ApiKeyRecord {
  id: string;
  user_id: string;
  provider: ProviderType;
  label: string;
  encrypted_key: string;
  key_hint: string;
  base_url: string | null;
  status: VerificationStatus;
  last_error: string | null;
  last_checked_at: string | null;
  created_at: string;
}

export interface KeyModelRecord {
  id: string;
  key_id: string;
  user_id: string;
  model_name: string;
  enabled: boolean;
  status: VerificationStatus;
  last_error: string | null;
  last_checked_at: string | null;
  cooldown_until?: string | null;
  fail_count?: number;
  last_used_at?: string | null;
}

export type KeyModelDTO = KeyModelRecord;

export type ApiKeyDTO = Omit<ApiKeyRecord, 'encrypted_key'> & {
  models: KeyModelDTO[];
};

export interface ModelTestResult {
  model: string;
  modelId?: string;
  ok: boolean;
  category: FailureCategory | null;
  httpStatus: number | null;
  message: string;
  latencyMs: number;
}

export interface ErrorLogEntry {
  id: string;
  keyId: string;
  keyLabel: string;
  provider: ProviderType;
  model: string;
  category: FailureCategory;
  httpStatus: number | null;
  message: string;
  timestamp: string;
}

export type TaskKind = 'chat' | 'run';

export type TaskStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'done'
  | 'failed'
  | 'stopped';

export type RunActionName =
  | 'plan'
  | 'list_files'
  | 'read_file'
  | 'write_file'
  | 'delete_file'
  | 'finish';

export interface RunHistoryEntry {
  n: number;
  action: RunActionName;
  args: Record<string, unknown>;
  resultSummary: string;
  model: string;
  at: string;
}

export interface StagedChange {
  op: 'write' | 'delete';
  content?: string;
  originalSha?: string;
}

export interface RecentFileRead {
  step: number;
  path: string;
  sha: string;
  content: string;
}

export interface RunState {
  baseBranch: string;
  plan: string[];
  history: RunHistoryEntry[];
  filesRead: Record<string, string>;
  staged: Record<string, StagedChange>;
  tree: string[];
  summary?: string;
  recentReads?: RecentFileRead[];
  skippedModels?: string[];
}

export interface TaskRecord {
  id: string;
  user_id: string;
  kind?: TaskKind;
  title: string;
  goal: string;
  repo: string | null;
  branch?: string | null;
  pr_url?: string | null;
  step_count?: number;
  status: TaskStatus;
  state: Record<string, unknown> | RunState | null;
  last_message_at: string | null;
  created_at: string;
  updated_at: string;
}

export type TaskEventType =
  | 'user_message'
  | 'assistant_message'
  | 'failover'
  | 'error'
  | 'plan'
  | 'action'
  | 'result'
  | 'status';

export interface TaskEventMeta {
  keyLabel?: string;
  provider?: ProviderType;
  model?: string;
  partial?: boolean;
  from?: string;
  to?: string;
  reason?: string;
  fromLabel?: string;
  fromModel?: string;
  toLabel?: string;
  toModel?: string;
  category?: FailureCategory;
  step?: number;
  action?: RunActionName;
  thought?: string;
  path?: string;
  prefix?: string;
  steps?: string[];
  status?: TaskStatus;
  resultSummary?: string;
}

export interface TaskEventRecord {
  id: string;
  task_id: string;
  user_id: string;
  type: TaskEventType;
  message: string;
  meta: TaskEventMeta | null;
  created_at: string;
}

export type ConnectionStatus = 'active' | 'failed';
export type RepoAccessMode = 'read_only' | 'branch_pr' | 'direct';
export type GitHubRepoAction = 'read' | 'write_branch' | 'push_default';

export interface ConnectionRecord {
  id: string;
  user_id: string;
  provider: string;
  encrypted_token: string;
  token_hint: string;
  account_login: string | null;
  account_avatar: string | null;
  status: ConnectionStatus;
  last_error: string | null;
  last_checked_at: string | null;
  token_expires_at: string | null;
  created_at: string;
}

export interface GitHubConnectionSummary {
  connected: boolean;
  login: string | null;
  avatarUrl: string | null;
  status: ConnectionStatus | null;
  tokenExpiresAt: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
  tokenHint?: string | null;
}

export interface ConnectedRepoRecord {
  id: string;
  user_id: string;
  connection_id: string;
  full_name: string;
  default_branch: string;
  is_private: boolean;
  access_mode: RepoAccessMode;
  enabled: boolean;
  created_at: string;
}

export interface GitHubRepoOption {
  full_name: string;
  private: boolean;
  default_branch: string;
  permissions: {
    push: boolean;
  };
  already_connected: boolean;
}

export interface GitHubContentEntry {
  name: string;
  path: string;
  type: 'file' | 'dir' | 'symlink' | 'submodule';
  size: number;
}

