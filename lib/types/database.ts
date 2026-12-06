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

export interface ApiKeyRecord {
  id: string;
  user_id: string;
  provider: string;
  label?: string;
  encrypted_key: string;
  created_at?: string;
}

export interface KeyModelRecord {
  id: string;
  user_id: string;
  api_key_id: string;
  model_name: string;
  is_enabled?: boolean;
  created_at?: string;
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
