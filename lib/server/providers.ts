import dns from 'node:dns/promises';
import net from 'node:net';
import type { FailureCategory, ProviderType } from '@/lib/types/database';

const REQUEST_TIMEOUT_MS = 15_000;

export const VALID_PROVIDERS: readonly ProviderType[] = [
  'gemini',
  'deepseek',
  'openrouter',
  'custom',
] as const;

export function isValidProvider(value: unknown): value is ProviderType {
  return (
    typeof value === 'string' &&
    (VALID_PROVIDERS as readonly string[]).includes(value)
  );
}

export function redactSecret(text: string, apiKey?: string): string {
  let clean = text;
  if (apiKey && apiKey.length >= 4) {
    clean = clean.split(apiKey).join('[REDACTED]');
  }
  clean = clean
    .replace(/\bBearer\s+[A-Za-z0-9._-]{8,}/gi, 'Bearer [REDACTED]')
    .replace(/\b(sk-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{10,}|ghp_[A-Za-z0-9]{10,})/g, '[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim();

  if (clean.length > 260) {
    return `${clean.slice(0, 257)}...`;
  }
  return clean;
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map((part) => Number.parseInt(part, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;

  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateIp(ip: string): boolean {
  const normalized = ip.toLowerCase();
  const version = net.isIP(normalized);
  if (version === 4) {
    return isPrivateIpv4(normalized);
  }
  if (version === 6) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('::ffff:')) {
      const mapped = normalized.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) {
        return isPrivateIpv4(mapped);
      }
    }
    // fc00::/7 (Unique Local Address)
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    // fe80::/10 (Link-local)
    if (/^fe[89ab]/.test(normalized)) return true;
    // ff00::/8 (Multicast)
    if (normalized.startsWith('ff')) return true;
    return false;
  }
  return true;
}

export async function validateCustomBaseUrl(rawUrl: string): Promise<string> {
  if (typeof window !== 'undefined') {
    throw new Error('URL validation must run on the server.');
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('Base URL is required for custom providers.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid Base URL format.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Custom Base URL must use https://.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Custom Base URL must not contain credentials.');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    throw new Error('Custom Base URL must include a valid hostname.');
  }

  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Localhost and internal hostnames are not allowed.');
  }

  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new Error('Private or loopback IP addresses are not allowed.');
    }
  } else {
    try {
      const addresses = await dns.lookup(hostname, { all: true });
      if (!addresses.length) {
        throw new Error('Could not resolve custom Base URL hostname.');
      }
      for (const entry of addresses) {
        if (isPrivateIp(entry.address)) {
          throw new Error(
            'Custom Base URL resolves to a private or restricted network address.'
          );
        }
      }
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('private') ||
          err.message.includes('restricted') ||
          err.message.includes('resolve'))
      ) {
        throw err;
      }
      throw new Error('Unable to verify custom Base URL hostname.');
    }
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath}`;
}

async function resolveProviderEndpoint(
  provider: ProviderType,
  baseUrl?: string | null
): Promise<string> {
  switch (provider) {
    case 'gemini':
      return 'https://generativelanguage.googleapis.com/v1beta';
    case 'deepseek':
      return 'https://api.deepseek.com';
    case 'openrouter':
      return 'https://openrouter.ai/api/v1';
    case 'custom':
      return await validateCustomBaseUrl(baseUrl ?? '');
  }
}

export function classifyHttpError(
  status: number,
  rawMessage: string
): FailureCategory {
  const lower = rawMessage.toLowerCase();

  if (status === 401 || status === 403) {
    return 'invalid_key';
  }
  if (status === 404) {
    return 'model_not_found';
  }
  if (status === 429) {
    if (
      lower.includes('quota') ||
      lower.includes('insufficient') ||
      lower.includes('billing') ||
      lower.includes('credit') ||
      lower.includes('balance') ||
      lower.includes('exceeded')
    ) {
      return 'quota_exceeded';
    }
    return 'rate_limited';
  }
  if (status === 400 || status === 422) {
    if (
      lower.includes('api key') ||
      lower.includes('invalid key') ||
      lower.includes('api_key_invalid')
    ) {
      return 'invalid_key';
    }
    if (
      lower.includes('model') &&
      (lower.includes('not found') ||
        lower.includes('does not exist') ||
        lower.includes('unknown') ||
        lower.includes('invalid'))
    ) {
      return 'model_not_found';
    }
  }

  return 'unknown';
}

async function extractErrorMessage(
  response: Response,
  apiKey: string
): Promise<string> {
  try {
    const text = await response.text();
    if (!text) {
      return response.statusText || `HTTP ${response.status}`;
    }

    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const nestedError = parsed.error as Record<string, unknown> | string | undefined;
      if (typeof nestedError === 'string') {
        return redactSecret(nestedError, apiKey);
      }
      if (nestedError && typeof nestedError.message === 'string') {
        return redactSecret(nestedError.message, apiKey);
      }
      if (typeof parsed.message === 'string') {
        return redactSecret(parsed.message, apiKey);
      }
    } catch {
      // Plain text error body
    }

    return redactSecret(text, apiKey);
  } catch {
    return `HTTP ${response.status}`;
  }
}

function isTimeoutError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.name === 'AbortError' ||
    err.name === 'TimeoutError' ||
    err.message.toLowerCase().includes('aborted') ||
    err.message.toLowerCase().includes('timeout')
  );
}

export class ProviderRequestError extends Error {
  category: FailureCategory;
  httpStatus: number | null;

  constructor(
    message: string,
    category: FailureCategory,
    httpStatus: number | null = null
  ) {
    super(message);
    this.category = category;
    this.httpStatus = httpStatus;
  }
}

export async function listModels(
  provider: ProviderType,
  apiKey: string,
  baseUrl?: string | null
): Promise<string[]> {
  const endpoint = await resolveProviderEndpoint(provider, baseUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const url = `${endpoint}/models`;
    const headers: Record<string, string> =
      provider === 'gemini'
        ? { 'x-goog-api-key': apiKey }
        : { Authorization: `Bearer ${apiKey}` };

    const response = await fetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
      redirect: 'error',
      cache: 'no-store',
    });

    if (!response.ok) {
      const message = await extractErrorMessage(response, apiKey);
      throw new ProviderRequestError(
        message,
        classifyHttpError(response.status, message),
        response.status
      );
    }

    const data = (await response.json()) as Record<string, unknown>;

    if (provider === 'gemini') {
      const rawModels = Array.isArray(data.models) ? data.models : [];
      const names = rawModels
        .filter((item): item is Record<string, unknown> => {
          if (!item || typeof item !== 'object') return false;
          const methods = (item as Record<string, unknown>)
            .supportedGenerationMethods;
          return (
            Array.isArray(methods) && methods.includes('generateContent')
          );
        })
        .map((item) => {
          const name = typeof item.name === 'string' ? item.name : '';
          return name.startsWith('models/')
            ? name.slice('models/'.length)
            : name;
        })
        .filter((name) => name.length > 0);

      return Array.from(new Set(names)).sort((a, b) => a.localeCompare(b));
    }

    const rawList = Array.isArray(data.data)
      ? data.data
      : Array.isArray(data.models)
        ? data.models
        : [];

    const ids = rawList
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object') {
          const id = (item as Record<string, unknown>).id;
          const name = (item as Record<string, unknown>).name;
          if (typeof id === 'string') return id;
          if (typeof name === 'string') return name;
        }
        return '';
      })
      .filter((id) => id.length > 0);

    return Array.from(new Set(ids)).sort((a, b) => a.localeCompare(b));
  } catch (err) {
    if (err instanceof ProviderRequestError) {
      throw err;
    }
    if (isTimeoutError(err)) {
      throw new ProviderRequestError(
        'Provider request timed out after 15 seconds.',
        'timeout',
        null
      );
    }
    const rawMsg =
      err instanceof Error ? err.message : 'Network error reaching provider.';
    throw new ProviderRequestError(
      redactSecret(rawMsg, apiKey),
      'network',
      null
    );
  } finally {
    clearTimeout(timeout);
  }
}

export interface TestModelOutcome {
  ok: boolean;
  category: FailureCategory | null;
  httpStatus: number | null;
  message: string;
  latencyMs: number;
}

export async function testModel(
  provider: ProviderType,
  apiKey: string,
  model: string,
  baseUrl?: string | null
): Promise<TestModelOutcome> {
  const start = Date.now();

  let endpoint: string;
  try {
    endpoint = await resolveProviderEndpoint(provider, baseUrl);
  } catch (err) {
    return {
      ok: false,
      category: 'network',
      httpStatus: null,
      message:
        err instanceof Error ? redactSecret(err.message, apiKey) : 'Invalid URL',
      latencyMs: Date.now() - start,
    };
  }

  if (!model || !model.trim()) {
    return {
      ok: false,
      category: 'model_not_found',
      httpStatus: null,
      message: 'Model identifier is required.',
      latencyMs: Date.now() - start,
    };
  }

  if (provider === 'gemini' && !/^[a-zA-Z0-9._-]+$/.test(model)) {
    return {
      ok: false,
      category: 'model_not_found',
      httpStatus: null,
      message: 'Invalid Gemini model identifier.',
      latencyMs: Date.now() - start,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const isGemini = provider === 'gemini';
    const url = isGemini
      ? `${endpoint}/models/${encodeURIComponent(model)}:generateContent`
      : `${endpoint}/chat/completions`;

    const headers: Record<string, string> = isGemini
      ? {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        }
      : {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        };

    const body = isGemini
      ? JSON.stringify({
          contents: [{ parts: [{ text: 'Reply with OK' }] }],
          generationConfig: { maxOutputTokens: 8 },
        })
      : JSON.stringify({
          model,
          messages: [{ role: 'user', content: 'Reply with OK' }],
          max_tokens: 8,
        });

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal,
      redirect: 'error',
      cache: 'no-store',
    });

    const latencyMs = Date.now() - start;

    if (!response.ok) {
      const message = await extractErrorMessage(response, apiKey);
      return {
        ok: false,
        category: classifyHttpError(response.status, message),
        httpStatus: response.status,
        message,
        latencyMs,
      };
    }

    return {
      ok: true,
      category: null,
      httpStatus: response.status,
      message: 'OK',
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Date.now() - start;
    if (isTimeoutError(err)) {
      return {
        ok: false,
        category: 'timeout',
        httpStatus: null,
        message: 'Request timed out after 15 seconds.',
        latencyMs,
      };
    }
    const rawMsg =
      err instanceof Error ? err.message : 'Network error reaching provider.';
    return {
      ok: false,
      category: 'network',
      httpStatus: null,
      message: redactSecret(rawMsg, apiKey),
      latencyMs,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function runWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      results[current] = await worker(items[current], current);
    }
  }

  const workerCount = Math.min(Math.max(1, limit), items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

export function formatModelError(outcome: TestModelOutcome): string {
  const category = outcome.category ?? 'unknown';
  const statusPart =
    outcome.httpStatus !== null ? ` · HTTP ${outcome.httpStatus}` : '';
  return `[${category}${statusPart}] ${outcome.message}`;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

const STREAM_TIMEOUT_MS = 25_000;

export async function* streamChat(
  provider: ProviderType,
  apiKey: string,
  model: string,
  baseUrl: string | null | undefined,
  messages: ChatMessage[],
  systemPrompt: string,
  signal?: AbortSignal
): AsyncGenerator<string> {
  if (signal?.aborted) {
    return;
  }

  const endpoint = await resolveProviderEndpoint(provider, baseUrl);

  if (!model || !model.trim()) {
    throw new ProviderRequestError(
      'Model identifier is required.',
      'model_not_found',
      null
    );
  }

  if (provider === 'gemini' && !/^[a-zA-Z0-9._-]+$/.test(model)) {
    throw new ProviderRequestError(
      'Invalid Gemini model identifier.',
      'model_not_found',
      null
    );
  }

  const internalController = new AbortController();
  let timedOut = false;
  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;

  const resetTimeout = () => {
    if (timeoutHandle) clearTimeout(timeoutHandle);
    timeoutHandle = setTimeout(() => {
      timedOut = true;
      internalController.abort();
    }, STREAM_TIMEOUT_MS);
  };

  const onCallerAbort = () => {
    internalController.abort();
  };

  if (signal) {
    signal.addEventListener('abort', onCallerAbort, { once: true });
  }

  resetTimeout();

  try {
    const isGemini = provider === 'gemini';
    const url = isGemini
      ? `${endpoint}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`
      : `${endpoint}/chat/completions`;

    const headers: Record<string, string> = isGemini
      ? {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        }
      : {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        };

    const body = isGemini
      ? JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemPrompt }],
          },
          contents: messages.map((m) => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: m.content }],
          })),
        })
      : JSON.stringify({
          model,
          stream: true,
          messages: [
            { role: 'system', content: systemPrompt },
            ...messages.map((m) => ({
              role: m.role,
              content: m.content,
            })),
          ],
        });

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body,
      signal: internalController.signal,
      redirect: 'error',
      cache: 'no-store',
    });

    if (!response.ok) {
      const message = await extractErrorMessage(response, apiKey);
      throw new ProviderRequestError(
        message,
        classifyHttpError(response.status, message),
        response.status
      );
    }

    if (!response.body) {
      throw new ProviderRequestError(
        'Provider returned an empty response stream.',
        'network',
        response.status
      );
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (true) {
      resetTimeout();
      const { value, done } = await reader.read();

      if (done) {
        break;
      }

      if (signal?.aborted) {
        await reader.cancel().catch(() => {});
        return;
      }

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.replace(/\r$/, '').trim();
        if (!line || line.startsWith(':')) continue;
        if (!line.startsWith('data:')) continue;

        const dataStr = line.slice('data:'.length).trim();
        if (!dataStr) continue;
        if (dataStr === '[DONE]') {
          return;
        }

        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(dataStr) as Record<string, unknown>;
        } catch {
          continue;
        }

        if (parsed.error && typeof parsed.error === 'object') {
          const errObj = parsed.error as Record<string, unknown>;
          const errMsg =
            typeof errObj.message === 'string'
              ? redactSecret(errObj.message, apiKey)
              : 'Provider stream error.';
          const code =
            typeof errObj.code === 'number' ? errObj.code : 500;
          throw new ProviderRequestError(
            errMsg,
            classifyHttpError(code, errMsg),
            code
          );
        }

        if (isGemini) {
          const candidates = Array.isArray(parsed.candidates)
            ? parsed.candidates
            : [];
          const first = candidates[0] as Record<string, unknown> | undefined;
          const content = first?.content as Record<string, unknown> | undefined;
          const parts = Array.isArray(content?.parts) ? content.parts : [];

          for (const part of parts) {
            if (
              part &&
              typeof part === 'object' &&
              typeof (part as Record<string, unknown>).text === 'string'
            ) {
              const text = (part as Record<string, unknown>).text as string;
              if (text.length > 0) {
                yield text;
              }
            }
          }
        } else {
          const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
          const first = choices[0] as Record<string, unknown> | undefined;
          const delta = first?.delta as Record<string, unknown> | undefined;
          const text = delta?.content;
          if (typeof text === 'string' && text.length > 0) {
            yield text;
          }
        }
      }
    }

    // Flush any remaining buffered line
    const trailing = buffer.replace(/\r$/, '').trim();
    if (trailing.startsWith('data:')) {
      const dataStr = trailing.slice('data:'.length).trim();
      if (dataStr && dataStr !== '[DONE]') {
        try {
          const parsed = JSON.parse(dataStr) as Record<string, unknown>;
          if (isGemini) {
            const candidates = Array.isArray(parsed.candidates)
              ? parsed.candidates
              : [];
            const first = candidates[0] as Record<string, unknown> | undefined;
            const content = first?.content as
              | Record<string, unknown>
              | undefined;
            const parts = Array.isArray(content?.parts) ? content.parts : [];
            for (const part of parts) {
              if (
                part &&
                typeof part === 'object' &&
                typeof (part as Record<string, unknown>).text === 'string'
              ) {
                const text = (part as Record<string, unknown>).text as string;
                if (text.length > 0) yield text;
              }
            }
          } else {
            const choices = Array.isArray(parsed.choices)
              ? parsed.choices
              : [];
            const first = choices[0] as Record<string, unknown> | undefined;
            const delta = first?.delta as Record<string, unknown> | undefined;
            const text = delta?.content;
            if (typeof text === 'string' && text.length > 0) yield text;
          }
        } catch {
          // Ignore trailing partial JSON
        }
      }
    }
  } catch (err) {
    if (signal?.aborted && !timedOut) {
      return;
    }
    if (err instanceof ProviderRequestError) {
      throw err;
    }
    if (timedOut || isTimeoutError(err)) {
      throw new ProviderRequestError(
        'Provider stream timed out.',
        'timeout',
        null
      );
    }
    const rawMsg =
      err instanceof Error ? err.message : 'Network error reaching provider.';
    throw new ProviderRequestError(
      redactSecret(rawMsg, apiKey),
      'network',
      null
    );
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
    if (signal) {
      signal.removeEventListener('abort', onCallerAbort);
    }
  }
}

const COMPLETE_TIMEOUT_MS = 45_000;

export async function completeChat(
  provider: ProviderType,
  apiKey: string,
  model: string,
  baseUrl: string | null | undefined,
  messages: ChatMessage[],
  systemPrompt: string
): Promise<string> {
  const endpoint = await resolveProviderEndpoint(provider, baseUrl);

  if (!model || !model.trim()) {
    throw new ProviderRequestError(
      'Model identifier is required.',
      'model_not_found',
      null
    );
  }

  if (provider === 'gemini' && !/^[a-zA-Z0-9._-]+$/.test(model)) {
    throw new ProviderRequestError(
      'Invalid Gemini model identifier.',
      'model_not_found',
      null
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), COMPLETE_TIMEOUT_MS);

  try {
    const isGemini = provider === 'gemini';
    const url = isGemini
      ? `${endpoint}/models/${encodeURIComponent(model)}:generateContent`
      : `${endpoint}/chat/completions`;

    const headers: Record<string, string> = isGemini
      ? {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        }
      : {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        };

    const body = isGemini
      ? JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemPrompt }],
          },
          contents: messages.map((m) => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: m.content }],
          })),
        })
      : JSON.stringify({
          model,
          stream: false,
          messages: [
            { role: 'system', content: systemPrompt },
            ...messages.map((m) => ({
              role: m.role,
              content: m.content,
            })),
          ],
        });

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal,
      redirect: 'error',
      cache: 'no-store',
    });

    if (!response.ok) {
      const message = await extractErrorMessage(response, apiKey);
      throw new ProviderRequestError(
        message,
        classifyHttpError(response.status, message),
        response.status
      );
    }

    const parsed = (await response.json()) as Record<string, unknown>;

    if (parsed.error && typeof parsed.error === 'object') {
      const errObj = parsed.error as Record<string, unknown>;
      const errMsg =
        typeof errObj.message === 'string'
          ? redactSecret(errObj.message, apiKey)
          : 'Provider error.';
      const code =
        typeof errObj.code === 'number' ? errObj.code : response.status;
      throw new ProviderRequestError(
        errMsg,
        classifyHttpError(code, errMsg),
        code
      );
    }

    let text = '';
    if (isGemini) {
      const candidatesList = Array.isArray(parsed.candidates)
        ? parsed.candidates
        : [];
      const first = candidatesList[0] as Record<string, unknown> | undefined;
      const content = first?.content as Record<string, unknown> | undefined;
      const parts = Array.isArray(content?.parts) ? content.parts : [];
      text = parts
        .map((part) =>
          part &&
          typeof part === 'object' &&
          typeof (part as Record<string, unknown>).text === 'string'
            ? ((part as Record<string, unknown>).text as string)
            : ''
        )
        .join('');
    } else {
      const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
      const first = choices[0] as Record<string, unknown> | undefined;
      const message = first?.message as Record<string, unknown> | undefined;
      if (typeof message?.content === 'string') {
        text = message.content;
      }
    }

    if (!text.trim()) {
      throw new ProviderRequestError(
        'Model returned an empty response.',
        'unknown',
        response.status
      );
    }

    return text;
  } catch (err) {
    if (err instanceof ProviderRequestError) {
      throw err;
    }
    if (isTimeoutError(err)) {
      throw new ProviderRequestError(
        'Provider request timed out after 45 seconds.',
        'timeout',
        null
      );
    }
    const rawMsg =
      err instanceof Error ? err.message : 'Network error reaching provider.';
    throw new ProviderRequestError(
      redactSecret(rawMsg, apiKey),
      'network',
      null
    );
  } finally {
    clearTimeout(timeout);
  }
}

