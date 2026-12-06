import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { decryptSecret } from '@/lib/crypto';
import {
  getOrCreateAgentConfig,
  OrchestrationExhaustedError,
  runWithFailover,
} from '@/lib/ai/orchestrator';
import {
  getRepoFileContent,
  getRepoFileTree,
  getRepoMetadata,
} from '@/lib/github/client';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { mapWithConcurrency } from '@/lib/utils/concurrency';
import type { ProposedFileChange } from '@/types/database';

const planRequestSchema = z.object({
  repoFullName: z
    .string()
    .trim()
    .regex(/^[^/\s]+\/[^/\s]+$/, 'Invalid repository name (expected owner/repo)'),
  instruction: z.string().trim().min(4, 'Instruction is too short').max(8000),
});

const aiPlanSchema = z.object({
  planSummary: z.string().min(1),
  contextFiles: z.array(z.string()).optional().default([]),
  operations: z
    .array(
      z.object({
        path: z.string().min(1),
        action: z.enum(['create', 'update', 'delete']),
        reason: z.string().min(1),
      })
    )
    .min(1)
    .max(20),
});

const aiGenerateSchema = z.object({
  changes: z
    .array(
      z.object({
        path: z.string().min(1),
        action: z.enum(['create', 'update', 'delete']),
        reason: z.string().min(1),
        summary: z.string().min(1),
        content: z.string().optional(),
      })
    )
    .min(1),
});

function extractJsonObject<T>(rawText: string, schema: z.ZodType<T>): T {
  const trimmed = rawText.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('Model response did not contain a valid JSON object.');
  }

  const slice = candidate.slice(firstBrace, lastBrace + 1);
  const parsedJson = JSON.parse(slice) as unknown;
  return schema.parse(parsedJson);
}

function sanitizeRepoPath(p: string): string {
  return p.replace(/^\/+/, '').replace(/\.\.\//g, '');
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const parsed = planRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid request' },
        { status: 400 }
      );
    }

    const { repoFullName, instruction } = parsed.data;
    const [owner, repo] = repoFullName.split('/');

    const [config, connRes] = await Promise.all([
      getOrCreateAgentConfig(supabase, user.id),
      supabase
        .from('github_connections')
        .select('encrypted_token')
        .eq('user_id', user.id)
        .maybeSingle(),
    ]);

    if (connRes.error || !connRes.data) {
      return NextResponse.json(
        { error: 'GitHub account is not connected.' },
        { status: 400 }
      );
    }

    const githubToken = decryptSecret(connRes.data.encrypted_token);

    // 1. Resolve the repository's actual default branch (never hardcode "main")
    const repoMeta = await getRepoMetadata(githubToken, owner, repo);
    const baseBranch = repoMeta.default_branch;

    // Create initial task record
    const { data: taskRow, error: insertErr } = await supabase
      .from('github_task_runs')
      .insert({
        user_id: user.id,
        repo_full_name: repoMeta.full_name,
        base_branch: baseBranch,
        instruction,
        status: 'planning',
      })
      .select('*')
      .single();

    if (insertErr || !taskRow) {
      return NextResponse.json(
        { error: insertErr?.message ?? 'Failed to initialize task run' },
        { status: 500 }
      );
    }

    try {
      // 2. Read file tree from resolved baseBranch
      const fileTree = await getRepoFileTree(githubToken, owner, repo, baseBranch);

      // 3. Ask AI (via failover orchestrator) to plan changes
      const planPrompt = [
        `Repository: ${repoMeta.full_name} (default branch: ${baseBranch})`,
        `User instruction: ${instruction}`,
        '',
        'Repository file tree:',
        fileTree.join('\n'),
        '',
        'Respond ONLY with a valid JSON object matching this exact schema (no markdown commentary outside JSON):',
        JSON.stringify(
          {
            planSummary: 'Brief 1-2 sentence overview of the implementation plan.',
            contextFiles: ['optional/existing/file/to/read/for/context.ts'],
            operations: [
              {
                path: 'relative/path/to/file.ts',
                action: 'create | update | delete',
                reason: 'Why this file needs to be created, updated, or deleted.',
              },
            ],
          },
          null,
          2
        ),
      ].join('\n');

      const planResult = await runWithFailover({
        supabase,
        userId: user.id,
        context: 'github_plan',
        systemPrompt:
          'You are an expert senior software architect. Plan minimal, clean, production-safe repository changes and output strictly valid JSON.',
        messages: [{ role: 'user', content: planPrompt }],
        temperature: 0.2,
      });

      const plan = extractJsonObject(planResult.text, aiPlanSchema);

      // 4. Read current content of files that need updating + requested context files (bounded by concurrent_limit)
      const pathsToRead = Array.from(
        new Set([
          ...plan.operations
            .filter((op) => op.action === 'update')
            .map((op) => sanitizeRepoPath(op.path)),
          ...(plan.contextFiles ?? []).slice(0, 6).map(sanitizeRepoPath),
        ])
      );

      const fileContents = await mapWithConcurrency(
        pathsToRead,
        config.concurrent_limit,
        async (filePath) => {
          const content = await getRepoFileContent(
            githubToken,
            owner,
            repo,
            filePath,
            baseBranch
          );
          return { path: filePath, content };
        }
      );

      // 5. Ask AI (via failover orchestrator) to produce full new file contents
      const existingFilesBlock = fileContents
        .map((f) =>
          f.content !== null
            ? `--- FILE: ${f.path} ---\n${f.content.slice(0, 18000)}\n--- END FILE ---`
            : `--- FILE: ${f.path} (not found or binary) ---`
        )
        .join('\n\n');

      const generatePrompt = [
        `Repository: ${repoMeta.full_name} (base branch: ${baseBranch})`,
        `Instruction: ${instruction}`,
        `Plan summary: ${plan.planSummary}`,
        '',
        'Planned operations:',
        JSON.stringify(plan.operations, null, 2),
        '',
        'Current file contents:',
        existingFilesBlock || '(No existing files needed)',
        '',
        'Produce the FULL updated/created file contents for every create/update operation, plus a crisp one-line diff summary for every operation.',
        'For delete operations, omit content or leave it undefined.',
        'Respond ONLY with a valid JSON object matching:',
        JSON.stringify(
          {
            changes: [
              {
                path: 'relative/path/to/file.ts',
                action: 'create | update | delete',
                reason: 'Why this change is made',
                summary: 'One-line diff summary (e.g., Added theme toggle switch and persisted preference)',
                content: 'Full file text here (for create/update)',
              },
            ],
          },
          null,
          2
        ),
      ].join('\n');

      const genResult = await runWithFailover({
        supabase,
        userId: user.id,
        context: 'github_generate',
        systemPrompt:
          'You are a senior software engineer. Output strictly valid JSON containing complete, syntactically valid file contents with no truncation or placeholders.',
        messages: [{ role: 'user', content: generatePrompt }],
        temperature: 0.2,
        maxTokens: 8192,
      });

      const generated = extractJsonObject(genResult.text, aiGenerateSchema);
      const proposedChanges: ProposedFileChange[] = generated.changes.map((c) => ({
        path: sanitizeRepoPath(c.path),
        action: c.action,
        reason: c.reason,
        summary: c.summary,
        content: c.action === 'delete' ? undefined : c.content ?? '',
      }));

      const { data: updatedTask, error: updateErr } = await supabase
        .from('github_task_runs')
        .update({
          status: 'awaiting_review',
          plan_summary: plan.planSummary,
          proposed_changes: proposedChanges,
          provider_used: genResult.providerUsed,
          model_used: genResult.modelUsed,
          failover_occurred: planResult.failoverOccurred || genResult.failoverOccurred,
        })
        .eq('id', taskRow.id)
        .eq('user_id', user.id)
        .select('*')
        .single();

      if (updateErr || !updatedTask) {
        throw new Error(updateErr?.message ?? 'Failed to save review payload');
      }

      return NextResponse.json({ task: updatedTask });
    } catch (err) {
      const errorMessage =
        err instanceof OrchestrationExhaustedError || err instanceof Error
          ? err.message
          : 'Failed to generate repository plan';

      await supabase
        .from('github_task_runs')
        .update({
          status: 'failed',
          error_message: errorMessage,
        })
        .eq('id', taskRow.id)
        .eq('user_id', user.id);

      return NextResponse.json({ error: errorMessage, taskId: taskRow.id }, { status: 502 });
    }
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'GitHub task planning failed' },
      { status: 500 }
    );
  }
}
