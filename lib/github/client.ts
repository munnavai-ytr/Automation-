import 'server-only';
import { mapWithConcurrency } from '@/lib/utils/concurrency';
import type { GithubRepoItem, ProposedFileChange } from '@/types/database';

export type { GithubRepoItem };

const GITHUB_API = 'https://api.github.com';

export async function githubApiFetch<T>(
  token: string,
  path: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(`${GITHUB_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Automation-Control-Center',
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(25000),
  });

  if (!res.ok) {
    const errText = await res.text();
    let msg = `GitHub API error (${res.status})`;
    try {
      const parsed = JSON.parse(errText) as { message?: string };
      if (parsed.message) msg = `GitHub API (${res.status}): ${parsed.message}`;
    } catch {
      if (errText) msg = `GitHub API (${res.status}): ${errText.slice(0, 180)}`;
    }
    throw new Error(msg);
  }

  return (await res.json()) as T;
}

function encodeRepoPath(filePath: string): string {
  return filePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export async function listUserRepos(token: string): Promise<GithubRepoItem[]> {
  const raw = await githubApiFetch<
    Array<{
      id: number;
      name: string;
      full_name: string;
      owner: { login: string };
      private: boolean;
      default_branch: string;
      html_url: string;
      description: string | null;
      updated_at: string;
    }>
  >(
    token,
    '/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member'
  );

  return raw.map((r) => ({
    id: r.id,
    name: r.name,
    full_name: r.full_name,
    owner: r.owner.login,
    private: r.private,
    default_branch: r.default_branch,
    html_url: r.html_url,
    description: r.description,
    updated_at: r.updated_at,
  }));
}

export async function getRepoMetadata(
  token: string,
  owner: string,
  repo: string
): Promise<{ full_name: string; default_branch: string; html_url: string }> {
  return githubApiFetch<{
    full_name: string;
    default_branch: string;
    html_url: string;
  }>(token, `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);
}

const IGNORED_TREE_PREFIXES = ['.git/', 'node_modules/', '.next/', 'dist/', 'build/', '.vercel/'];

export async function getRepoFileTree(
  token: string,
  owner: string,
  repo: string,
  branch: string
): Promise<string[]> {
  const data = await githubApiFetch<{
    truncated: boolean;
    tree: Array<{ path: string; type: 'blob' | 'tree'; size?: number }>;
  }>(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo
    )}/git/trees/${encodeURIComponent(branch)}?recursive=1`
  );

  return data.tree
    .filter((entry) => entry.type === 'blob')
    .map((entry) => entry.path)
    .filter((p) => !IGNORED_TREE_PREFIXES.some((prefix) => p.startsWith(prefix)))
    .slice(0, 500);
}

export async function getRepoFileContent(
  token: string,
  owner: string,
  repo: string,
  filePath: string,
  branch: string
): Promise<string | null> {
  try {
    const res = await githubApiFetch<{
      content?: string;
      encoding?: string;
      type?: string;
    }>(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodeRepoPath(
        filePath
      )}?ref=${encodeURIComponent(branch)}`
    );

    if (res.type !== 'file' || !res.content) {
      return null;
    }

    if (res.encoding === 'base64') {
      return Buffer.from(res.content.replace(/\n/g, ''), 'base64').toString('utf8');
    }
    return res.content;
  } catch {
    return null;
  }
}

export async function commitChangesToNewBranch(params: {
  token: string;
  owner: string;
  repo: string;
  baseBranch: string;
  targetBranch: string;
  commitMessage: string;
  changes: ProposedFileChange[];
  concurrentLimit: number;
}): Promise<{ commitSha: string; compareUrl: string }> {
  const { token, owner, repo, baseBranch, targetBranch, commitMessage, changes, concurrentLimit } =
    params;

  // 1. Resolve exact base branch commit SHA
  const baseRef = await githubApiFetch<{ object: { sha: string } }>(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo
    )}/git/ref/heads/${encodeURIComponent(baseBranch)}`
  );
  const baseCommitSha = baseRef.object.sha;

  // 2. Get base commit's tree SHA
  const baseCommit = await githubApiFetch<{ tree: { sha: string } }>(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/commits/${baseCommitSha}`
  );
  const baseTreeSha = baseCommit.tree.sha;

  // 3. Create blobs for create/update changes bounded by concurrentLimit
  const writeChanges = changes.filter((c) => c.action === 'create' || c.action === 'update');
  const blobResults = await mapWithConcurrency(
    writeChanges,
    concurrentLimit,
    async (change) => {
      const blob = await githubApiFetch<{ sha: string }>(
        token,
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs`,
        {
          method: 'POST',
          body: JSON.stringify({
            content: change.content ?? '',
            encoding: 'utf-8',
          }),
        }
      );
      return { path: change.path, sha: blob.sha };
    }
  );

  const treeEntries: Array<{
    path: string;
    mode: '100644';
    type: 'blob';
    sha: string | null;
  }> = [
    ...blobResults.map((b) => ({
      path: b.path,
      mode: '100644' as const,
      type: 'blob' as const,
      sha: b.sha,
    })),
    ...changes
      .filter((c) => c.action === 'delete')
      .map((c) => ({
        path: c.path,
        mode: '100644' as const,
        type: 'blob' as const,
        sha: null,
      })),
  ];

  // 4. Create new tree
  const newTree = await githubApiFetch<{ sha: string }>(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees`,
    {
      method: 'POST',
      body: JSON.stringify({
        base_tree: baseTreeSha,
        tree: treeEntries,
      }),
    }
  );

  // 5. Create commit on top of baseCommitSha
  const newCommit = await githubApiFetch<{ sha: string }>(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/commits`,
    {
      method: 'POST',
      body: JSON.stringify({
        message: commitMessage,
        tree: newTree.sha,
        parents: [baseCommitSha],
      }),
    }
  );

  // 6. Create new branch ref (never commit directly to baseBranch)
  await githubApiFetch<{ ref: string }>(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs`,
    {
      method: 'POST',
      body: JSON.stringify({
        ref: `refs/heads/${targetBranch}`,
        sha: newCommit.sha,
      }),
    }
  );

  const compareUrl = `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(
    repo
  )}/compare/${encodeURIComponent(baseBranch)}...${encodeURIComponent(targetBranch)}?expand=1`;

  return { commitSha: newCommit.sha, compareUrl };
}
