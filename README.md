# Automation — Multi-AI Agent Control Center

A personal automation app: manage multiple AI provider API keys with
automatic failover, chat with your agent, and let it read/propose/commit
changes to your GitHub repos (with your approval before anything is
committed).

## Stack

- **Next.js 14** (App Router) + TypeScript
- **Tailwind CSS** for styling
- **Supabase** (Postgres + Auth) for the backend
- **Vercel** for hosting

## Features

- Email login (magic link or password) via Supabase Auth
- Multi-provider API key vault (Gemini, DeepSeek, OpenRouter, OpenAI, etc.),
  encrypted at rest with AES-256-GCM — keys never stored in plaintext
- Per-key model selection, with a "Test All" button that reports exactly
  which key/model combination failed and why
- Automatic failover: if an active key/model errors mid-task, the app
  silently switches to the next one and continues — no interruption
- Agent Chat tab to talk to your AI and assign tasks
- GitHub Connect (OAuth): the agent can read repo files, propose changes,
  and commit them to a new branch for your review — nothing is pushed to
  `main` without your explicit approval
- Settings: concurrent-agent limit, failover toggle, provider priority order

## Getting started

See the step-by-step setup guide you were given alongside this code for:

1. Running the SQL migration in Supabase
2. Setting environment variables (`.env.example` has the full list)
3. Creating a GitHub OAuth App
4. Deploying to Vercel

## Project structure

```
app/
  (auth)/login/          — login page
  (dashboard)/            — authenticated app shell + pages
    dashboard/            — overview
    keys/                 — API key vault UI
    chat/                 — agent chat UI
    github/                — GitHub connect + task runner UI
    settings/              — agent configuration
  api/                    — route handlers (server-side only)
lib/
  supabase/               — browser/server/middleware Supabase clients
  crypto/vault.ts         — AES-256-GCM encrypt/decrypt for secrets
  ai/providers.ts         — provider adapters (Gemini, OpenAI-compatible, etc.)
  ai/orchestrator.ts      — failover engine
  github/client.ts        — GitHub REST API wrapper
  agent/githubAgent.ts    — plans + commits repo changes via the AI
supabase/migrations/      — SQL schema
types/database.ts         — TypeScript types mirroring the schema
```

## Phase 2 (not yet built)

- Sandboxed code execution so the agent can run/test code before committing
  (currently: the agent proposes a diff, you review and approve it manually)
- Dedicated Anthropic (Claude) message-format adapter in `lib/ai/providers.ts`
  (currently routed through a generic OpenAI-compatible path as a placeholder)
- File deletion support in the GitHub commit flow (currently flagged for
  manual confirmation rather than auto-deleted)
