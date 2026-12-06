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

export interface TaskRecord {
  id: string;
  user_id: string;
  title?: string;
  status: string;
  created_at?: string;
  updated_at?: string;
}

export interface TaskEventRecord {
  id: string;
  user_id: string;
  task_id: string;
  event_type: string;
  payload?: Record<string, unknown>;
  created_at?: string;
}

export interface ConnectionRecord {
  id: string;
  user_id: string;
  provider: string;
  status: string;
  created_at?: string;
}
