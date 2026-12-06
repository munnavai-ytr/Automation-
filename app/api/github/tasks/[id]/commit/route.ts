import { NextRequest, NextResponse } from 'next/server';
import { decryptSecret } from '@/lib/crypto';
import { getOrCreateAgentConfig } from '@/lib/ai/orchestrator';
import { commitChangesToNewBranch } from '@/lib/github/client';
import { createServerSupabaseClient } from '@/lib/supabase/server';

function buildBranchSlug(instruction: string, taskId: string): string {
  const slug = instruction
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const shortId = taskId.slice(0, 6);
  return `automation/${slug || 'agent-task'}-${shortId}`;
}

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const [config, taskRes, connRes] = await Promise.all([
      getOrCreateAgentConfig(supabase, user.id),
      supabase
        .from('github_task_runs')
        .select('*')
        .eq('id', id)
        .eq('user_id', user.id)
        .maybeSingle(),
      supabase
        .from('github_connections')
        .select('encrypted_token')
        .eq('user_id', user.id)
        .maybeSingle(),
    ]);

    if (taskRes.error || !taskRes.data) {
      return NextResponse.json({ error: 'Task not found' }, { status: 404 });
    }

    const task = taskRes.data;
    if (task.status !== 'awaiting_review') {
      return NextResponse.json(
        { error: `Task cannot be committed from status "${task.status}".` },
        { status: 400 }
      );
    }

    if (connRes.error || !connRes.data) {
      return NextResponse.json(
        { error: 'GitHub account is disconnected.' },
        { status: 400 }
      );
    }

    const [owner, repo] = task.repo_full_name.split('/');
    if (!owner || !repo) {
      return NextResponse.json({ error: 'Invalid repository identifier' }, { status: 400 });
    }

    await supabase
      .from('github_task_runs')
      .update({ status: 'committing' })
      .eq('id', task.id)
      .eq('user_id', user.id);

    const token = decryptSecret(connRes.data.encrypted_token);
    const targetBranch = buildBranchSlug(task.instruction, task.id);

    try {
      const { commitSha, compareUrl } = await commitChangesToNewBranch({
        token,
        owner,
        repo,
        baseBranch: task.base_branch,
        targetBranch,
        commitMessage: `Automation: ${task.instruction.slice(0, 72)}`,
        changes: task.proposed_changes,
        concurrentLimit: config.concurrent_limit,
      });

      const { data: updated, error: updateErr } = await supabase
        .from('github_task_runs')
        .update({
          status: 'completed',
          target_branch: targetBranch,
          commit_sha: commitSha,
          compare_url: compareUrl,
        })
        .eq('id', task.id)
        .eq('user_id', user.id)
        .select('*')
        .single();

      if (updateErr || !updated) {
        throw new Error(updateErr?.message ?? 'Failed to save commit metadata');
      }

      return NextResponse.json({ task: updated });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'GitHub commit failed';
      await supabase
        .from('github_task_runs')
        .update({
          status: 'awaiting_review',
          error_message: message,
        })
        .eq('id', task.id)
        .eq('user_id', user.id);

      return NextResponse.json({ error: message }, { status: 502 });
    }
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Commit action failed' },
      { status: 500 }
    );
  }
}
