-- ============================================================================
-- Automation App - Initial schema
-- Run this in Supabase SQL Editor (or via `supabase db push` if using CLI)
-- ============================================================================

-- Enable pgcrypto for gen_random_uuid (usually already enabled on Supabase)
create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- api_keys: stores encrypted provider API keys per user
-- The raw key is NEVER stored; only AES-GCM ciphertext + iv, encrypted
-- server-side with VAULT_ENCRYPTION_KEY before insert.
-- ----------------------------------------------------------------------------
create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('gemini', 'openrouter', 'deepseek', 'openai', 'anthropic', 'groq', 'mistral', 'custom')),
  label text not null default '',
  encrypted_key text not null,
  iv text not null,
  -- selected models for this key, e.g. ['gemini-1.5-pro', 'gemini-1.5-flash']
  selected_models text[] not null default '{}',
  is_active boolean not null default true,
  last_tested_at timestamptz,
  last_test_status text check (last_test_status in ('ok', 'error', 'untested')) default 'untested',
  last_test_error text,
  -- per-model status map, e.g. {"gemini-1.5-pro": {"status": "ok", "error": null, "tested_at": "..."}}
  model_status jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_api_keys_user_id on public.api_keys(user_id);
create index if not exists idx_api_keys_provider on public.api_keys(provider);

alter table public.api_keys enable row level security;

create policy "Users can view their own api keys"
  on public.api_keys for select
  using (auth.uid() = user_id);

create policy "Users can insert their own api keys"
  on public.api_keys for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own api keys"
  on public.api_keys for update
  using (auth.uid() = user_id);

create policy "Users can delete their own api keys"
  on public.api_keys for delete
  using (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- agent_configs: user settings for how many agents/keys run concurrently, etc.
-- ----------------------------------------------------------------------------
create table if not exists public.agent_configs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  max_concurrent_agents int not null default 1 check (max_concurrent_agents between 1 and 20),
  failover_enabled boolean not null default true,
  preferred_provider_order text[] not null default '{"gemini","openrouter","deepseek"}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.agent_configs enable row level security;

create policy "Users can manage their own agent config"
  on public.agent_configs for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- chat_sessions: one row per conversation/task thread
-- ----------------------------------------------------------------------------
create table if not exists public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New chat',
  github_repo text, -- e.g. "munnavai-ytr/Automation-" if this session is tied to a repo task
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_chat_sessions_user_id on public.chat_sessions(user_id);

alter table public.chat_sessions enable row level security;

create policy "Users can manage their own chat sessions"
  on public.chat_sessions for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- chat_messages: individual messages within a session
-- ----------------------------------------------------------------------------
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system', 'tool')),
  content text not null default '',
  -- which provider/model/key actually served this response
  provider text,
  model text,
  key_id uuid references public.api_keys(id) on delete set null,
  -- if a failover happened to produce this message
  failover_from jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_chat_messages_session_id on public.chat_messages(session_id);

alter table public.chat_messages enable row level security;

create policy "Users can manage their own chat messages"
  on public.chat_messages for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- github_connections: stores GitHub OAuth token (encrypted) per user
-- ----------------------------------------------------------------------------
create table if not exists public.github_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  github_username text not null,
  github_user_id bigint not null,
  encrypted_token text not null,
  iv text not null,
  scopes text[] not null default '{}',
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.github_connections enable row level security;

create policy "Users can manage their own github connection"
  on public.github_connections for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- github_task_runs: log of agent actions taken against a repo
-- ----------------------------------------------------------------------------
create table if not exists public.github_task_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid references public.chat_sessions(id) on delete set null,
  repo_full_name text not null,
  base_branch text not null default 'main',
  instruction text not null,
  status text not null default 'pending' check (status in ('pending', 'running', 'awaiting_approval', 'completed', 'failed', 'cancelled')),
  -- list of planned/completed file changes: [{path, action, diff_summary}]
  file_changes jsonb not null default '[]'::jsonb,
  -- full planned content (incl. newContent per file), kept server-side only
  -- until approved, so the commit step doesn't need to re-ask the model
  pending_plan jsonb,
  commit_sha text,
  branch_name text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_github_task_runs_user_id on public.github_task_runs(user_id);

alter table public.github_task_runs enable row level security;

create policy "Users can manage their own github task runs"
  on public.github_task_runs for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- key_failover_log: audit trail every time a key/model fails and we switch
-- ----------------------------------------------------------------------------
create table if not exists public.key_failover_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid references public.chat_sessions(id) on delete set null,
  failed_key_id uuid references public.api_keys(id) on delete set null,
  failed_provider text,
  failed_model text,
  error_reason text,
  switched_to_key_id uuid references public.api_keys(id) on delete set null,
  switched_to_provider text,
  switched_to_model text,
  created_at timestamptz not null default now()
);

create index if not exists idx_key_failover_log_user_id on public.key_failover_log(user_id);

alter table public.key_failover_log enable row level security;

create policy "Users can view their own failover log"
  on public.key_failover_log for select
  using (auth.uid() = user_id);

create policy "Users can insert their own failover log"
  on public.key_failover_log for insert
  with check (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- updated_at trigger helper
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger trg_api_keys_updated_at before update on public.api_keys
  for each row execute function public.set_updated_at();

create trigger trg_agent_configs_updated_at before update on public.agent_configs
  for each row execute function public.set_updated_at();

create trigger trg_chat_sessions_updated_at before update on public.chat_sessions
  for each row execute function public.set_updated_at();

create trigger trg_github_connections_updated_at before update on public.github_connections
  for each row execute function public.set_updated_at();

create trigger trg_github_task_runs_updated_at before update on public.github_task_runs
  for each row execute function public.set_updated_at();
