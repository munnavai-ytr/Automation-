import { NextRequest, NextResponse } from 'next/server';
import {
  type ChatMessage,
  ProviderRequestError,
  redactSecret,
  streamChat,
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
import type { FailureCategory, TaskEventMeta } from '@/lib/types/database';

export const runtime = 'nodejs';
export const maxDuration = 60;

const BASE_SYSTEM_PROMPT = `You are AgentForge, the built-in assistant of the AgentForge web app, a personal AI agent workspace. Reply in the same language as the user's last message (Bengali, English or mixed). Be concise and practical.
About the app: Keys & Models stores the user's AI provider keys and models and switches automatically when one fails. Agent Chat (this screen) is a plain chat: it cannot open GitHub, read repositories, run commands or edit files, and you must never pretend that it can or ask the user to paste repo contents. Connect links the user's GitHub token and lets them add repositories with an access mode (read only, branch + PR, direct push). Workspace is where repository work happens: the user creates a Run with a repo and a goal, and the agent reads the repo and stages file changes. Settings controls parallel agents and retries.
When the user asks you to read, create, edit or commit anything in a repository, do not give git commands. Reply in one or two short sentences telling them to open Workspace, press New run, choose the repo and write the goal, and offer to help write a clear goal. Otherwise answer normally as a senior software engineer.`;
const CONTINUATION_INSTRUCTION =
  'Continue exactly from where the previous text stopped. Do not repeat, restart, or apologize.';

const MAX_HISTORY_MESSAGES = 40;
const MAX_HISTORY_CHARS = 24_000;
const CHECKPOINT_INTERVAL_MS = 2_000;
const SIMULATE_MID_CHAR_THRESHOLD = 60;

function buildTrimmedHistory(
  events: Array<{ type: string; message: string }>
): ChatMessage[] {
  const rawMessages: ChatMessage[] = events
    .filter(
      (ev) =>
        (ev.type === 'user_message' || ev.type === 'assistant_message') &&
        typeof ev.message === 'string' &&
        ev.message.trim().length > 0
    )
    .map((ev) => ({
      role: ev.type === 'assistant_message' ? 'assistant' : 'user',
      content: ev.message,
    }));

  const sliced = rawMessages.slice(-MAX_HISTORY_MESSAGES);

  let totalChars = sliced.reduce((acc, m) => acc + m.content.length, 0);
  while (sliced.length > 1 && totalChars > MAX_HISTORY_CHARS) {
    const removed = sliced.shift();
    if (removed) {
      totalChars -= removed.content.length;
    }
  }

  return sliced;
}

export async function POST(request: NextRequest) {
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const payload = body as Record<string, unknown>;
  const taskId = typeof payload.taskId === 'string' ? payload.taskId.trim() : '';
  const content =
    typeof payload.content === 'string' ? payload.content.trim() : '';
  const mode = payload.mode === 'pinned' ? 'pinned' : 'auto';
  const pinnedModelId =
    typeof payload.pinnedModelId === 'string' && payload.pinnedModelId.trim()
      ? payload.pinnedModelId.trim()
      : undefined;
  const simulate =
    payload.simulate === 'before' || payload.simulate === 'mid'
      ? payload.simulate
      : undefined;

  if (!taskId) {
    return NextResponse.json({ error: 'taskId is required.' }, { status: 400 });
  }

  if (!content) {
    return NextResponse.json(
      { error: 'Message content is required.' },
      { status: 400 }
    );
  }

  const { data: task, error: taskError } = await supabase
    .from('tasks')
    .select('id, title, goal')
    .eq('id', taskId)
    .eq('user_id', user.id)
    .maybeSingle();

  if (taskError || !task) {
    return NextResponse.json({ error: 'Chat not found.' }, { status: 404 });
  }

  const { data: priorEvents, error: priorError } = await supabase
    .from('task_events')
    .select('id, type, message, created_at')
    .eq('task_id', taskId)
    .eq('user_id', user.id)
    .order('created_at', { ascending: true });

  if (priorError) {
    return NextResponse.json(
      { error: 'Failed to load chat history.' },
      { status: 500 }
    );
  }

  const hasPriorUserMessage = (priorEvents ?? []).some(
    (ev) => ev.type === 'user_message'
  );

  const nowIso = new Date().toISOString();
  const taskUpdates: Record<string, unknown> = {
    status: 'running',
    last_message_at: nowIso,
    updated_at: nowIso,
  };

  if (!hasPriorUserMessage) {
    const cleanFirstMessage = content.replace(/\s+/g, ' ').trim();
    taskUpdates.goal = cleanFirstMessage.slice(0, 200);
    taskUpdates.title = cleanFirstMessage.slice(0, 40);
  }

  const { error: userEventError } = await supabase.from('task_events').insert({
    task_id: taskId,
    user_id: user.id,
    type: 'user_message',
    message: content,
    meta: {},
  });

  if (userEventError) {
    return NextResponse.json(
      { error: 'Failed to save message.' },
      { status: 500 }
    );
  }

  await supabase
    .from('tasks')
    .update(taskUpdates)
    .eq('id', taskId)
    .eq('user_id', user.id);

  const history = buildTrimmedHistory([
    ...(priorEvents ?? []),
    { type: 'user_message', message: content },
  ]);

  const [maxRetries, candidateList] = await Promise.all([
    getUserMaxRetries(supabase, user.id),
    candidates(
      supabase,
      user.id,
      mode === 'pinned' ? pinnedModelId : undefined
    ),
  ]);

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const sendEvent = (event: string, data: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          // Stream already closed
        }
      };

      let accumulatedText = '';
      let assistantRowId: string | null = null;
      let activeCandidateMeta: TaskEventMeta = {};
      let lastCheckpointAt = Date.now();
      let simulationUsed = false;

      const persistAssistantMessage = async (
        isPartial: boolean,
        meta: TaskEventMeta
      ): Promise<string | null> => {
        if (!accumulatedText) return assistantRowId;

        const fullMeta: TaskEventMeta = {
          ...meta,
          partial: isPartial,
        };

        if (!assistantRowId) {
          const { data: inserted } = await supabase
            .from('task_events')
            .insert({
              task_id: taskId,
              user_id: user.id,
              type: 'assistant_message',
              message: accumulatedText,
              meta: fullMeta,
            })
            .select('id')
            .single();

          if (inserted?.id) {
            assistantRowId = inserted.id;
          }
          return assistantRowId;
        }

        await supabase
          .from('task_events')
          .update({
            message: accumulatedText,
            meta: fullMeta,
          })
          .eq('id', assistantRowId)
          .eq('user_id', user.id);

        return assistantRowId;
      };

      const finalizeAborted = async () => {
        await persistAssistantMessage(true, activeCandidateMeta);
        const ts = new Date().toISOString();
        await supabase
          .from('tasks')
          .update({
            status: 'idle',
            last_message_at: ts,
            updated_at: ts,
          })
          .eq('id', taskId)
          .eq('user_id', user.id);
      };

      const failAndClose = async (reason?: string) => {
        if (accumulatedText.length > 0) {
          await persistAssistantMessage(true, activeCandidateMeta);
        }
        const errorMessage = 'No available model';
        await supabase.from('task_events').insert({
          task_id: taskId,
          user_id: user.id,
          type: 'error',
          message: errorMessage,
          meta: reason ? { reason } : {},
        });

        await supabase
          .from('tasks')
          .update({
            status: 'failed',
            updated_at: new Date().toISOString(),
          })
          .eq('id', taskId)
          .eq('user_id', user.id);

        sendEvent('error', { message: errorMessage });
      };

      try {
        if (candidateList.length === 0) {
          await failAndClose('No enabled active models are currently available.');
          controller.close();
          return;
        }

        let lastFailureReason = '';

        for (
          let candidateIndex = 0;
          candidateIndex < candidateList.length;
          candidateIndex++
        ) {
          if (request.signal.aborted) {
            await finalizeAborted();
            controller.close();
            return;
          }

          const candidate: RouterCandidate = candidateList[candidateIndex];
          activeCandidateMeta = {
            keyLabel: candidate.keyLabel,
            provider: candidate.provider,
            model: candidate.modelName,
          };

          let retriesForCandidate = 0;
          let moveToNextCandidate = false;

          while (!moveToNextCandidate) {
            if (request.signal.aborted) {
              await finalizeAborted();
              controller.close();
              return;
            }

            sendEvent('meta', {
              keyLabel: candidate.keyLabel,
              provider: candidate.provider,
              model: candidate.modelName,
            });

            let plainKey = '';
            let isSimulatedFailure = false;

            try {
              if (
                simulate === 'before' &&
                !simulationUsed &&
                candidateIndex === 0
              ) {
                simulationUsed = true;
                isSimulatedFailure = true;
                throw new ProviderRequestError(
                  'Simulated quota exceeded before stream',
                  'quota_exceeded',
                  429
                );
              }

              plainKey = decryptCandidateKey(candidate);

              const isResuming = accumulatedText.length > 0;
              const messagesForTurn: ChatMessage[] = isResuming
                ? [
                    ...history,
                    { role: 'assistant', content: accumulatedText },
                  ]
                : history;
              const systemPrompt = isResuming
                ? `${BASE_SYSTEM_PROMPT}\n\n${CONTINUATION_INSTRUCTION}`
                : BASE_SYSTEM_PROMPT;

              const attemptController = new AbortController();
              const onClientAbort = () => attemptController.abort();
              request.signal.addEventListener('abort', onClientAbort, {
                once: true,
              });

              let attemptChars = 0;

              try {
                for await (const delta of streamChat(
                  candidate.provider,
                  plainKey,
                  candidate.modelName,
                  candidate.baseUrl,
                  messagesForTurn,
                  systemPrompt,
                  attemptController.signal
                )) {
                  if (request.signal.aborted) {
                    await finalizeAborted();
                    controller.close();
                    return;
                  }

                  accumulatedText += delta;
                  attemptChars += delta.length;
                  sendEvent('delta', { text: delta });

                  if (Date.now() - lastCheckpointAt >= CHECKPOINT_INTERVAL_MS) {
                    await persistAssistantMessage(true, activeCandidateMeta);
                    lastCheckpointAt = Date.now();
                  }

                  if (
                    simulate === 'mid' &&
                    !simulationUsed &&
                    candidateIndex === 0 &&
                    attemptChars >= SIMULATE_MID_CHAR_THRESHOLD
                  ) {
                    simulationUsed = true;
                    isSimulatedFailure = true;
                    attemptController.abort();
                    throw new ProviderRequestError(
                      'Simulated timeout mid-stream',
                      'timeout',
                      null
                    );
                  }
                }
              } finally {
                request.signal.removeEventListener('abort', onClientAbort);
              }

              if (request.signal.aborted) {
                await finalizeAborted();
                controller.close();
                return;
              }

              // Stream completed successfully
              await recordCandidateSuccess(supabase, user.id, candidate);
              const messageId = await persistAssistantMessage(
                false,
                activeCandidateMeta
              );
              const doneTs = new Date().toISOString();
              await supabase
                .from('tasks')
                .update({
                  status: 'idle',
                  last_message_at: doneTs,
                  updated_at: doneTs,
                })
                .eq('id', taskId)
                .eq('user_id', user.id);

              sendEvent('done', { messageId });
              controller.close();
              return;
            } catch (err) {
              if (request.signal.aborted && !isSimulatedFailure) {
                await finalizeAborted();
                controller.close();
                return;
              }

              const category: FailureCategory =
                err instanceof ProviderRequestError ? err.category : 'unknown';
              const httpStatus =
                err instanceof ProviderRequestError ? err.httpStatus : null;
              const rawMsg =
                err instanceof Error ? err.message : 'Model request failed.';
              const cleanReason = redactSecret(rawMsg, plainKey);
              lastFailureReason = cleanReason;

              if (!isSimulatedFailure) {
                await recordCandidateFailure(
                  supabase,
                  user.id,
                  candidate,
                  category,
                  cleanReason,
                  httpStatus
                );
              }

              const isRetryableTransient =
                (category === 'timeout' || category === 'network') &&
                !isSimulatedFailure &&
                retriesForCandidate < maxRetries;

              if (isRetryableTransient) {
                retriesForCandidate += 1;
                continue;
              }

              moveToNextCandidate = true;
              const nextCandidate = candidateList[candidateIndex + 1];

              if (nextCandidate) {
                const failoverPayload = {
                  fromLabel: candidate.keyLabel,
                  fromModel: candidate.modelName,
                  toLabel: nextCandidate.keyLabel,
                  toModel: nextCandidate.modelName,
                  reason: cleanReason,
                  category,
                };

                await supabase.from('task_events').insert({
                  task_id: taskId,
                  user_id: user.id,
                  type: 'failover',
                  message: `Key ${candidate.keyLabel} (${candidate.modelName}) failed -> switched to ${nextCandidate.keyLabel} (${nextCandidate.modelName})`,
                  meta: {
                    ...failoverPayload,
                    from: `${candidate.keyLabel} · ${candidate.modelName}`,
                    to: `${nextCandidate.keyLabel} · ${nextCandidate.modelName}`,
                  },
                });

                sendEvent('failover', failoverPayload);
              }
            }
          }
        }

        // Exhausted all candidates
        await failAndClose(lastFailureReason);
        controller.close();
      } catch (err) {
        const message =
          err instanceof Error ? redactSecret(err.message) : 'Unexpected error.';
        await failAndClose(message);
        controller.close();
      }
    },
  });

  return new NextResponse(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
