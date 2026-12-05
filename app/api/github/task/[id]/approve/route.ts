import { NextResponse } from "next/server";
import { createClient, createServiceRoleClient } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/crypto/vault";
import { commitPlan } from "@/lib/agent/githubAgent";
import { nanoid } from "nanoid";

/**
 * POST /api/github/task/[id]/approve
 * Commits the pending plan to a new branch. Requires the task to be in
 * "awaiting_approval" state — this is the explicit permission gate the
 * user controls before any write touches their repo.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const admin = createServiceRoleClient();
  const { data: run } = await admin
    .from("github_task_runs")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .single();

  if (!run) return NextResponse.json({ error: "Task run not found" }, { status: 404 });
  if (run.status !== "awaiting_approval") {
    return NextResponse.json(
      { error: `Task is in "${run.status}" state, not awaiting approval` },
      { status: 400 }
    );
  }
  if (!run.pending_plan?.fileChanges?.length) {
    return NextResponse.json({ error: "No pending plan to commit" }, { status: 400 });
  }

  const { data: conn } = await admin
    .from("github_connections")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!conn) return NextResponse.json({ error: "GitHub not connected" }, { status: 400 });

  await admin.from("github_task_runs").update({ status: "running" }).eq("id", id);

  try {
    const githubToken = decryptSecret({ ciphertext: conn.encrypted_token, iv: conn.iv });
    const branchName = `automation/${nanoid(8)}`;

    const result = await commitPlan({
      githubToken,
      repoFullName: run.repo_full_name,
      baseBranch: run.base_branch || "main",
      newBranchName: branchName,
      fileChanges: run.pending_plan.fileChanges,
      commitMessage: run.instruction.slice(0, 60),
    });

    await admin
      .from("github_task_runs")
      .update({
        status: "completed",
        commit_sha: result.commitSha,
        branch_name: result.branchName,
        file_changes: result.appliedChanges,
      })
      .eq("id", id);

    return NextResponse.json({
      status: "completed",
      commitSha: result.commitSha,
      branchName: result.branchName,
      compareUrl: `https://github.com/${run.repo_full_name}/compare/${run.base_branch || "main"}...${result.branchName}`,
    });
  } catch (e) {
    const errorMsg = e instanceof Error ? e.message : "Failed to commit changes";
    await admin
      .from("github_task_runs")
      .update({ status: "failed", error: errorMsg })
      .eq("id", id);
    return NextResponse.json({ error: errorMsg }, { status: 502 });
  }
}
