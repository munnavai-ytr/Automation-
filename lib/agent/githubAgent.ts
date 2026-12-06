import { decryptSecret } from "@/lib/crypto/vault";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { buildCandidateQueue, runWithFailover } from "@/lib/ai/orchestrator";
import {
  getFileContent,
  listRepoTree,
  createOrUpdateFile,
  createBranch,
} from "@/lib/github/client";
import type { ApiKeyRow, AgentConfigRow, FileChange } from "@/types/database";

export interface AgentPlanResult {
  summary: string;
  fileChanges: Array<{
    path: string;
    action: "create" | "update" | "delete";
    newContent: string;
    diffSummary: string;
  }>;
}

/**
 * Asks the AI (via the failover-protected orchestrator) to plan a set of
 * file changes against the given repo for the given instruction.
 *
 * IMPORTANT: this does NOT execute/test the code (sandbox execution is out
 * of scope for this phase). It only reads files, asks the model to propose
 * changes, and returns a plan for the user to review before committing.
 */
export async function planRepoChange(params: {
  userId: string;
  sessionId: string | null;
  repoFullName: string;
  branch: string;
  instruction: string;
  githubToken: string;
}): Promise<AgentPlanResult> {
  const { userId, sessionId, repoFullName, branch, instruction, githubToken } = params;
  const admin = createServiceRoleClient();

  const [{ data: keys }, { data: config }] = await Promise.all([
    admin.from("api_keys").select("*").eq("user_id", userId),
    admin.from("agent_configs").select("*").eq("user_id", userId).maybeSingle(),
  ]);

  const typedConfig = config as AgentConfigRow | null;
  const candidates = buildCandidateQueue(
    (keys ?? []) as ApiKeyRow[],
    typedConfig?.preferred_provider_order ?? ["gemini", "openrouter", "deepseek"]
  );

  // Give the model a lightweight view of the repo structure so it can
  // decide which files are relevant, without dumping the whole repo.
  const tree = await listRepoTree(githubToken, repoFullName, branch);
  const fileList = tree
    .filter((t) => t.type === "blob")
    .map((t) => t.path)
    .slice(0, 500) // cap to keep prompt size sane
    .join("\n");

  const planningPrompt = `You are a senior software engineer agent with read/write access to a GitHub repository (no code execution available yet).

Repository: ${repoFullName}
Branch: ${branch}

File list (partial if truncated):
${fileList}

Task from the user: "${instruction}"

Respond with a JSON object ONLY, no markdown fences, no prose outside the JSON, in this exact shape:
{
  "summary": "one or two sentence summary of what you're going to do",
  "fileChanges": [
    { "path": "relative/path.ts", "action": "create|update|delete", "diffSummary": "short description of this specific change" }
  ],
  "filesToRead": ["path/of/file/to/read/before/writing.ts"]
}

First, list in "filesToRead" every existing file whose current content you need to see before writing new content (for "update" actions this is almost always required). Keep "fileChanges" as your plan; do not include "newContent" yet — that will be requested in a second pass.`;

  const planMessages = [{ role: "user", content: planningPrompt }];
  const planResponse = await runWithFailover({
    userId,
    sessionId,
    messages: planMessages,
    candidates,
  });

  const plan = safeParseJson(planResponse.content);
  if (!plan || !Array.isArray(plan.fileChanges)) {
    throw new Error(
      "Agent did not return a valid plan. Raw response: " + planResponse.content.slice(0, 300)
    );
  }

  // Read the files the model asked for.
  const filesToRead: string[] = plan.filesToRead ?? [];
  const fileContents: Record<string, string> = {};
  for (const path of filesToRead.slice(0, 20)) {
    const file = await getFileContent(githubToken, repoFullName, path, branch);
    if (file) fileContents[path] = file.content;
  }

  // Second pass: ask the model to actually produce the new file contents.
  const writingPrompt = `Here is the current content of the files you requested:

${Object.entries(fileContents)
  .map(([path, content]) => `--- ${path} ---\n${content.slice(0, 4000)}`)
  .join("\n\n")}

Your plan was:
${JSON.stringify(plan.fileChanges, null, 2)}

Now respond with JSON ONLY in this exact shape:
{
  "summary": "final one or two sentence summary",
  "fileChanges": [
    { "path": "relative/path.ts", "action": "create|update|delete", "newContent": "FULL new file content here (empty string if action is delete)", "diffSummary": "short description" }
  ]
}

Write complete, production-ready file contents — not snippets or placeholders.`;

  const writingResponse = await runWithFailover({
    userId,
    sessionId,
    messages: [...planMessages, { role: "assistant", content: planResponse.content }, { role: "user", content: writingPrompt }],
    candidates,
  });

  const finalPlan = safeParseJson(writingResponse.content);
  if (!finalPlan || !Array.isArray(finalPlan.fileChanges)) {
    throw new Error(
      "Agent did not return valid file changes. Raw response: " +
        writingResponse.content.slice(0, 300)
    );
  }

  return {
    summary: finalPlan.summary ?? plan.summary ?? "Changes planned",
    fileChanges: finalPlan.fileChanges as AgentPlanResult["fileChanges"],
  };
}

/**
 * Commits an approved plan to a new branch (never directly to main/master)
 * and returns the commit sha + branch name.
 */
export async function commitPlan(params: {
  githubToken: string;
  repoFullName: string;
  baseBranch: string;
  newBranchName: string;
  fileChanges: AgentPlanResult["fileChanges"];
  commitMessage: string;
}): Promise<{ commitSha: string; branchName: string; appliedChanges: FileChange[] }> {
  const { githubToken, repoFullName, baseBranch, newBranchName, fileChanges, commitMessage } =
    params;

  await createBranch(githubToken, repoFullName, newBranchName, baseBranch);

  let lastCommitSha = "";
  const appliedChanges: FileChange[] = [];

  for (const change of fileChanges) {
    if (change.action === "delete") {
      // Deletion requires the current sha; fetch it first.
      const existing = await getFileContent(githubToken, repoFullName, change.path, newBranchName);
      if (existing) {
        // GitHub's delete-file endpoint isn't wrapped yet in client.ts;
        // treat as update-to-empty for now is unsafe, so we skip actual
        // deletion in this phase and just record intent for the user.
        appliedChanges.push({
          path: change.path,
          action: "delete",
          diff_summary: change.diffSummary + " (deletion requires manual confirmation)",
        });
      }
      continue;
    }

    const existing = await getFileContent(githubToken, repoFullName, change.path, newBranchName);
    const result = await createOrUpdateFile(
      githubToken,
      repoFullName,
      change.path,
      change.newContent,
      `${commitMessage}: ${change.path}`,
      newBranchName,
      existing?.sha
    );
    lastCommitSha = result.commitSha;
    appliedChanges.push({
      path: change.path,
      action: change.action,
      diff_summary: change.diffSummary,
    });
  }

  return { commitSha: lastCommitSha, branchName: newBranchName, appliedChanges };
}

function safeParseJson(text: string): { summary?: string; fileChanges?: unknown[]; filesToRead?: string[] } | null {
  // Strip markdown code fences if the model added them despite instructions.
  const cleaned = text
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "");
  try {
    return JSON.parse(cleaned);
  } catch {
    // Try to find the first { ... last } as a fallback.
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}
