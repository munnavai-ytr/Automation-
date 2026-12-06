import { NextResponse } from "next/server";
import { createClient, createServiceRoleClient } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/crypto/vault";
import { planRepoChange } from "@/lib/agent/githubAgent";

/**
 * GET /api/github/task
 * Lists this user's GitHub task runs, most recent first.
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data, error } = await supabase
    .from("github_task_runs")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ runs: data });
}

/**
 * POST /api/github/task
 * Body: { repoFullName, branch, instruction, sessionId? }
 *
 * Creates a github_task_runs row in "running" state, asks the agent to plan
 * file changes, then moves the row to "awaiting_approval" so the user can
 * review the diff before anything is committed. No auto-commit here by
 * design — the user asked for a review-before-commit step ("run/test
 * before committing"); since sandbox execution is deferred, manual review
 * is the safety gate in its place.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json();
  const { repoFullName, branch, instruction, sessionId } = body as {
    repoFullName: string;
    branch: string;
    instruction: string;
    sessionId?: string;
  };

  if (!repoFullName || !instruction) {
    return NextResponse.json(
      { error: "repoFullName and instruction are required" },
      { status: 400 }
    );
  }

  const admin = createServiceRoleClient();
  const { data: conn } = await admin
    .from("github_connections")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!conn) {
    return NextResponse.json({ error: "GitHub not connected" }, { status: 400 });
  }

  const resolvedBranch = branch || "main";

  const { data: run } = await admin
    .from("github_task_runs")
    .insert({
      user_id: user.id,
      session_id: sessionId ?? null,
      repo_full_name: repoFullName,
      base_branch: resolvedBranch,
      instruction,
      status: "running",
    })
    .select("*")
    .single();

  if (!run) {
    return NextResponse.json({ error: "Failed to create task run" }, { status: 500 });
  }

  try {
    const githubToken = decryptSecret({ ciphertext: conn.encrypted_token, iv: conn.iv });
    const plan = await planRepoChange({
      userId: user.id,
      sessionId: sessionId ?? null,
      repoFullName,
      branch: resolvedBranch,
      instruction,
      githubToken,
    });

    const fileChanges = plan.fileChanges.map((c) => ({
      path: c.path,
      action: c.action,
      diff_summary: c.diffSummary,
    }));

    await admin
      .from("github_task_runs")
      .update({
        status: "awaiting_approval",
        file_changes: fileChanges,
        pending_plan: { fileChanges: plan.fileChanges },
      })
      .eq("id", run.id);

    return NextResponse.json({
      taskRunId: run.id,
      summary: plan.summary,
      fileChanges: plan.fileChanges,
      status: "awaiting_approval",
    });
  } catch (e) {
    const errorMsg = e instanceof Error ? e.message : "Agent failed to plan changes";
    await admin
      .from("github_task_runs")
      .update({ status: "failed", error: errorMsg })
      .eq("id", run.id);
    return NextResponse.json({ error: errorMsg }, { status: 502 });
  }
}
