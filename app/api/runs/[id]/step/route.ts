import { NextRequest, NextResponse } from 'next/server';
import {
  AgentParseError,
  AgentPathError,
  buildStepPrompt,
  isActionRepeatedThreeTimes,
  MAX_RUN_STEPS,
  MAX_STAGED_FILE_BYTES,
  MAX_STAGED_FILES,
  MAX_STATE_BYTES,
  measureStateBytes,
  parseAgentReply,
  ParsedAgentAction,
  pruneRecentReads,
} from '@/lib/server/agent/protocol';
import { decryptSecret } from '@/lib/server/encryption';
import {
  getFileContent,
  getRepoTree,
  GitHubApiError,
  redactGitHubToken,
} from '@/lib/server/github';
import { assertRepoAccess, RepoAccessError } from '@/lib/server/github-access';
import {
  completeChat,
  ProviderRequestError,
  redactSecret,
} from '@/lib/server/providers';
import {
  candidates,
  decryptCandidateKey,
  getUserMaxRetries,
  recordCandidateFailure,
  recordCandidateSuccess,
  type RouterCandidate,
} from '@/lib/server/router';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import type {
  FailureCategory,
  ProviderType,
  RunActionName,
  RunHistoryEntry,
  RunState,
  StagedChange,
  TaskEventMeta,
  TaskEventType,
  TaskStatus,
} from '@/lib/types/database';

export const runtime = 'nodejs';
export const maxDuration = 60;

interface PendingEvent {
  type: TaskEventType;
  message: string;
  meta: TaskEventMeta;
}

interface FailoverSummary {
  fromLabel: string;
  fromModel: string;
  toLabel: string;
  toModel: string;
  reason: string;
  category: FailureCategory;
}

function normalizeRunState(
  rawState: unknown,
  fallbackBranch?: string | null
): RunState {
  const obj =
    rawState && typeof rawState === 'object' && !Array.isArray(rawState)
      ? (rawState as Record<string, unknown>)
      : {};

  const baseBranch =
    typeof obj.baseBranch === 'string' && obj.baseBranch.trim()
      ? obj.baseBranch.trim()
      : fallbackBranch?.trim() || 'main';

  const plan = Array.isArray(obj.plan)
    ? obj.plan.filter((item): item is string => typeof item === 'string')
    : [];

  const history = Array.isArray(obj.history)
    ? (obj.history as RunHistoryEntry[])
    : [];

  const filesRead =
    obj.filesRead && typeof obj.filesRead === 'object' && !Array.isArray(obj.filesRead)
      ? (obj.filesRead as Record<string, string>)
      : {};

  const staged =
    obj.staged && typeof obj.staged === 'object' && !Array.isArray(obj.staged)
      ? (obj.staged as Record<string, StagedChange>)
      : {};

  const tree = Array.isArray(obj.tree)
    ? obj.tree.filter((item): item is string => typeof item === 'string')
    : [];

  const recentReads = Array.isArray(obj.recentReads)
    ? (obj.recentReads as RunState['recentReads'])
    : [];

  const skippedModels = Array.isArray(obj.skippedModels)
    ? obj.skippedModels.filter((item): item is string => typeof item === 'string')
    : [];

  const summary = typeof obj.summary === 'string' ? obj.summary : undefined;

  return {
    baseBranch,
    plan,
    history,
    filesRead,
    staged,
    tree,
    recentReads,
    skippedModels,
    ...(summary ? { summary } : {}),
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function compactArgsForHistory(parsed: ParsedAgentAction): Record<string, unknown> {
  switch (parsed.action) {
    case 'plan':
      return { steps: parsed.args.steps };
    case 'list_files':
      return { prefix: parsed.args.prefix };
    case 'read_file':
      return { path: parsed.args.path };
    case 'write_file':
      return {
        path: parsed.args.path,
        bytes: Buffer.byteLength(parsed.args.content, 'utf8'),
      };
    case 'delete_file':
      return { path: parsed.args.path };
    case 'finish':
      return { summary: parsed.args.summary.slice(0, 300) };
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { isConfigured } = getSupabasePublicConfig();
  if (!isConfigured) {
    return NextResponse.json(
      { error: 'Supabase is not configured.' },
      { status: 503 }
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const userId = user.id;

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json({ error: 'Run ID is required.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  if (
    !body ||
    typeof body !== 'object' ||
    typeof (body as Record<string, unknown>).expectedStep !== 'number' ||
    !Number.isInteger((body as Record<string, unknown>).expectedStep) ||
    (body as Record<string, unknown>).expectedStep as number < 0
  ) {
    return NextResponse.json(
      { error: 'expectedStep must be a non-negative integer.' },
      { status: 400 }
    );
  }

  const expectedStep = (body as { expectedStep: number }).expectedStep;

  const { data: run, error: runError } = await supabase
    .from('tasks')
    .select('id, user_id, kind, title, goal, repo, branch, step_count, status, state')
    .eq('id', id)
    .eq('user_id', user.id)
    .eq('kind', 'run')
    .maybeSingle();

  if (runError) {
    console.error('POST /api/runs/[id]/step (select tasks):', {
      message: runError.message,
      code: runError.code ?? null,
      details: runError.details ?? null,
      hint: runError.hint ?? null,
    });
    return NextResponse.json(
      {
        error: 'Failed to load run.',
        detail: runError.message,
        code: runError.code ?? null,
      },
      { status: 500 }
    );
  }

  if (!run) {
    return NextResponse.json({ error: 'Run not found.' }, { status: 404 });
  }

  const currentStep = typeof run.step_count === 'number' ? run.step_count : 0;
  const currentStatus = run.status as TaskStatus;

  if (
    currentStatus === 'done' ||
    currentStatus === 'failed' ||
    currentStatus === 'stopped'
  ) {
    return NextResponse.json({
      status: currentStatus,
      step: currentStep,
      action: null,
      resultSummary: `Run is already ${currentStatus}.`,
      model: null,
      failovers: [],
      done: true,
    });
  }

  if (currentStep !== expectedStep) {
    return NextResponse.json(
      {
        error: `Step mismatch: expected ${expectedStep}, current step is ${currentStep}.`,
        expectedStep,
        currentStep,
      },
      { status: 409 }
    );
  }

  if (currentStatus === 'paused') {
    return NextResponse.json(
      { error: 'Run is paused. Resume the run before stepping.' },
      { status: 409 }
    );
  }

  const state = normalizeRunState(run.state);

  if (currentStep >= MAX_RUN_STEPS) {
    const nowIso = new Date().toISOString();
    await supabase
      .from('tasks')
      .update({ status: 'paused', updated_at: nowIso })
      .eq('id', id)
      .eq('user_id', user.id)
      .eq('step_count', expectedStep);

    await supabase.from('task_events').insert({
      task_id: id,
      user_id: user.id,
      type: 'status',
      message: `Run paused after reaching the ${MAX_RUN_STEPS}-step limit.`,
      meta: { status: 'paused', step: currentStep },
    });

    return NextResponse.json({
      status: 'paused',
      step: currentStep,
      action: null,
      resultSummary: `Reached ${MAX_RUN_STEPS}-step safety limit; run paused.`,
      model: null,
      failovers: [],
      done: false,
    });
  }

  const repoName = typeof run.repo === 'string' ? run.repo.trim() : '';
  if (!repoName) {
    return NextResponse.json(
      { error: 'Run has no connected repository assigned.' },
      { status: 400 }
    );
  }

  // Helper to pause the run cleanly on unrecoverable step blockers (GitHub/model exhaustion/stuck)
  async function pauseRunWithEvent(
    eventType: TaskEventType,
    message: string,
    extraEvents: PendingEvent[] = [],
    meta: TaskEventMeta = {}
  ) {
    const nowIso = new Date().toISOString();
    const { data: updated } = await supabase
      .from('tasks')
      .update({
        status: 'paused',
        state,
        updated_at: nowIso,
      })
      .eq('id', id)
      .eq('user_id', userId)
      .eq('step_count', expectedStep)
      .select('id')
      .maybeSingle();

    if (!updated) {
      return NextResponse.json(
        { error: 'Concurrent modification detected while pausing run.' },
        { status: 409 }
      );
    }

    const rowsToInsert = [
      ...extraEvents.map((ev) => ({
        task_id: id,
        user_id: userId,
        type: ev.type,
        message: ev.message,
        meta: ev.meta,
      })),
      {
        task_id: id,
        user_id: userId,
        type: eventType,
        message,
        meta: { ...meta, step: currentStep, status: 'paused' as TaskStatus },
      },
    ];

    await supabase.from('task_events').insert(rowsToInsert);

    return NextResponse.json({
      status: 'paused',
      step: currentStep,
      action: null,
      resultSummary: message,
      model: null,
      failovers: [],
      done: false,
    });
  }

  // 1. Verify repository read access
  let connectedRepo;
  try {
    connectedRepo = await assertRepoAccess(user.id, repoName, 'read');
  } catch (err) {
    if (err instanceof RepoAccessError) {
      return pauseRunWithEvent('error', err.message, [], {
        resultSummary: err.detail,
      });
    }
    return pauseRunWithEvent('error', 'Failed to verify repository access.');
  }

  if (!state.baseBranch) {
    state.baseBranch = connectedRepo.default_branch || 'main';
  }

  // 2. Load and decrypt GitHub token
  const { data: conn, error: connError } = await supabase
    .from('connections')
    .select('encrypted_token')
    .eq('user_id', user.id)
    .eq('provider', 'github')
    .maybeSingle();

  if (connError) {
    console.error('POST /api/runs/[id]/step (select connections):', {
      message: redactGitHubToken(connError.message ?? ''),
      code: connError.code ?? null,
      details: connError.details ?? null,
      hint: connError.hint ?? null,
    });
    return NextResponse.json(
      {
        error: 'Failed to load GitHub connection.',
        detail: redactGitHubToken(connError.message ?? ''),
        code: connError.code ?? null,
      },
      { status: 500 }
    );
  }

  if (!conn?.encrypted_token) {
    return pauseRunWithEvent(
      'error',
      'GitHub is not connected. Reconnect GitHub in Connect to continue.'
    );
  }

  let githubToken: string;
  try {
    githubToken = decryptSecret(conn.encrypted_token as string);
  } catch {
    return pauseRunWithEvent(
      'error',
      'Unable to decrypt stored GitHub token. Reconnect GitHub in Connect.'
    );
  }

  // 3. Load repository tree on step 0 (or if tree is empty before any history)
  if (currentStep === 0 && state.tree.length === 0) {
    try {
      state.tree = await getRepoTree(githubToken, repoName, state.baseBranch);
    } catch (err) {
      const msg =
        err instanceof GitHubApiError
          ? redactGitHubToken(err.message, githubToken)
          : 'Failed to fetch repository file tree from GitHub.';
      return pauseRunWithEvent('error', msg);
    }
  }

  // 4. Transition idle -> running if needed
  const pendingEvents: PendingEvent[] = [];
  if (currentStatus === 'idle') {
    pendingEvents.push({
      type: 'status',
      message: 'Agent run started.',
      meta: { status: 'running', step: currentStep },
    });
  }

  // 5. Select candidate models & execute single stateless step with failover
  const nextStepNumber = currentStep + 1;
  const { systemPrompt, messages } = buildStepPrompt({
    repo: repoName,
    goal: run.goal,
    state,
    stepNumber: nextStepNumber,
  });

  const [maxRetries, allCandidates] = await Promise.all([
    getUserMaxRetries(supabase, user.id),
    candidates(supabase, user.id),
  ]);

  const skippedSet = new Set(state.skippedModels ?? []);
  const eligible = allCandidates.filter((c) => !skippedSet.has(c.modelId));

  if (eligible.length === 0) {
    return pauseRunWithEvent(
      'error',
      'No enabled models are currently available (all are disabled, failed, or in cooldown).',
      pendingEvents
    );
  }

  const failovers: FailoverSummary[] = [];
  let parsedAction: ParsedAgentAction | null = null;
  let winningCandidate: RouterCandidate | null = null;

  for (let idx = 0; idx < eligible.length; idx += 1) {
    const candidate = eligible[idx];

    let apiKey: string;
    try {
      apiKey = decryptCandidateKey(candidate);
    } catch {
      await recordCandidateFailure(
        supabase,
        user.id,
        candidate,
        'invalid_key',
        'Failed to decrypt stored API key.'
      );
      const nextCand = eligible[idx + 1];
      if (nextCand) {
        const fo: FailoverSummary = {
          fromLabel: candidate.keyLabel,
          fromModel: candidate.modelName,
          toLabel: nextCand.keyLabel,
          toModel: nextCand.modelName,
          reason: 'Key decryption failed',
          category: 'invalid_key',
        };
        failovers.push(fo);
        pendingEvents.push({
          type: 'failover',
          message: `Switched to ${nextCand.modelName} (key decrypt error)`,
          meta: { ...fo, step: nextStepNumber },
        });
      }
      continue;
    }

    let rawReply: string | null = null;
    let providerErr: ProviderRequestError | null = null;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        rawReply = await completeChat(
          candidate.provider,
          apiKey,
          candidate.modelName,
          candidate.baseUrl,
          messages,
          systemPrompt
        );
        providerErr = null;
        break;
      } catch (err) {
        if (err instanceof ProviderRequestError) {
          providerErr = err;
          const retryable =
            (err.category === 'timeout' || err.category === 'network') &&
            attempt < maxRetries;
          if (retryable) {
            await sleep(Math.min(1000 * (attempt + 1), 3000));
            continue;
          }
        } else {
          providerErr = new ProviderRequestError(
            redactSecret(
              err instanceof Error ? err.message : 'Model request failed.',
              apiKey
            ),
            'unknown',
            null
          );
        }
        break;
      }
    }

    if (providerErr || rawReply === null) {
      const errCategory = providerErr?.category ?? 'unknown';
      const errMessage = redactSecret(
        providerErr?.message ?? 'Provider request failed.',
        apiKey
      );
      await recordCandidateFailure(
        supabase,
        user.id,
        candidate,
        errCategory,
        errMessage,
        providerErr?.httpStatus ?? null
      );

      const nextCand = eligible[idx + 1];
      if (nextCand) {
        const reasonText = errCategory.replace(/_/g, ' ');
        const fo: FailoverSummary = {
          fromLabel: candidate.keyLabel,
          fromModel: candidate.modelName,
          toLabel: nextCand.keyLabel,
          toModel: nextCand.modelName,
          reason: reasonText,
          category: errCategory,
        };
        failovers.push(fo);
        pendingEvents.push({
          type: 'failover',
          message: `Switched to ${nextCand.modelName} (${reasonText})`,
          meta: { ...fo, category: errCategory, step: nextStepNumber },
        });
      }
      continue;
    }

    // Parse model reply — retry ONCE on the same model if invalid JSON/schema, WITHOUT setting cooldown
    try {
      parsedAction = parseAgentReplySafe(rawReply);
      winningCandidate = candidate;
      await recordCandidateSuccess(supabase, user.id, candidate);
      break;
    } catch (firstParseErr) {
      const correctionReason =
        firstParseErr instanceof Error
          ? firstParseErr.message
          : 'Invalid JSON structure.';

      try {
        const retryMessages = [
          ...messages,
          { role: 'assistant' as const, content: rawReply.slice(0, 4000) },
          {
            role: 'user' as const,
            content: `Return valid JSON only. Your previous reply failed validation (${correctionReason}). Output strictly one JSON object matching { "thought", "action", "args" } with valid repository-relative paths.`,
          },
        ];
        const secondReply = await completeChat(
          candidate.provider,
          apiKey,
          candidate.modelName,
          candidate.baseUrl,
          retryMessages,
          systemPrompt
        );
        parsedAction = parseAgentReplySafe(secondReply);
        winningCandidate = candidate;
        await recordCandidateSuccess(supabase, user.id, candidate);
        break;
      } catch (secondErr) {
        // If retry itself threw a provider error, record failure normally; if still bad JSON, skip model for this run WITHOUT cooldown
        if (secondErr instanceof ProviderRequestError) {
          await recordCandidateFailure(
            supabase,
            user.id,
            candidate,
            secondErr.category,
            secondErr.message,
            secondErr.httpStatus
          );
          const nextCand = eligible[idx + 1];
          if (nextCand) {
            const reasonText = secondErr.category.replace(/_/g, ' ');
            const fo: FailoverSummary = {
              fromLabel: candidate.keyLabel,
              fromModel: candidate.modelName,
              toLabel: nextCand.keyLabel,
              toModel: nextCand.modelName,
              reason: reasonText,
              category: secondErr.category,
            };
            failovers.push(fo);
            pendingEvents.push({
              type: 'failover',
              message: `Switched to ${nextCand.modelName} (${reasonText})`,
              meta: { ...fo, category: secondErr.category, step: nextStepNumber },
            });
          }
        } else {
          // Bad JSON twice -> do NOT write cooldown, skip this model for this run
          skippedSet.add(candidate.modelId);
          state.skippedModels = Array.from(skippedSet);

          const nextCand = eligible[idx + 1];
          if (nextCand) {
            const fo: FailoverSummary = {
              fromLabel: candidate.keyLabel,
              fromModel: candidate.modelName,
              toLabel: nextCand.keyLabel,
              toModel: nextCand.modelName,
              reason: 'invalid JSON response',
              category: 'unknown',
            };
            failovers.push(fo);
            pendingEvents.push({
              type: 'failover',
              message: `Switched to ${nextCand.modelName} (invalid JSON response)`,
              meta: { ...fo, step: nextStepNumber },
            });
          }
        }
      }
    }
  }

  if (!parsedAction || !winningCandidate) {
    return pauseRunWithEvent(
      'error',
      'No available model produced a valid action. Run paused.',
      pendingEvents
    );
  }

  // 6. Three-repeat loop guard
  if (
    isActionRepeatedThreeTimes(
      state.history,
      parsedAction.action,
      parsedAction.args as Record<string, unknown>
    )
  ) {
    return pauseRunWithEvent(
      'error',
      `Agent seems stuck: repeated "${parsedAction.action}" with identical arguments 3 times. Run paused.`,
      pendingEvents,
      {
        action: parsedAction.action,
        keyLabel: winningCandidate.keyLabel,
        provider: winningCandidate.provider,
        model: winningCandidate.modelName,
      }
    );
  }

  // 7. Execute action safely in DB staging (NO GitHub writes in Part A)
  const modelMeta = {
    keyLabel: winningCandidate.keyLabel,
    provider: winningCandidate.provider as ProviderType,
    model: winningCandidate.modelName,
  };

  let resultSummary = '';
  let nextStatus: TaskStatus = 'running';
  let done = false;

  switch (parsedAction.action) {
    case 'plan': {
      state.plan = parsedAction.args.steps;
      resultSummary = `Planned ${state.plan.length} step${state.plan.length === 1 ? '' : 's'}.`;
      pendingEvents.push({
        type: 'plan',
        message: resultSummary,
        meta: {
          ...modelMeta,
          step: nextStepNumber,
          action: 'plan',
          thought: parsedAction.thought,
          steps: state.plan,
        },
      });
      break;
    }

    case 'list_files': {
      const prefix = parsedAction.args.prefix;
      const matches = prefix
        ? state.tree.filter(
            (p) => p === prefix || p.startsWith(`${prefix}/`)
          )
        : state.tree;
      const sample = matches.slice(0, 35);
      const suffix =
        matches.length > 35 ? ` (+${matches.length - 35} more)` : '';
      resultSummary =
        matches.length === 0
          ? `No files found${prefix ? ` under "${prefix}"` : ''}.`
          : `Listed ${matches.length} file(s)${prefix ? ` under "${prefix}"` : ''}: ${sample.join(', ')}${suffix}`;

      pendingEvents.push({
        type: 'action',
        message: `List files${prefix ? ` in ${prefix}` : ' (root)'}`,
        meta: {
          ...modelMeta,
          step: nextStepNumber,
          action: 'list_files',
          prefix,
          thought: parsedAction.thought,
        },
      });
      pendingEvents.push({
        type: 'result',
        message: `Found ${matches.length} file(s)${prefix ? ` under "${prefix}"` : ''}.`,
        meta: {
          ...modelMeta,
          step: nextStepNumber,
          action: 'list_files',
          prefix,
          resultSummary,
        },
      });
      break;
    }

    case 'read_file': {
      const filePath = parsedAction.args.path;
      pendingEvents.push({
        type: 'action',
        message: `Read ${filePath}`,
        meta: {
          ...modelMeta,
          step: nextStepNumber,
          action: 'read_file',
          path: filePath,
          thought: parsedAction.thought,
        },
      });

      const stagedEntry = state.staged[filePath];
      if (stagedEntry?.op === 'write' && typeof stagedEntry.content === 'string') {
        const bytes = Buffer.byteLength(stagedEntry.content, 'utf8');
        const sha = stagedEntry.originalSha ?? 'staged';
        state.recentReads = pruneRecentReads(
          [
            ...(state.recentReads ?? []),
            {
              step: nextStepNumber,
              path: filePath,
              sha,
              content: stagedEntry.content,
            },
          ],
          nextStepNumber
        );
        resultSummary = `Read staged file ${filePath} (${bytes} bytes).`;
        pendingEvents.push({
          type: 'result',
          message: resultSummary,
          meta: {
            ...modelMeta,
            step: nextStepNumber,
            action: 'read_file',
            path: filePath,
          },
        });
      } else if (stagedEntry?.op === 'delete') {
        resultSummary = `File ${filePath} is currently staged for deletion.`;
        pendingEvents.push({
          type: 'result',
          message: resultSummary,
          meta: {
            ...modelMeta,
            step: nextStepNumber,
            action: 'read_file',
            path: filePath,
          },
        });
      } else {
        try {
          const fileData = await getFileContent(
            githubToken,
            repoName,
            filePath,
            state.baseBranch
          );
          state.filesRead[filePath] = fileData.sha || 'read';
          state.recentReads = pruneRecentReads(
            [
              ...(state.recentReads ?? []),
              {
                step: nextStepNumber,
                path: filePath,
                sha: fileData.sha,
                content: fileData.text,
              },
            ],
            nextStepNumber
          );
          resultSummary = `Read ${filePath} (${fileData.size} bytes).`;
          pendingEvents.push({
            type: 'result',
            message: resultSummary,
            meta: {
              ...modelMeta,
              step: nextStepNumber,
              action: 'read_file',
              path: filePath,
            },
          });
        } catch (err) {
          const errMsg =
            err instanceof GitHubApiError
              ? redactGitHubToken(err.message, githubToken)
              : `Unable to read ${filePath}.`;
          resultSummary = `Failed to read ${filePath}: ${errMsg}`;
          pendingEvents.push({
            type: 'result',
            message: resultSummary,
            meta: {
              ...modelMeta,
              step: nextStepNumber,
              action: 'read_file',
              path: filePath,
            },
          });
        }
      }
      break;
    }

    case 'write_file': {
      const { path: filePath, content } = parsedAction.args;
      const bytes = Buffer.byteLength(content, 'utf8');

      pendingEvents.push({
        type: 'action',
        message: `Stage write to ${filePath} (${bytes} bytes)`,
        meta: {
          ...modelMeta,
          step: nextStepNumber,
          action: 'write_file',
          path: filePath,
          thought: parsedAction.thought,
        },
      });

      const isExistingStaged = Object.prototype.hasOwnProperty.call(
        state.staged,
        filePath
      );

      if (bytes > MAX_STAGED_FILE_BYTES) {
        resultSummary = `Rejected write to ${filePath}: content (${bytes} bytes) exceeds 200 KB limit.`;
      } else if (
        !isExistingStaged &&
        Object.keys(state.staged).length >= MAX_STAGED_FILES
      ) {
        resultSummary = `Rejected write to ${filePath}: staged file limit (${MAX_STAGED_FILES}) reached.`;
      } else {
        const prevStaged = state.staged[filePath];
        const originalSha =
          prevStaged?.originalSha ?? state.filesRead[filePath];

        state.staged[filePath] = {
          op: 'write',
          content,
          ...(originalSha ? { originalSha } : {}),
        };

        // Ensure total state stays under 400 KB; trim recentReads if needed first
        if (measureStateBytes(state) > MAX_STATE_BYTES) {
          state.recentReads = [];
        }

        if (measureStateBytes(state) > MAX_STATE_BYTES) {
          if (prevStaged) {
            state.staged[filePath] = prevStaged;
          } else {
            delete state.staged[filePath];
          }
          resultSummary = `Rejected write to ${filePath}: total staged run state would exceed 400 KB limit.`;
        } else {
          resultSummary = `Staged ${originalSha ? 'update to' : 'new file'} ${filePath} (${bytes} bytes).`;
        }
      }

      pendingEvents.push({
        type: 'result',
        message: resultSummary,
        meta: {
          ...modelMeta,
          step: nextStepNumber,
          action: 'write_file',
          path: filePath,
        },
      });
      break;
    }

    case 'delete_file': {
      const filePath = parsedAction.args.path;

      pendingEvents.push({
        type: 'action',
        message: `Stage deletion of ${filePath}`,
        meta: {
          ...modelMeta,
          step: nextStepNumber,
          action: 'delete_file',
          path: filePath,
          thought: parsedAction.thought,
        },
      });

      const isExistingStaged = Object.prototype.hasOwnProperty.call(
        state.staged,
        filePath
      );

      if (
        !isExistingStaged &&
        Object.keys(state.staged).length >= MAX_STAGED_FILES
      ) {
        resultSummary = `Rejected deletion of ${filePath}: staged file limit (${MAX_STAGED_FILES}) reached.`;
      } else if (!state.tree.includes(filePath) && !isExistingStaged) {
        resultSummary = `Cannot delete ${filePath}: path does not exist in repository tree.`;
      } else {
        const prevStaged = state.staged[filePath];
        const originalSha =
          prevStaged?.originalSha ?? state.filesRead[filePath];
        state.staged[filePath] = {
          op: 'delete',
          ...(originalSha ? { originalSha } : {}),
        };
        resultSummary = `Staged deletion of ${filePath}.`;
      }

      pendingEvents.push({
        type: 'result',
        message: resultSummary,
        meta: {
          ...modelMeta,
          step: nextStepNumber,
          action: 'delete_file',
          path: filePath,
        },
      });
      break;
    }

    case 'finish': {
      state.summary = parsedAction.args.summary;
      nextStatus = 'done';
      done = true;
      resultSummary = parsedAction.args.summary;

      pendingEvents.push({
        type: 'action',
        message: 'Finish run',
        meta: {
          ...modelMeta,
          step: nextStepNumber,
          action: 'finish',
          thought: parsedAction.thought,
        },
      });
      pendingEvents.push({
        type: 'result',
        message: parsedAction.args.summary,
        meta: {
          ...modelMeta,
          step: nextStepNumber,
          action: 'finish',
        },
      });
      pendingEvents.push({
        type: 'status',
        message: 'Run completed.',
        meta: {
          ...modelMeta,
          step: nextStepNumber,
          status: 'done',
        },
      });
      break;
    }
  }

  const nowIso = new Date().toISOString();

  state.history.push({
    n: nextStepNumber,
    action: parsedAction.action as RunActionName,
    args: compactArgsForHistory(parsedAction),
    resultSummary,
    model: `${winningCandidate.keyLabel} · ${winningCandidate.modelName}`,
    at: nowIso,
  });

  state.recentReads = pruneRecentReads(state.recentReads, nextStepNumber);

  // Enforce < 400 KB state budget before persistence
  if (measureStateBytes(state) > MAX_STATE_BYTES) {
    state.recentReads = [];
  }
  if (measureStateBytes(state) > MAX_STATE_BYTES) {
    state.history = state.history.map((entry) => ({
      ...entry,
      resultSummary: entry.resultSummary.slice(0, 180),
    }));
  }

  if (nextStatus === 'running' && nextStepNumber >= MAX_RUN_STEPS) {
    nextStatus = 'paused';
    pendingEvents.push({
      type: 'status',
      message: `Run paused after reaching the ${MAX_RUN_STEPS}-step limit.`,
      meta: {
        step: nextStepNumber,
        status: 'paused',
      },
    });
  }

  // Optimistic concurrency lock on step_count === expectedStep and active status
  const { data: savedRow, error: saveError } = await supabase
    .from('tasks')
    .update({
      status: nextStatus,
      step_count: nextStepNumber,
      state,
      last_message_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', id)
    .eq('user_id', user.id)
    .eq('kind', 'run')
    .eq('step_count', expectedStep)
    .in('status', ['idle', 'running'])
    .select('id')
    .maybeSingle();

  if (saveError) {
    console.error('POST /api/runs/[id]/step (update tasks):', {
      message: saveError.message,
      code: saveError.code ?? null,
      details: saveError.details ?? null,
      hint: saveError.hint ?? null,
    });
    return NextResponse.json(
      {
        error: 'Failed to save run step.',
        detail: saveError.message,
        code: saveError.code ?? null,
      },
      { status: 500 }
    );
  }

  if (!savedRow) {
    return NextResponse.json(
      { error: 'Concurrent step conflict: run already advanced.' },
      { status: 409 }
    );
  }

  if (pendingEvents.length > 0) {
    const { error: eventsError } = await supabase.from('task_events').insert(
      pendingEvents.map((ev) => ({
        task_id: id,
        user_id: user.id,
        type: ev.type,
        message: ev.message,
        meta: ev.meta,
      }))
    );

    if (eventsError) {
      console.error('POST /api/runs/[id]/step (insert task_events):', {
        message: eventsError.message,
        code: eventsError.code ?? null,
        details: eventsError.details ?? null,
        hint: eventsError.hint ?? null,
      });
    }
  }

  return NextResponse.json({
    status: nextStatus,
    step: nextStepNumber,
    action: parsedAction.action,
    resultSummary,
    model: modelMeta,
    failovers,
    done,
  });
}

function parseAgentReplySafe(rawText: string): ParsedAgentAction {
  try {
    return parseAgentReply(rawText);
  } catch (err) {
    if (err instanceof AgentParseError || err instanceof AgentPathError) {
      throw err;
    }
    throw new AgentParseError('Unable to parse agent response.');
  }
}
