-- ============================================================================
-- Automation: Personal Multi-AI Agent Control Center
-- Complete Supabase PostgreSQL Schema, RLS Policies, Triggers & Indexes
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- Shared updated_at trigger function
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. api_keys
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (
    provider IN ('gemini', 'openrouter', 'deepseek', 'openai', 'anthropic', 'groq', 'mistral', 'custom')
  ),
  base_url TEXT,
  encrypted_key TEXT NOT NULL,
  key_hint TEXT NOT NULL,
  selected_models TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  model_status JSONB NOT NULL DEFAULT '{}'::JSONB,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  priority INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_api_keys_user_id ON public.api_keys(user_id);
CREATE INDEX IF NOT EXISTS idx_api_keys_user_priority ON public.api_keys(user_id, priority, created_at);

ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "api_keys_select_own" ON public.api_keys;
CREATE POLICY "api_keys_select_own"
  ON public.api_keys FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "api_keys_insert_own" ON public.api_keys;
CREATE POLICY "api_keys_insert_own"
  ON public.api_keys FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "api_keys_update_own" ON public.api_keys;
CREATE POLICY "api_keys_update_own"
  ON public.api_keys FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "api_keys_delete_own" ON public.api_keys;
CREATE POLICY "api_keys_delete_own"
  ON public.api_keys FOR DELETE
  USING (auth.uid() = user_id);

DROP TRIGGER IF EXISTS trg_api_keys_updated_at ON public.api_keys;
CREATE TRIGGER trg_api_keys_updated_at
  BEFORE UPDATE ON public.api_keys
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. agent_configs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.agent_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  concurrent_limit INTEGER NOT NULL DEFAULT 3 CHECK (concurrent_limit >= 1 AND concurrent_limit <= 20),
  auto_failover BOOLEAN NOT NULL DEFAULT TRUE,
  provider_priority TEXT[] NOT NULL DEFAULT ARRAY[
    'gemini', 'openrouter', 'openai', 'anthropic', 'deepseek', 'groq', 'mistral', 'custom'
  ]::TEXT[],
  system_prompt TEXT NOT NULL DEFAULT 'You are Automation, a sharp, reliable personal engineering and automation assistant.',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agent_configs_user_id ON public.agent_configs(user_id);

ALTER TABLE public.agent_configs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "agent_configs_select_own" ON public.agent_configs;
CREATE POLICY "agent_configs_select_own"
  ON public.agent_configs FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "agent_configs_insert_own" ON public.agent_configs;
CREATE POLICY "agent_configs_insert_own"
  ON public.agent_configs FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "agent_configs_update_own" ON public.agent_configs;
CREATE POLICY "agent_configs_update_own"
  ON public.agent_configs FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "agent_configs_delete_own" ON public.agent_configs;
CREATE POLICY "agent_configs_delete_own"
  ON public.agent_configs FOR DELETE
  USING (auth.uid() = user_id);

DROP TRIGGER IF EXISTS trg_agent_configs_updated_at ON public.agent_configs;
CREATE TRIGGER trg_agent_configs_updated_at
  BEFORE UPDATE ON public.agent_configs
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. chat_sessions
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.chat_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'New Conversation',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_user_updated ON public.chat_sessions(user_id, updated_at DESC);

ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "chat_sessions_select_own" ON public.chat_sessions;
CREATE POLICY "chat_sessions_select_own"
  ON public.chat_sessions FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "chat_sessions_insert_own" ON public.chat_sessions;
CREATE POLICY "chat_sessions_insert_own"
  ON public.chat_sessions FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "chat_sessions_update_own" ON public.chat_sessions;
CREATE POLICY "chat_sessions_update_own"
  ON public.chat_sessions FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "chat_sessions_delete_own" ON public.chat_sessions;
CREATE POLICY "chat_sessions_delete_own"
  ON public.chat_sessions FOR DELETE
  USING (auth.uid() = user_id);

DROP TRIGGER IF EXISTS trg_chat_sessions_updated_at ON public.chat_sessions;
CREATE TRIGGER trg_chat_sessions_updated_at
  BEFORE UPDATE ON public.chat_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. chat_messages
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.chat_sessions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content TEXT NOT NULL,
  provider_used TEXT,
  model_used TEXT,
  key_label TEXT,
  failover_occurred BOOLEAN NOT NULL DEFAULT FALSE,
  failover_note TEXT,
  attempts JSONB NOT NULL DEFAULT '[]'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_session_created ON public.chat_messages(session_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_chat_messages_user_id ON public.chat_messages(user_id);

ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "chat_messages_select_own" ON public.chat_messages;
CREATE POLICY "chat_messages_select_own"
  ON public.chat_messages FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "chat_messages_insert_own" ON public.chat_messages;
CREATE POLICY "chat_messages_insert_own"
  ON public.chat_messages FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "chat_messages_update_own" ON public.chat_messages;
CREATE POLICY "chat_messages_update_own"
  ON public.chat_messages FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "chat_messages_delete_own" ON public.chat_messages;
CREATE POLICY "chat_messages_delete_own"
  ON public.chat_messages FOR DELETE
  USING (auth.uid() = user_id);

DROP TRIGGER IF EXISTS trg_chat_messages_updated_at ON public.chat_messages;
CREATE TRIGGER trg_chat_messages_updated_at
  BEFORE UPDATE ON public.chat_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. github_connections
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.github_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  github_user_id BIGINT NOT NULL,
  github_username TEXT NOT NULL,
  avatar_url TEXT,
  encrypted_token TEXT NOT NULL,
  scopes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_github_connections_user_id ON public.github_connections(user_id);

ALTER TABLE public.github_connections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "github_connections_select_own" ON public.github_connections;
CREATE POLICY "github_connections_select_own"
  ON public.github_connections FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "github_connections_insert_own" ON public.github_connections;
CREATE POLICY "github_connections_insert_own"
  ON public.github_connections FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "github_connections_update_own" ON public.github_connections;
CREATE POLICY "github_connections_update_own"
  ON public.github_connections FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "github_connections_delete_own" ON public.github_connections;
CREATE POLICY "github_connections_delete_own"
  ON public.github_connections FOR DELETE
  USING (auth.uid() = user_id);

DROP TRIGGER IF EXISTS trg_github_connections_updated_at ON public.github_connections;
CREATE TRIGGER trg_github_connections_updated_at
  BEFORE UPDATE ON public.github_connections
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. github_task_runs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.github_task_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  repo_full_name TEXT NOT NULL,
  base_branch TEXT NOT NULL,
  target_branch TEXT,
  instruction TEXT NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN ('planning', 'awaiting_review', 'committing', 'completed', 'discarded', 'failed')
  ),
  plan_summary TEXT,
  proposed_changes JSONB NOT NULL DEFAULT '[]'::JSONB,
  provider_used TEXT,
  model_used TEXT,
  failover_occurred BOOLEAN NOT NULL DEFAULT FALSE,
  commit_sha TEXT,
  compare_url TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_github_task_runs_user_created ON public.github_task_runs(user_id, created_at DESC);

ALTER TABLE public.github_task_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "github_task_runs_select_own" ON public.github_task_runs;
CREATE POLICY "github_task_runs_select_own"
  ON public.github_task_runs FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "github_task_runs_insert_own" ON public.github_task_runs;
CREATE POLICY "github_task_runs_insert_own"
  ON public.github_task_runs FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "github_task_runs_update_own" ON public.github_task_runs;
CREATE POLICY "github_task_runs_update_own"
  ON public.github_task_runs FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "github_task_runs_delete_own" ON public.github_task_runs;
CREATE POLICY "github_task_runs_delete_own"
  ON public.github_task_runs FOR DELETE
  USING (auth.uid() = user_id);

DROP TRIGGER IF EXISTS trg_github_task_runs_updated_at ON public.github_task_runs;
CREATE TRIGGER trg_github_task_runs_updated_at
  BEFORE UPDATE ON public.github_task_runs
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. key_failover_log
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.key_failover_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  api_key_id UUID REFERENCES public.api_keys(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  error_type TEXT NOT NULL,
  error_message TEXT NOT NULL,
  context TEXT NOT NULL CHECK (context IN ('chat', 'github_plan', 'github_generate', 'vault_test')),
  switched_to_provider TEXT,
  switched_to_model TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_key_failover_log_user_created ON public.key_failover_log(user_id, created_at DESC);

ALTER TABLE public.key_failover_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "key_failover_log_select_own" ON public.key_failover_log;
CREATE POLICY "key_failover_log_select_own"
  ON public.key_failover_log FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "key_failover_log_insert_own" ON public.key_failover_log;
CREATE POLICY "key_failover_log_insert_own"
  ON public.key_failover_log FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "key_failover_log_update_own" ON public.key_failover_log;
CREATE POLICY "key_failover_log_update_own"
  ON public.key_failover_log FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "key_failover_log_delete_own" ON public.key_failover_log;
CREATE POLICY "key_failover_log_delete_own"
  ON public.key_failover_log FOR DELETE
  USING (auth.uid() = user_id);

DROP TRIGGER IF EXISTS trg_key_failover_log_updated_at ON public.key_failover_log;
CREATE TRIGGER trg_key_failover_log_updated_at
  BEFORE UPDATE ON public.key_failover_log
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();
