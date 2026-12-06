import type { GitHubContentEntry } from '@/lib/types/database';

const GITHUB_API_BASE = 'https://api.github.com';
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_TEXT_FILE_BYTES = 200 * 1024; // 200 KB

export type GitHubErrorCode =
  | 'invalid_token'
  | 'forbidden_or_rate_limited'
  | 'not_found'
  | 'unknown';

export class GitHubApiError extends Error {
  code: GitHubErrorCode;
  httpStatus: number | null;

  constructor(code: GitHubErrorCode, message: string, httpStatus: number | null = null) {
    super(message);
    this.name = 'GitHubApiError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export function redactGitHubToken(text: string, token?: string): string {
  let clean = text;
  if (token && token.length >= 4) {
    clean = clean.split(token).join('[REDACTED]');
  }
  clean = clean
    .replace(/\bBearer\s+[A-Za-z0-9._-]{8,}/gi, 'Bearer [REDACTED]')
    .replace(
      /\b(github_pat_[A-Za-z0-9_]{10,}|gh[pousr]_[A-Za-z0-9]{10,})/g,
      '[REDACTED]'
    )
    .replace(/\s+/g, ' ')
    .trim();

  if (clean.length > 260) {
    return `${clean.slice(0, 257)}...`;
  }
  return clean;
}

function parseExpirationHeader(raw: string | null): string | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC$/i.test(trimmed)
    ? trimmed.replace(' ', 'T').replace(/ UTC$/i, 'Z')
    : trimmed;
  const timestamp = Date.parse(normalized);
  if (Number.isNaN(timestamp)) return null;
  return new Date(timestamp).toISOString();
}

function mapGitHubHttpError(
  status: number,
  bodyText: string,
  headers: Headers,
  token?: string
): GitHubApiError {
  let apiMessage = '';
  try {
    const parsed = JSON.parse(bodyText) as { message?: unknown };
    if (typeof parsed.message === 'string') {
      apiMessage = parsed.message;
    }
  } catch {
    apiMessage = bodyText;
  }

  const cleanDetail = redactGitHubToken(apiMessage, token);

  if (status === 401) {
    return new GitHubApiError(
      'invalid_token',
      'GitHub rejected this token (invalid or expired).',
      401
    );
  }

  if (status === 403) {
    const remaining = headers.get('x-ratelimit-remaining');
    const isRateLimit =
      remaining === '0' || /rate limit/i.test(cleanDetail);
    return new GitHubApiError(
      'forbidden_or_rate_limited',
      isRateLimit
        ? 'GitHub API rate limit exceeded. Please try again shortly.'
        : cleanDetail
          ? `Access forbidden: ${cleanDetail}`
          : 'Token lacks required repository permissions.',
      403
    );
  }

  if (status === 404) {
    return new GitHubApiError(
      'not_found',
      'Requested GitHub resource was not found or is inaccessible.',
      404
    );
  }

  return new GitHubApiError(
    'unknown',
    cleanDetail
      ? `GitHub request failed (${status}): ${cleanDetail}`
      : `GitHub request failed with status ${status}.`,
    status
  );
}

export async function ghFetch(
  token: string,
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  if (typeof window !== 'undefined') {
    throw new Error('GitHub API client must only execute on the server.');
  }

  const trimmedPath = path.trim();
  if (!trimmedPath.startsWith('/') || trimmedPath.startsWith('//')) {
    throw new GitHubApiError('unknown', 'Invalid GitHub API path.');
  }

  const targetUrl = new URL(trimmedPath, GITHUB_API_BASE);
  if (targetUrl.origin !== GITHUB_API_BASE) {
    throw new GitHubApiError('unknown', 'Invalid GitHub API destination.');
  }

  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  headers.set('Accept', 'application/vnd.github+json');
  headers.set('X-GitHub-Api-Version', '2022-11-28');
  headers.set('User-Agent', 'AgentForge');

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(targetUrl.toString(), {
      ...init,
      headers,
      redirect: 'error',
      cache: 'no-store',
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw mapGitHubHttpError(
        response.status,
        errorText,
        response.headers,
        token
      );
    }

    return response;
  } catch (err) {
    if (err instanceof GitHubApiError) {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new GitHubApiError(
        'unknown',
        'GitHub API request timed out after 15 seconds.'
      );
    }
    const rawMsg = err instanceof Error ? err.message : 'Network error.';
    throw new GitHubApiError(
      'unknown',
      `Unable to reach GitHub: ${redactGitHubToken(rawMsg, token)}`
    );
  } finally {
    clearTimeout(timeoutId);
  }
}

export interface VerifiedGitHubUser {
  login: string;
  avatarUrl: string | null;
  expiresAt: string | null;
}

export async function verifyToken(token: string): Promise<VerifiedGitHubUser> {
  const response = await ghFetch(token, '/user', { method: 'GET' });
  const data = (await response.json()) as {
    login?: unknown;
    avatar_url?: unknown;
  };

  if (typeof data.login !== 'string' || !data.login.trim()) {
    throw new GitHubApiError(
      'unknown',
      'GitHub did not return a valid user login.'
    );
  }

  const avatarUrl =
    typeof data.avatar_url === 'string' &&
    data.avatar_url.startsWith('https://')
      ? data.avatar_url
      : null;

  const expiresAt = parseExpirationHeader(
    response.headers.get('github-authentication-token-expiration')
  );

  return {
    login: data.login.trim(),
    avatarUrl,
    expiresAt,
  };
}

export interface AccessibleGitHubRepo {
  full_name: string;
  private: boolean;
  default_branch: string;
  permissions: {
    push: boolean;
  };
}

export async function listAccessibleRepos(
  token: string
): Promise<AccessibleGitHubRepo[]> {
  const response = await ghFetch(
    token,
    '/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator',
    { method: 'GET' }
  );
  const data = (await response.json()) as unknown;

  if (!Array.isArray(data)) {
    return [];
  }

  const repos: AccessibleGitHubRepo[] = [];
  for (const item of data) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (typeof record.full_name !== 'string') continue;

    const perms =
      record.permissions && typeof record.permissions === 'object'
        ? (record.permissions as Record<string, unknown>)
        : {};

    repos.push({
      full_name: record.full_name,
      private: Boolean(record.private),
      default_branch:
        typeof record.default_branch === 'string' && record.default_branch
          ? record.default_branch
          : 'main',
      permissions: {
        push: Boolean(perms.push),
      },
    });
  }

  return repos;
}

export type RepoContentsResult =
  | {
      kind: 'dir';
      path: string;
      entries: GitHubContentEntry[];
    }
  | {
      kind: 'file';
      name: string;
      path: string;
      size: number;
      content: string;
    }
  | {
      kind: 'binary_or_too_large';
      name: string;
      path: string;
      size: number;
      message: string;
    };

export function isValidRepoFullName(fullName: string): boolean {
  return /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(fullName);
}

function encodeRepoPath(rawPath: string): {
  cleanPath: string;
  encodedPath: string;
} {
  const trimmed = rawPath.replace(/^\/+|\/+$/g, '');
  if (!trimmed) {
    return { cleanPath: '', encodedPath: '' };
  }
  const segments = trimmed.split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg === '.' || seg === '..') {
      throw new GitHubApiError('unknown', 'Invalid repository path segment.');
    }
  }
  return {
    cleanPath: segments.join('/'),
    encodedPath: segments.map((s) => encodeURIComponent(s)).join('/'),
  };
}

function decodeTextBuffer(buf: Buffer): string | null {
  if (buf.byteLength > MAX_TEXT_FILE_BYTES) {
    return null;
  }
  // NUL bytes indicate binary payloads
  if (buf.includes(0)) {
    return null;
  }
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    return decoder.decode(buf);
  } catch {
    return null;
  }
}

export async function getRepoContents(
  token: string,
  fullName: string,
  rawPath = '',
  ref?: string
): Promise<RepoContentsResult> {
  if (!isValidRepoFullName(fullName)) {
    throw new GitHubApiError('unknown', 'Invalid repository name.');
  }

  const [owner, repo] = fullName.split('/');
  const { cleanPath, encodedPath } = encodeRepoPath(rawPath);

  const baseEndpoint = encodedPath
    ? `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`
    : `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents`;

  const query =
    ref && ref.trim() ? `?ref=${encodeURIComponent(ref.trim())}` : '';

  let response: Response;
  try {
    response = await ghFetch(token, `${baseEndpoint}${query}`, {
      method: 'GET',
    });
  } catch (err) {
    if (
      err instanceof GitHubApiError &&
      err.httpStatus === 403 &&
      /too_large|too large|exceeds/i.test(err.message)
    ) {
      const name = cleanPath.split('/').pop() || fullName;
      return {
        kind: 'binary_or_too_large',
        name,
        path: cleanPath,
        size: MAX_TEXT_FILE_BYTES + 1,
        message: 'File is binary or too large (over 200 KB) to preview.',
      };
    }
    throw err;
  }

  const data = (await response.json()) as unknown;

  if (Array.isArray(data)) {
    const entries: GitHubContentEntry[] = [];
    for (const item of data) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const type =
        rec.type === 'dir' ||
        rec.type === 'file' ||
        rec.type === 'symlink' ||
        rec.type === 'submodule'
          ? rec.type
          : 'file';

      entries.push({
        name: typeof rec.name === 'string' ? rec.name : '',
        path: typeof rec.path === 'string' ? rec.path : '',
        type,
        size: typeof rec.size === 'number' ? rec.size : 0,
      });
    }

    entries.sort((a, b) => {
      if (a.type === 'dir' && b.type !== 'dir') return -1;
      if (a.type !== 'dir' && b.type === 'dir') return 1;
      return a.name.localeCompare(b.name);
    });

    return {
      kind: 'dir',
      path: cleanPath,
      entries,
    };
  }

  if (data && typeof data === 'object') {
    const rec = data as Record<string, unknown>;
    const name =
      typeof rec.name === 'string'
        ? rec.name
        : cleanPath.split('/').pop() || 'file';
    const itemPath =
      typeof rec.path === 'string' ? rec.path : cleanPath;
    const size = typeof rec.size === 'number' ? rec.size : 0;

    if (rec.type !== 'file') {
      return {
        kind: 'binary_or_too_large',
        name,
        path: itemPath,
        size,
        message: 'This entry is binary or too large (not a previewable text file).',
      };
    }

    if (size > MAX_TEXT_FILE_BYTES) {
      return {
        kind: 'binary_or_too_large',
        name,
        path: itemPath,
        size,
        message: 'File is binary or too large (over 200 KB) to preview.',
      };
    }

    if (rec.encoding === 'base64' && typeof rec.content === 'string') {
      const buf = Buffer.from(rec.content.replace(/\s+/g, ''), 'base64');
      const decoded = decodeTextBuffer(buf);
      if (decoded === null) {
        return {
          kind: 'binary_or_too_large',
          name,
          path: itemPath,
          size: Math.max(size, buf.byteLength),
          message: 'File appears to be binary or too large (over 200 KB) to preview.',
        };
      }

      return {
        kind: 'file',
        name,
        path: itemPath,
        size,
        content: decoded,
      };
    }

    if (size === 0 && !rec.content) {
      return {
        kind: 'file',
        name,
        path: itemPath,
        size: 0,
        content: '',
      };
    }

    return {
      kind: 'binary_or_too_large',
      name,
      path: itemPath,
      size,
      message: 'File is binary or too large to preview.',
    };
  }

  throw new GitHubApiError('unknown', 'Unexpected GitHub contents response.');
}

const MAX_TREE_PATHS = 1500;

export async function getRepoTree(
  token: string,
  fullName: string,
  ref: string
): Promise<string[]> {
  if (!isValidRepoFullName(fullName)) {
    throw new GitHubApiError('unknown', 'Invalid repository name.');
  }
  const cleanRef = ref.trim();
  if (!cleanRef) {
    throw new GitHubApiError('unknown', 'Branch or ref is required.');
  }

  const [owner, repo] = fullName.split('/');
  const endpoint = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(cleanRef)}?recursive=1`;

  let response: Response;
  try {
    response = await ghFetch(token, endpoint, { method: 'GET' });
  } catch (err) {
    if (
      err instanceof GitHubApiError &&
      (err.httpStatus === 404 || err.httpStatus === 409)
    ) {
      // Handle empty repository or missing branch gracefully if empty
      if (err.httpStatus === 409) {
        return [];
      }
    }
    throw err;
  }

  const data = (await response.json()) as {
    tree?: Array<{ path?: unknown; type?: unknown }>;
  };

  if (!Array.isArray(data.tree)) {
    return [];
  }

  const paths: string[] = [];
  for (const entry of data.tree) {
    if (!entry || typeof entry !== 'object') continue;
    if (entry.type !== 'blob') continue;
    if (typeof entry.path !== 'string' || !entry.path) continue;
    paths.push(entry.path);
    if (paths.length >= MAX_TREE_PATHS) break;
  }

  return paths;
}

export interface RepoFileContentResult {
  text: string;
  sha: string;
  size: number;
}

export async function getFileContent(
  token: string,
  fullName: string,
  rawPath: string,
  ref: string
): Promise<RepoFileContentResult> {
  if (!isValidRepoFullName(fullName)) {
    throw new GitHubApiError('unknown', 'Invalid repository name.');
  }

  const { cleanPath, encodedPath } = encodeRepoPath(rawPath);
  if (!cleanPath || cleanPath === '.git' || cleanPath.startsWith('.git/')) {
    throw new GitHubApiError('unknown', 'Invalid repository file path.');
  }

  const [owner, repo] = fullName.split('/');
  const query =
    ref && ref.trim() ? `?ref=${encodeURIComponent(ref.trim())}` : '';
  const endpoint = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}${query}`;

  const response = await ghFetch(token, endpoint, { method: 'GET' });
  const data = (await response.json()) as unknown;

  if (Array.isArray(data)) {
    throw new GitHubApiError(
      'unknown',
      `Path "${cleanPath}" is a directory, not a file.`
    );
  }

  if (!data || typeof data !== 'object') {
    throw new GitHubApiError('unknown', 'Unexpected GitHub file response.');
  }

  const rec = data as Record<string, unknown>;
  if (rec.type !== 'file') {
    throw new GitHubApiError(
      'unknown',
      `Path "${cleanPath}" is not a regular file.`
    );
  }

  const size = typeof rec.size === 'number' ? rec.size : 0;
  const sha = typeof rec.sha === 'string' ? rec.sha : '';

  if (size > MAX_TEXT_FILE_BYTES) {
    throw new GitHubApiError(
      'unknown',
      `File "${cleanPath}" is over 200 KB and cannot be read.`
    );
  }

  if (rec.encoding === 'base64' && typeof rec.content === 'string') {
    const buf = Buffer.from(rec.content.replace(/\s+/g, ''), 'base64');
    const decoded = decodeTextBuffer(buf);
    if (decoded === null) {
      throw new GitHubApiError(
        'unknown',
        `File "${cleanPath}" is binary or over 200 KB.`
      );
    }
    return { text: decoded, sha, size };
  }

  if (size === 0 && !rec.content) {
    return { text: '', sha, size: 0 };
  }

  throw new GitHubApiError(
    'unknown',
    `File "${cleanPath}" is binary or too large to read.`
  );
}

