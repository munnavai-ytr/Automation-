import 'server-only';
import type { ModelErrorType, ProviderId } from '@/types/database';
import { PROVIDERS } from './providers';

export interface ChatTurnMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface ProviderCallOptions {
  provider: ProviderId;
  model: string;
  apiKey: string;
  baseUrl?: string | null;
  messages: ChatTurnMessage[];
  systemPrompt?: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}

export class ProviderCallError extends Error {
  readonly errorType: ModelErrorType;
  readonly statusCode?: number;

  constructor(errorType: ModelErrorType, message: string, statusCode?: number) {
    super(message);
    this.name = 'ProviderCallError';
    this.errorType = errorType;
    this.statusCode = statusCode;
  }
}

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\.0\.0\.0$/,
  /^::1$/,
  /^\[::1\]$/,
  /^fc00:/i,
  /^fd00:/i,
  /^fe80:/i,
  /\.local$/i,
  /\.internal$/i,
];

function isPrivate172(hostname: string): boolean {
  const match = hostname.match(/^172\.(\d+)\./);
  if (!match) return false;
  const second = Number(match[1]);
  return second >= 16 && second <= 31;
}

export function validateSafeExternalBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ProviderCallError('network_error', 'Invalid custom base URL format.');
  }

  if (parsed.protocol !== 'https:') {
    throw new ProviderCallError(
      'network_error',
      'Custom base URL must use https:// for secure API transport.'
    );
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    PRIVATE_HOST_PATTERNS.some((re) => re.test(hostname)) ||
    isPrivate172(hostname)
  ) {
    throw new ProviderCallError(
      'network_error',
      'Private or loopback hostnames are not allowed for custom endpoints.'
    );
  }

  return parsed.toString().replace(/\/+$/, '');
}

function extractApiErrorMessage(rawBody: string, status: number): string {
  try {
    const json = JSON.parse(rawBody) as {
      error?: { message?: string } | string;
      message?: string;
      detail?: string;
    };
    if (typeof json.error === 'string') return json.error;
    if (json.error?.message) return json.error.message;
    if (json.message) return json.message;
    if (json.detail) return json.detail;
  } catch {
    // Plain text fallback
  }
  const compact = rawBody.trim().slice(0, 220);
  return compact || `HTTP ${status}`;
}

export function classifyHttpError(
  status: number,
  rawBody: string
): { errorType: ModelErrorType; message: string } {
  const detail = extractApiErrorMessage(rawBody, status);
  const lower = detail.toLowerCase();

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('invalid api key') ||
    lower.includes('api key not valid') ||
    lower.includes('unauthorized') ||
    lower.includes('authentication_error') ||
    lower.includes('invalid x-api-key')
  ) {
    return { errorType: 'auth_error', message: detail };
  }

  if (
    status === 402 ||
    lower.includes('insufficient_quota') ||
    lower.includes('quota') ||
    lower.includes('billing') ||
    lower.includes('credit') ||
    lower.includes('resource_exhausted')
  ) {
    return { errorType: 'quota_exceeded', message: detail };
  }

  if (
    status === 404 ||
    lower.includes('model_not_found') ||
    lower.includes('does not exist') ||
    lower.includes('not found') ||
    lower.includes('is not supported for generatecontent')
  ) {
    return { errorType: 'model_not_found', message: detail };
  }

  if (status === 429 || lower.includes('rate limit') || lower.includes('too many requests')) {
    return { errorType: 'rate_limit', message: detail };
  }

  if (status >= 500) {
    return { errorType: 'server_error', message: detail };
  }

  return { errorType: 'server_error', message: detail };
}

async function callGemini(opts: ProviderCallOptions): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    opts.model
  )}:generateContent`;

  const contents = opts.messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

  const body: Record<string, unknown> = {
    contents: contents.length > 0 ? contents : [{ role: 'user', parts: [{ text: 'Hello' }] }],
    generationConfig: {
      maxOutputTokens: opts.maxTokens ?? 4096,
      temperature: opts.temperature ?? 0.4,
    },
  };

  if (opts.systemPrompt) {
    body.systemInstruction = { parts: [{ text: opts.systemPrompt }] };
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': opts.apiKey,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 45000),
  });

  const text = await res.text();
  if (!res.ok) {
    const classified = classifyHttpError(res.status, text);
    throw new ProviderCallError(classified.errorType, classified.message, res.status);
  }

  const data = JSON.parse(text) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
      finishReason?: string;
    }>;
  };
  const output = data.candidates?.[0]?.content?.parts
    ?.map((p) => p.text ?? '')
    .join('')
    .trim();

  if (!output) {
    throw new ProviderCallError('server_error', 'Gemini returned an empty response.');
  }

  return output;
}

async function callAnthropic(opts: ProviderCallOptions): Promise<string> {
  const messages = opts.messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content,
    }));

  const body: Record<string, unknown> = {
    model: opts.model,
    max_tokens: opts.maxTokens ?? 4096,
    temperature: opts.temperature ?? 0.4,
    messages: messages.length > 0 ? messages : [{ role: 'user', content: 'Hello' }],
  };

  if (opts.systemPrompt) {
    body.system = opts.systemPrompt;
  }

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': opts.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 45000),
  });

  const text = await res.text();
  if (!res.ok) {
    const classified = classifyHttpError(res.status, text);
    throw new ProviderCallError(classified.errorType, classified.message, res.status);
  }

  const data = JSON.parse(text) as {
    content?: Array<{ type?: string; text?: string }>;
  };
  const output = data.content
    ?.filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('')
    .trim();

  if (!output) {
    throw new ProviderCallError('server_error', 'Anthropic returned an empty response.');
  }

  return output;
}

async function callOpenAICompatible(opts: ProviderCallOptions): Promise<string> {
  const providerMeta = PROVIDERS[opts.provider];
  const baseUrl =
    opts.provider === 'custom'
      ? validateSafeExternalBaseUrl(opts.baseUrl || '')
      : (opts.baseUrl?.trim() ? validateSafeExternalBaseUrl(opts.baseUrl) : providerMeta.defaultBaseUrl);

  const endpoint = `${baseUrl}/chat/completions`;

  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];
  if (opts.systemPrompt) {
    messages.push({ role: 'system', content: opts.systemPrompt });
  }
  for (const m of opts.messages) {
    if (m.role !== 'system') {
      messages.push({ role: m.role, content: m.content });
    }
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${opts.apiKey}`,
  };

  if (opts.provider === 'openrouter') {
    headers['HTTP-Referer'] =
      process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || 'https://automation.local';
    headers['X-Title'] = 'Automation';
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: opts.model,
      messages,
      max_tokens: opts.maxTokens ?? 4096,
      temperature: opts.temperature ?? 0.4,
    }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 45000),
  });

  const text = await res.text();
  if (!res.ok) {
    const classified = classifyHttpError(res.status, text);
    throw new ProviderCallError(classified.errorType, classified.message, res.status);
  }

  const data = JSON.parse(text) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const output = data.choices?.[0]?.message?.content?.trim();

  if (!output) {
    throw new ProviderCallError('server_error', `${providerMeta.name} returned an empty response.`);
  }

  return output;
}

export async function callProviderModel(opts: ProviderCallOptions): Promise<string> {
  try {
    if (opts.provider === 'gemini') {
      return await callGemini(opts);
    }
    if (opts.provider === 'anthropic') {
      return await callAnthropic(opts);
    }
    return await callOpenAICompatible(opts);
  } catch (err) {
    if (err instanceof ProviderCallError) {
      throw err;
    }
    const message =
      err instanceof Error ? err.message : 'Network request to provider failed.';
    throw new ProviderCallError('network_error', message);
  }
}

export interface ModelTestResult {
  model: string;
  ok: boolean;
  error_type?: ModelErrorType;
  error?: string;
  latency_ms: number;
}

export async function testProviderModel(params: {
  provider: ProviderId;
  model: string;
  apiKey: string;
  baseUrl?: string | null;
}): Promise<ModelTestResult> {
  const started = Date.now();
  try {
    await callProviderModel({
      provider: params.provider,
      model: params.model,
      apiKey: params.apiKey,
      baseUrl: params.baseUrl,
      messages: [{ role: 'user', content: 'Respond with OK.' }],
      maxTokens: 16,
      temperature: 0,
      timeoutMs: 15000,
    });
    return {
      model: params.model,
      ok: true,
      latency_ms: Date.now() - started,
    };
  } catch (err) {
    const latency_ms = Date.now() - started;
    if (err instanceof ProviderCallError) {
      return {
        model: params.model,
        ok: false,
        error_type: err.errorType,
        error: err.message,
        latency_ms,
      };
    }
    return {
      model: params.model,
      ok: false,
      error_type: 'network_error',
      error: err instanceof Error ? err.message : 'Unknown error',
      latency_ms,
    };
  }
}
