// Mirrors supabase/migrations/0001_init.sql
// Keep in sync manually, or regenerate with `supabase gen types typescript`.

export type Provider =
  | "gemini"
  | "openrouter"
  | "deepseek"
  | "openai"
  | "anthropic"
  | "groq"
  | "mistral"
  | "custom";

export type TestStatus = "ok" | "error" | "untested";

export type ModelStatusEntry = {
  status: TestStatus;
  error: string | null;
  tested_at: string | null;
};

export type ApiKeyRow = {
  id: string;
  user_id: string;
  provider: Provider;
  label: string;
  encrypted_key: string;
  iv: string;
  selected_models: string[];
  is_active: boolean;
  last_tested_at: string | null;
  last_test_status: TestStatus;
  last_test_error: string | null;
  model_status: Record<string, ModelStatusEntry>;
  created_at: string;
  updated_at: string;
};

export type AgentConfigRow = {
  id: string;
  user_id: string;
  max_concurrent_agents: number;
  failover_enabled: boolean;
  preferred_provider_order: Provider[];
  created_at: string;
  updated_at: string;
};

export type ChatSessionRow = {
  id: string;
  user_id: string;
  title: string;
  github_repo: string | null;
  status: "active" | "archived";
  created_at: string;
  updated_at: string;
};

export type MessageRole = "user" | "assistant" | "system" | "tool";

export type ChatMessageRow = {
  id: string;
  session_id: string;
  user_id: string;
  role: MessageRole;
  content: string;
  provider: Provider | null;
  model: string | null;
  key_id: string | null;
  failover_from: Record<string, unknown> | null;
  created_at: string;
};

export type GithubConnectionRow = {
  id: string;
  user_id: string;
  github_username: string;
  github_user_id: number;
  encrypted_token: string;
  iv: string;
  scopes: string[];
  connected_at: string;
  updated_at: string;
};

export type GithubTaskStatus =
  | "pending"
  | "running"
  | "awaiting_approval"
  | "completed"
  | "failed"
  | "cancelled";

export type FileChange = {
  path: string;
  action: "create" | "update" | "delete";
  diff_summary: string;
};

export type GithubTaskRunRow = {
  id: string;
  user_id: string;
  session_id: string | null;
  repo_full_name: string;
  base_branch: string;
  instruction: string;
  status: GithubTaskStatus;
  file_changes: FileChange[];
  pending_plan: {
    fileChanges: Array<{
      path: string;
      action: "create" | "update" | "delete";
      newContent: string;
      diffSummary: string;
    }>;
  } | null;
  commit_sha: string | null;
  branch_name: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
};

export type KeyFailoverLogRow = {
  id: string;
  user_id: string;
  session_id: string | null;
  failed_key_id: string | null;
  failed_provider: Provider | null;
  failed_model: string | null;
  error_reason: string | null;
  switched_to_key_id: string | null;
  switched_to_provider: Provider | null;
  switched_to_model: string | null;
  created_at: string;
};

export type Database = {
  public: {
    Tables: {
      api_keys: {
        Row: ApiKeyRow;
        Insert: Partial<ApiKeyRow> & {
          user_id: string;
          provider: Provider;
          encrypted_key: string;
          iv: string;
        };
        Update: Partial<ApiKeyRow>;
        Relationships: [];
      };
      agent_configs: {
        Row: AgentConfigRow;
        Insert: Partial<AgentConfigRow> & { user_id: string };
        Update: Partial<AgentConfigRow>;
        Relationships: [];
      };
      chat_sessions: {
        Row: ChatSessionRow;
        Insert: Partial<ChatSessionRow> & { user_id: string };
        Update: Partial<ChatSessionRow>;
        Relationships: [];
      };
      chat_messages: {
        Row: ChatMessageRow;
        Insert: Partial<ChatMessageRow> & {
          session_id: string;
          user_id: string;
          role: MessageRole;
        };
        Update: Partial<ChatMessageRow>;
        Relationships: [];
      };
      github_connections: {
        Row: GithubConnectionRow;
        Insert: Partial<GithubConnectionRow> & {
          user_id: string;
          github_username: string;
          github_user_id: number;
          encrypted_token: string;
          iv: string;
        };
        Update: Partial<GithubConnectionRow>;
        Relationships: [];
      };
      github_task_runs: {
        Row: GithubTaskRunRow;
        Insert: Partial<GithubTaskRunRow> & {
          user_id: string;
          repo_full_name: string;
          instruction: string;
        };
        Update: Partial<GithubTaskRunRow>;
        Relationships: [];
      };
      key_failover_log: {
        Row: KeyFailoverLogRow;
        Insert: Partial<KeyFailoverLogRow> & { user_id: string };
        Update: Partial<KeyFailoverLogRow>;
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      [_ in never]: never;
    };
  };
};
