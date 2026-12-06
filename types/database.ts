export type ProviderId =
  | 'gemini'
  | 'openrouter'
  | 'deepseek'
  | 'openai'
  | 'anthropic'
  | 'groq'
  | 'mistral'
  | 'custom';

export type ModelErrorType =
  | 'auth_error'
  | 'quota_exceeded'
  | 'rate_limit'
  | 'model_not_found'
  | 'server_error'
  | 'network_error';

export interface ModelStatusEntry {
  status: 'untested' | 'ok' | 'error';
  error?: string;
  error_type?: ModelErrorType;
  tested_at?: string;
  latency_ms?: number;
}

export type ModelStatusMap = Record<string, ModelStatusEntry>;

export interface OrchestrationAttempt {
  api_key_id: string;
  key_label: string;
  provider: ProviderId;
  model: string;
  success: boolean;
  error_type?: ModelErrorType;
  error_message?: string;
  latency_ms: number;
}

export interface ProposedFileChange {
  path: string;
  action: 'create' | 'update' | 'delete';
  reason: string;
  summary: string;
  content?: string;
}

export type GithubTaskStatus =
  | 'planning'
  | 'awaiting_review'
  | 'committing'
  | 'completed'
  | 'discarded'
  | 'failed';

export type FailoverContext = 'chat' | 'github_plan' | 'github_generate' | 'vault_test';

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export interface Database {
  public: {
    Tables: {
      api_keys: {
        Row: {
          id: string;
          user_id: string;
          label: string;
          provider: ProviderId;
          base_url: string | null;
          encrypted_key: string;
          key_hint: string;
          selected_models: string[];
          model_status: ModelStatusMap;
          is_active: boolean;
          priority: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          label: string;
          provider: ProviderId;
          base_url?: string | null;
          encrypted_key: string;
          key_hint: string;
          selected_models?: string[];
          model_status?: ModelStatusMap;
          is_active?: boolean;
          priority?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          label?: string;
          provider?: ProviderId;
          base_url?: string | null;
          encrypted_key?: string;
          key_hint?: string;
          selected_models?: string[];
          model_status?: ModelStatusMap;
          is_active?: boolean;
          priority?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      agent_configs: {
        Row: {
          id: string;
          user_id: string;
          concurrent_limit: number;
          auto_failover: boolean;
          provider_priority: ProviderId[];
          system_prompt: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          concurrent_limit?: number;
          auto_failover?: boolean;
          provider_priority?: ProviderId[];
          system_prompt?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          concurrent_limit?: number;
          auto_failover?: boolean;
          provider_priority?: ProviderId[];
          system_prompt?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      chat_sessions: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          title?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          title?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      chat_messages: {
        Row: {
          id: string;
          session_id: string;
          user_id: string;
          role: 'user' | 'assistant' | 'system';
          content: string;
          provider_used: ProviderId | null;
          model_used: string | null;
          key_label: string | null;
          failover_occurred: boolean;
          failover_note: string | null;
          attempts: OrchestrationAttempt[];
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          session_id: string;
          user_id: string;
          role: 'user' | 'assistant' | 'system';
          content: string;
          provider_used?: ProviderId | null;
          model_used?: string | null;
          key_label?: string | null;
          failover_occurred?: boolean;
          failover_note?: string | null;
          attempts?: OrchestrationAttempt[];
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          session_id?: string;
          user_id?: string;
          role?: 'user' | 'assistant' | 'system';
          content?: string;
          provider_used?: ProviderId | null;
          model_used?: string | null;
          key_label?: string | null;
          failover_occurred?: boolean;
          failover_note?: string | null;
          attempts?: OrchestrationAttempt[];
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      github_connections: {
        Row: {
          id: string;
          user_id: string;
          github_user_id: number;
          github_username: string;
          avatar_url: string | null;
          encrypted_token: string;
          scopes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          github_user_id: number;
          github_username: string;
          avatar_url?: string | null;
          encrypted_token: string;
          scopes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          github_user_id?: number;
          github_username?: string;
          avatar_url?: string | null;
          encrypted_token?: string;
          scopes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      github_task_runs: {
        Row: {
          id: string;
          user_id: string;
          repo_full_name: string;
          base_branch: string;
          target_branch: string | null;
          instruction: string;
          status: GithubTaskStatus;
          plan_summary: string | null;
          proposed_changes: ProposedFileChange[];
          provider_used: ProviderId | null;
          model_used: string | null;
          failover_occurred: boolean;
          commit_sha: string | null;
          compare_url: string | null;
          error_message: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          repo_full_name: string;
          base_branch: string;
          target_branch?: string | null;
          instruction: string;
          status: GithubTaskStatus;
          plan_summary?: string | null;
          proposed_changes?: ProposedFileChange[];
          provider_used?: ProviderId | null;
          model_used?: string | null;
          failover_occurred?: boolean;
          commit_sha?: string | null;
          compare_url?: string | null;
          error_message?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          repo_full_name?: string;
          base_branch?: string;
          target_branch?: string | null;
          instruction?: string;
          status?: GithubTaskStatus;
          plan_summary?: string | null;
          proposed_changes?: ProposedFileChange[];
          provider_used?: ProviderId | null;
          model_used?: string | null;
          failover_occurred?: boolean;
          commit_sha?: string | null;
          compare_url?: string | null;
          error_message?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      key_failover_log: {
        Row: {
          id: string;
          user_id: string;
          api_key_id: string | null;
          provider: ProviderId;
          model: string;
          error_type: ModelErrorType;
          error_message: string;
          context: FailoverContext;
          switched_to_provider: ProviderId | null;
          switched_to_model: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          api_key_id?: string | null;
          provider: ProviderId;
          model: string;
          error_type: ModelErrorType;
          error_message: string;
          context: FailoverContext;
          switched_to_provider?: ProviderId | null;
          switched_to_model?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          api_key_id?: string | null;
          provider?: ProviderId;
          model?: string;
          error_type?: ModelErrorType;
          error_message?: string;
          context?: FailoverContext;
          switched_to_provider?: ProviderId | null;
          switched_to_model?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

export type ApiKeyRow = Database['public']['Tables']['api_keys']['Row'];
export type PublicApiKey = Omit<ApiKeyRow, 'encrypted_key'>;
export type AgentConfigRow = Database['public']['Tables']['agent_configs']['Row'];
export type ChatSessionRow = Database['public']['Tables']['chat_sessions']['Row'];
export type ChatMessageRow = Database['public']['Tables']['chat_messages']['Row'];
export type GithubConnectionRow = Database['public']['Tables']['github_connections']['Row'];
export type PublicGithubConnection = Omit<GithubConnectionRow, 'encrypted_token'>;
export type GithubTaskRunRow = Database['public']['Tables']['github_task_runs']['Row'];
export type KeyFailoverLogRow = Database['public']['Tables']['key_failover_log']['Row'];

export interface GithubRepoItem {
  id: number;
  name: string;
  full_name: string;
  owner: string;
  private: boolean;
  default_branch: string;
  html_url: string;
  description: string | null;
  updated_at: string;
}
