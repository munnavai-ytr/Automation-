import type { ChatMessage } from '@/lib/server/providers';
import type {
  RecentFileRead,
  RunActionName,
  RunHistoryEntry,
  RunState,
} from '@/lib/types/database';

export const MAX_RUN_STEPS = 30;
export const MAX_STAGED_FILES = 30;
export const MAX_STAGED_FILE_BYTES = 200 * 1024; // 200 KB
export const MAX_STATE_BYTES = 400 * 1024; // 400 KB
export const MAX_RECENT_READ_FILE_BYTES = 12 * 1024; // 12 KB
export const MAX_RECENT_READS_TOTAL_BYTES = 40 * 1024; // 40 KB
export const MAX_TREE_PATHS = 1500;

const VALID_ACTIONS: readonly RunActionName[] = [
  'plan',
  'list_files',
  'read_file',
  'write_file',
  'delete_file',
  'finish',
];

export type ParsedAgentAction =
  | {
      thought: string;
      action: 'plan';
      args: { steps: string[] };
    }
  | {
      thought: string;
      action: 'list_files';
      args: { prefix: string };
    }
  | {
      thought: string;
      action: 'read_file';
      args: { path: string };
    }
  | {
      thought: string;
      action: 'write_file';
      args: { path: string; content: string };
    }
  | {
      thought: string;
      action: 'delete_file';
      args: { path: string };
    }
  | {
      thought: string;
      action: 'finish';
      args: { summary: string };
    };

export class AgentPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AgentPathError';
  }
}

export class AgentParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AgentParseError';
  }
}

export function validateAgentRepoPath(rawPath: unknown): string {
  if (typeof rawPath !== 'string') {
    throw new AgentPathError('File path must be a string.');
  }

  const trimmed = rawPath.trim();
  if (!trimmed) {
    throw new AgentPathError('File path cannot be empty.');
  }

  if (trimmed.includes('\0')) {
    throw new AgentPathError('File path contains invalid null characters.');
  }

  if (trimmed.includes('\\')) {
    throw new AgentPathError('File path must use forward slashes (/), not backslashes.');
  }

  if (trimmed.startsWith('/')) {
    throw new AgentPathError('File path must be repository-relative (no leading slash).');
  }

  if (/^[a-zA-Z]:/.test(trimmed)) {
    throw new AgentPathError('Windows drive paths are not allowed.');
  }

  if (trimmed.endsWith('/')) {
    throw new AgentPathError('File path must point to a file, not end with "/".');
  }

  const segments = trimmed.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') {
      throw new AgentPathError(
        `Invalid path segment "${segment || '(empty)'}" in "${trimmed}".`
      );
    }
    if (segment.toLowerCase() === '.git') {
      throw new AgentPathError('Access to .git metadata is not allowed.');
    }
  }

  return segments.join('/');
}

export function validateAgentPrefix(rawPrefix: unknown): string {
  if (rawPrefix === undefined || rawPrefix === null) {
    return '';
  }
  if (typeof rawPrefix !== 'string') {
    throw new AgentParseError('list_files prefix must be a string.');
  }
  const trimmed = rawPrefix.trim();
  if (!trimmed || trimmed === '.' || trimmed === './') {
    return '';
  }
  if (trimmed.includes('\0') || trimmed.includes('\\')) {
    throw new AgentPathError('Prefix contains invalid characters.');
  }
  if (trimmed.startsWith('/')) {
    throw new AgentPathError('Prefix must be relative (no leading slash).');
  }
  const clean = trimmed.replace(/\/+$/, '');
  const segments = clean.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..' || segment.toLowerCase() === '.git') {
      throw new AgentPathError(`Invalid prefix segment "${segment}" in "${trimmed}".`);
    }
  }
  return segments.join('/');
}

export function measureStateBytes(state: RunState): number {
  return Buffer.byteLength(JSON.stringify(state), 'utf8');
}

function truncateUtf8(text: string, maxBytes: number): { text: string; truncated: boolean } {
  const buf = Buffer.from(text, 'utf8');
  if (buf.byteLength <= maxBytes) {
    return { text, truncated: false };
  }
  // Slice safely and decode without broken trailing replacement
  let end = maxBytes;
  while (end > 0 && (buf[end] & 0xc0) === 0x80) {
    end -= 1;
  }
  const sliced = buf.subarray(0, end).toString('utf8');
  return {
    text: `${sliced}\n... [truncated to ${Math.round(maxBytes / 1024)} KB]`,
    truncated: true,
  };
}

export function pruneRecentReads(
  reads: RecentFileRead[] | undefined,
  currentStep: number
): RecentFileRead[] {
  if (!Array.isArray(reads) || reads.length === 0) {
    return [];
  }

  // Keep reads within the last 3 completed steps
  const sorted = [...reads]
    .filter(
      (item) =>
        item &&
        typeof item.path === 'string' &&
        typeof item.content === 'string' &&
        typeof item.step === 'number' &&
        currentStep - item.step <= 3
    )
    .sort((a, b) => b.step - a.step);

  const deduped: RecentFileRead[] = [];
  const seenPaths = new Set<string>();
  let totalBytes = 0;

  for (const item of sorted) {
    if (seenPaths.has(item.path)) continue;
    seenPaths.add(item.path);

    const { text } = truncateUtf8(item.content, MAX_RECENT_READ_FILE_BYTES);
    const itemBytes = Buffer.byteLength(text, 'utf8');
    if (totalBytes + itemBytes > MAX_RECENT_READS_TOTAL_BYTES) {
      if (deduped.length === 0) {
        const fitted = truncateUtf8(text, MAX_RECENT_READS_TOTAL_BYTES);
        deduped.push({
          step: item.step,
          path: item.path,
          sha: item.sha,
          content: fitted.text,
        });
      }
      break;
    }

    deduped.push({
      step: item.step,
      path: item.path,
      sha: item.sha,
      content: text,
    });
    totalBytes += itemBytes;

    if (deduped.length >= 5) break;
  }

  return deduped.reverse();
}

function stableCanonicalArgs(
  action: RunActionName,
  args: Record<string, unknown>
): string {
  switch (action) {
    case 'plan':
      return JSON.stringify({
        steps: Array.isArray(args.steps) ? args.steps.map(String) : [],
      });
    case 'list_files':
      return JSON.stringify({
        prefix: typeof args.prefix === 'string' ? args.prefix : '',
      });
    case 'read_file':
      return JSON.stringify({
        path: typeof args.path === 'string' ? args.path : '',
      });
    case 'write_file':
      return JSON.stringify({
        path: typeof args.path === 'string' ? args.path : '',
        content: typeof args.content === 'string' ? args.content : '',
      });
    case 'delete_file':
      return JSON.stringify({
        path: typeof args.path === 'string' ? args.path : '',
      });
    case 'finish':
      return JSON.stringify({
        summary: typeof args.summary === 'string' ? args.summary : '',
      });
  }
}

export function isActionRepeatedThreeTimes(
  history: RunHistoryEntry[],
  action: RunActionName,
  args: Record<string, unknown>
): boolean {
  if (history.length < 2) {
    return false;
  }
  const prev1 = history[history.length - 1];
  const prev2 = history[history.length - 2];
  if (prev1.action !== action || prev2.action !== action) {
    return false;
  }
  const currentKey = stableCanonicalArgs(action, args);
  return (
    stableCanonicalArgs(prev1.action, prev1.args) === currentKey &&
    stableCanonicalArgs(prev2.action, prev2.args) === currentKey
  );
}

function formatCompactArgs(args: Record<string, unknown>): string {
  const clone: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    if (k === 'content' && typeof v === 'string') {
      clone[k] = `<${Buffer.byteLength(v, 'utf8')} bytes>`;
    } else if (Array.isArray(v)) {
      clone[k] = v.slice(0, 8);
    } else if (typeof v === 'string' && v.length > 140) {
      clone[k] = `${v.slice(0, 137)}...`;
    } else {
      clone[k] = v;
    }
  }
  return JSON.stringify(clone);
}

function summarizeTree(tree: string[]): string {
  if (tree.length === 0) {
    return 'Repository tree is empty (0 files).';
  }

  const topDirs = new Set<string>();
  for (const p of tree) {
    const slash = p.indexOf('/');
    if (slash > 0) {
      topDirs.add(p.slice(0, slash) + '/');
    } else {
      topDirs.add('(root files)');
    }
  }

  const lines: string[] = [
    `Total indexed files: ${tree.length}${tree.length >= MAX_TREE_PATHS ? ` (capped at ${MAX_TREE_PATHS})` : ''}`,
    `Top-level entries: ${Array.from(topDirs).slice(0, 25).join(', ')}`,
  ];

  const previewLimit = 100;
  const shown = tree.slice(0, previewLimit);
  lines.push(
    tree.length <= previewLimit
      ? `All files:\n${shown.join('\n')}`
      : `First ${previewLimit} files (use list_files with a prefix to inspect more):\n${shown.join('\n')}`
  );

  return lines.join('\n');
}

export function buildStepPrompt(params: {
  repo: string;
  goal: string;
  state: RunState;
  stepNumber: number;
}): { systemPrompt: string; messages: ChatMessage[] } {
  const { repo, goal, state, stepNumber } = params;

  const systemPrompt = [
    'You are AgentForge, an autonomous senior software engineer working on a GitHub repository in STAGING MODE.',
    'All file writes and deletions are staged safely in the run workspace — nothing is pushed to GitHub directly.',
    '',
    'On every turn, respond with ONLY ONE valid JSON object (no markdown fences, no commentary outside JSON):',
    '{',
    '  "thought": "brief reasoning for this step",',
    '  "action": "plan" | "list_files" | "read_file" | "write_file" | "delete_file" | "finish",',
    '  "args": { ... }',
    '}',
    '',
    'Action schemas:',
    '1. "plan": { "steps": ["step 1", "step 2", ...] } — Set or update a concise step-by-step plan (1 to 10 steps).',
    '2. "list_files": { "prefix": "src/components" } — List repository paths starting with prefix (use "" for root).',
    '3. "read_file": { "path": "package.json" } — Read a text file (< 200 KB) from the repository (or its staged version).',
    '4. "write_file": { "path": "src/foo.ts", "content": "full file content" } — Stage creating or replacing a file (< 200 KB). Always provide complete file contents, never diffs or placeholders.',
    '5. "delete_file": { "path": "src/old.ts" } — Stage deleting a file.',
    '6. "finish": { "summary": "concise summary of changes staged and verification notes" } — End the run when the goal is complete or cannot proceed.',
    '',
    'Strict Rules:',
    '- Paths MUST be repository-relative (no leading "/", no "..", no backslashes, no ".git").',
    '- Read relevant existing files before editing them so your changes match imports, types, and conventions.',
    '- Never repeat the exact same action and arguments multiple times.',
    `- Budget: step ${stepNumber} of ${MAX_RUN_STEPS}. Max staged files: ${MAX_STAGED_FILES}.`,
    '- Return valid JSON only.',
  ].join('\n');

  const sections: string[] = [];

  sections.push(`## Repository & Goal\nRepo: ${repo}\nBase branch: ${state.baseBranch}\nStep: ${stepNumber} / ${MAX_RUN_STEPS}\nGoal: ${goal}`);

  if (state.plan.length > 0) {
    sections.push(
      `## Current Plan\n${state.plan.map((s, idx) => `${idx + 1}. ${s}`).join('\n')}`
    );
  } else {
    sections.push('## Current Plan\n(No plan yet. Consider creating a concise plan or inspecting key files first.)');
  }

  sections.push(`## Repository Tree\n${summarizeTree(state.tree)}`);

  if (state.history.length > 0) {
    const recentCutoff = Math.max(0, state.history.length - 8);
    const older = state.history.slice(0, recentCutoff);
    const recent = state.history.slice(recentCutoff);

    const historyLines: string[] = [];
    if (older.length > 0) {
      historyLines.push('Earlier steps (collapsed):');
      for (const h of older) {
        historyLines.push(`- #${h.n} [${h.action}] ${h.resultSummary}`);
      }
    }
    if (recent.length > 0) {
      historyLines.push('Recent steps:');
      for (const h of recent) {
        historyLines.push(
          `- #${h.n} [${h.action}] args=${formatCompactArgs(h.args)} => ${h.resultSummary} (by ${h.model})`
        );
      }
    }
    sections.push(`## Action History\n${historyLines.join('\n')}`);
  } else {
    sections.push('## Action History\n(None yet — this is step 1.)');
  }

  const stagedEntries = Object.entries(state.staged);
  if (stagedEntries.length > 0) {
    const stagedLines = stagedEntries.map(([path, change]) => {
      if (change.op === 'delete') {
        return `- DELETE ${path}`;
      }
      const bytes = Buffer.byteLength(change.content ?? '', 'utf8');
      return `- WRITE ${path} (${bytes} bytes${change.originalSha ? ', updated' : ', new file'})`;
    });
    sections.push(`## Currently Staged Changes (${stagedEntries.length}/${MAX_STAGED_FILES})\n${stagedLines.join('\n')}`);
  } else {
    sections.push('## Currently Staged Changes\n(None yet.)');
  }

  const recentReads = pruneRecentReads(state.recentReads, stepNumber);
  if (recentReads.length > 0) {
    const readBlocks = recentReads.map(
      (r) =>
        `### ${r.path} (read at step ${r.step}, sha ${r.sha.slice(0, 7) || 'staged'})\n\`\`\`\n${r.content}\n\`\`\``
    );
    sections.push(`## Recently Read Files (last 3 steps)\n${readBlocks.join('\n\n')}`);
  }

  const previouslyReadPaths = Object.keys(state.filesRead);
  if (previouslyReadPaths.length > 0) {
    sections.push(
      `## All Files Read So Far (${previouslyReadPaths.length})\n${previouslyReadPaths.slice(-40).join(', ')}`
    );
  }

  sections.push('Decide the single best next action and respond with one valid JSON object only.');

  return {
    systemPrompt,
    messages: [{ role: 'user', content: sections.join('\n\n') }],
  };
}

function extractBalancedJsonObjects(raw: string): string[] {
  const candidates: string[] = [];
  let inString = false;
  let escaped = false;
  let depth = 0;
  let startIndex = -1;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '{') {
      if (depth === 0) {
        startIndex = i;
      }
      depth += 1;
    } else if (ch === '}') {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && startIndex !== -1) {
          candidates.push(raw.slice(startIndex, i + 1));
          startIndex = -1;
        }
      }
    }
  }

  return candidates;
}

function tryParseRawJsonObject(rawText: string): Record<string, unknown> {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    throw new AgentParseError('Model returned an empty response.');
  }

  const attempts: string[] = [cleaned];

  // Strip ```json ... ``` or ``` ... ``` fences if present
  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(cleaned)) !== null) {
    if (match[1]?.trim()) {
      attempts.push(match[1].trim());
    }
  }

  for (const snippet of [...attempts]) {
    for (const objStr of extractBalancedJsonObjects(snippet)) {
      attempts.push(objStr);
    }
  }

  for (const candidate of attempts) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try next extracted JSON candidate
    }
  }

  throw new AgentParseError('Response did not contain a valid JSON object.');
}

export function parseAgentReply(rawText: string): ParsedAgentAction {
  const parsed = tryParseRawJsonObject(rawText);

  const actionRaw = parsed.action;
  if (
    typeof actionRaw !== 'string' ||
    !(VALID_ACTIONS as readonly string[]).includes(actionRaw)
  ) {
    throw new AgentParseError(
      `Invalid or missing "action": expected one of ${VALID_ACTIONS.join(', ')}.`
    );
  }
  const action = actionRaw as RunActionName;

  const thought =
    typeof parsed.thought === 'string' && parsed.thought.trim()
      ? parsed.thought.trim().slice(0, 600)
      : 'Executing next step.';

  const argsRaw =
    parsed.args && typeof parsed.args === 'object' && !Array.isArray(parsed.args)
      ? (parsed.args as Record<string, unknown>)
      : null;

  if (!argsRaw) {
    throw new AgentParseError(`Missing "args" object for action "${action}".`);
  }

  switch (action) {
    case 'plan': {
      const rawSteps = argsRaw.steps;
      if (!Array.isArray(rawSteps) || rawSteps.length === 0) {
        throw new AgentParseError('"plan" requires a non-empty "steps" array.');
      }
      const steps = rawSteps
        .map((s) => (typeof s === 'string' ? s.trim() : ''))
        .filter((s) => s.length > 0)
        .slice(0, 12);
      if (steps.length === 0) {
        throw new AgentParseError('"plan.steps" must contain non-empty strings.');
      }
      return { thought, action: 'plan', args: { steps } };
    }

    case 'list_files': {
      const prefix = validateAgentPrefix(argsRaw.prefix);
      return { thought, action: 'list_files', args: { prefix } };
    }

    case 'read_file': {
      const path = validateAgentRepoPath(argsRaw.path);
      return { thought, action: 'read_file', args: { path } };
    }

    case 'write_file': {
      const path = validateAgentRepoPath(argsRaw.path);
      if (typeof argsRaw.content !== 'string') {
        throw new AgentParseError('"write_file" requires string "content".');
      }
      return {
        thought,
        action: 'write_file',
        args: { path, content: argsRaw.content },
      };
    }

    case 'delete_file': {
      const path = validateAgentRepoPath(argsRaw.path);
      return { thought, action: 'delete_file', args: { path } };
    }

    case 'finish': {
      const summary =
        typeof argsRaw.summary === 'string' ? argsRaw.summary.trim() : '';
      if (!summary) {
        throw new AgentParseError('"finish" requires a non-empty "summary".');
      }
      return {
        thought,
        action: 'finish',
        args: { summary: summary.slice(0, 4000) },
      };
    }
  }
}
