const GITHUB_API = "https://api.github.com";

export interface GithubRepo {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
  default_branch: string;
  description: string | null;
  updated_at: string;
}

function headers(token: string) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

export async function listUserRepos(token: string): Promise<GithubRepo[]> {
  const res = await fetch(`${GITHUB_API}/user/repos?per_page=100&sort=updated`, {
    headers: headers(token),
  });
  if (!res.ok) throw new Error(`GitHub API error: ${res.status} ${await res.text()}`);
  return res.json();
}

export async function getFileContent(
  token: string,
  repoFullName: string,
  path: string,
  ref?: string
): Promise<{ content: string; sha: string } | null> {
  const url = `${GITHUB_API}/repos/${repoFullName}/contents/${encodeURIComponent(path)}${
    ref ? `?ref=${ref}` : ""
  }`;
  const res = await fetch(url, { headers: headers(token) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub API error: ${res.status} ${await res.text()}`);
  const data = await res.json();
  const content = Buffer.from(data.content, "base64").toString("utf-8");
  return { content, sha: data.sha };
}

export async function listRepoTree(
  token: string,
  repoFullName: string,
  branch: string
): Promise<{ path: string; type: string }[]> {
  const res = await fetch(
    `${GITHUB_API}/repos/${repoFullName}/git/trees/${branch}?recursive=1`,
    { headers: headers(token) }
  );
  if (!res.ok) throw new Error(`GitHub API error: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return data.tree.map((t: { path: string; type: string }) => ({
    path: t.path,
    type: t.type,
  }));
}

export async function createOrUpdateFile(
  token: string,
  repoFullName: string,
  path: string,
  content: string,
  message: string,
  branch: string,
  existingSha?: string
): Promise<{ commitSha: string }> {
  const res = await fetch(
    `${GITHUB_API}/repos/${repoFullName}/contents/${encodeURIComponent(path)}`,
    {
      method: "PUT",
      headers: { ...headers(token), "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        content: Buffer.from(content, "utf-8").toString("base64"),
        branch,
        ...(existingSha ? { sha: existingSha } : {}),
      }),
    }
  );
  if (!res.ok) throw new Error(`GitHub API error: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return { commitSha: data.commit.sha };
}

export async function createBranch(
  token: string,
  repoFullName: string,
  newBranch: string,
  fromBranch: string
): Promise<void> {
  const refRes = await fetch(
    `${GITHUB_API}/repos/${repoFullName}/git/ref/heads/${fromBranch}`,
    { headers: headers(token) }
  );
  if (!refRes.ok) throw new Error(`GitHub API error: ${refRes.status} ${await refRes.text()}`);
  const refData = await refRes.json();

  const res = await fetch(`${GITHUB_API}/repos/${repoFullName}/git/refs`, {
    method: "POST",
    headers: { ...headers(token), "Content-Type": "application/json" },
    body: JSON.stringify({
      ref: `refs/heads/${newBranch}`,
      sha: refData.object.sha,
    }),
  });
  if (!res.ok && res.status !== 422) {
    // 422 = branch already exists, which is fine to ignore
    throw new Error(`GitHub API error: ${res.status} ${await res.text()}`);
  }
}

export async function getAuthenticatedUser(
  token: string
): Promise<{ login: string; id: number }> {
  const res = await fetch(`${GITHUB_API}/user`, { headers: headers(token) });
  if (!res.ok) throw new Error(`GitHub API error: ${res.status} ${await res.text()}`);
  return res.json();
}
