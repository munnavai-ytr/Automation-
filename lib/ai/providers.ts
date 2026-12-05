import type { Provider } from "@/types/database";

/**
 * Static catalog of known models per provider, used to populate the model
 * picker in the UI. This is a starting list — providers add models often,
 * so the "custom model id" input in the UI lets users type any id directly.
 */
export const PROVIDER_MODELS: Record<Provider, string[]> = {
  gemini: [
    "gemini-2.0-flash",
    "gemini-2.0-flash-lite",
    "gemini-1.5-pro",
    "gemini-1.5-flash",
    "gemini-1.5-flash-8b",
  ],
  openrouter: [
    "openai/gpt-4o",
    "openai/gpt-4o-mini",
    "anthropic/claude-3.5-sonnet",
    "google/gemini-2.0-flash-exp:free",
    "meta-llama/llama-3.1-70b-instruct",
    "deepseek/deepseek-chat",
  ],
  deepseek: ["deepseek-chat", "deepseek-reasoner"],
  openai: ["gpt-4o", "gpt-4o-mini", "gpt-4-turbo", "o1-mini"],
  anthropic: [
    "claude-sonnet-5",
    "claude-opus-4-5",
    "claude-haiku-4-5",
  ],
  groq: ["llama-3.3-70b-versatile", "mixtral-8x7b-32768", "gemma2-9b-it"],
  mistral: ["mistral-large-latest", "mistral-small-latest", "open-mixtral-8x22b"],
  custom: [],
};

export const PROVIDER_LABELS: Record<Provider, string> = {
  gemini: "Google Gemini",
  openrouter: "OpenRouter",
  deepseek: "DeepSeek",
  openai: "OpenAI",
  anthropic: "Anthropic",
  groq: "Groq",
  mistral: "Mistral",
  custom: "Custom (OpenAI-compatible)",
};

/**
 * Providers where a single API key's quota is shared across ALL of that
 * provider's models (e.g. Gemini: one key, one quota pool across
 * gemini-1.5-pro / flash / etc). For these, adding multiple models under
 * ONE key is safe and expected without extra verification — they all draw
 * from the same per-key quota.
 *
 * Providers NOT in this list may have separate quotas/billing per model
 * (or we simply haven't verified the sharing behavior), so the UI should
 * still allow adding multiple models but will recommend testing each one
 * individually rather than assuming shared quota.
 */
export const SHARED_QUOTA_PROVIDERS: Provider[] = ["gemini", "openrouter"];

export interface TestResult {
  ok: boolean;
  error?: string;
  errorCode?: string;
  latencyMs?: number;
}

export interface ChatResult {
  content: string;
  raw?: unknown;
}

export interface ProviderAdapter {
  /** Sends a single lightweight request to confirm the key+model works. */
  testKey(apiKey: string, model: string): Promise<TestResult>;
  /** Sends a real chat completion request. */
  chat(
    apiKey: string,
    model: string,
    messages: { role: string; content: string }[]
  ): Promise<ChatResult>;
}

function classifyHttpError(status: number, bodyText: string): { error: string; code: string } {
  if (status === 401 || status === 403) {
    return { error: "Invalid or unauthorized API key", code: "AUTH_ERROR" };
  }
  if (status === 429) {
    return { error: "Rate limit or quota exceeded", code: "QUOTA_EXCEEDED" };
  }
  if (status === 404) {
    return { error: "Model not found for this provider/key", code: "MODEL_NOT_FOUND" };
  }
  if (status >= 500) {
    return { error: "Provider server error, try again later", code: "SERVER_ERROR" };
  }
  return { error: bodyText.slice(0, 200) || `HTTP ${status}`, code: "UNKNOWN_ERROR" };
}

const geminiAdapter: ProviderAdapter = {
  async testKey(apiKey, model) {
    const start = Date.now();
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: "ping" }] }],
            generationConfig: { maxOutputTokens: 1 },
          }),
        }
      );
      const latencyMs = Date.now() - start;
      if (!res.ok) {
        const text = await res.text();
        const { error, code } = classifyHttpError(res.status, text);
        return { ok: false, error, errorCode: code, latencyMs };
      }
      return { ok: true, latencyMs };
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error ? e.message : "Network error",
        errorCode: "NETWORK_ERROR",
      };
    }
  },
  async chat(apiKey, model, messages) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: messages.map((m) => ({
            role: m.role === "assistant" ? "model" : "user",
            parts: [{ text: m.content }],
          })),
        }),
      }
    );
    if (!res.ok) {
      const text = await res.text();
      const { error, code } = classifyHttpError(res.status, text);
      const err = new Error(error) as Error & { code?: string };
      err.code = code;
      throw err;
    }
    const data = await res.json();
    const content =
      data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text).join("") ??
      "";
    return { content, raw: data };
  },
};

const openAiCompatibleAdapter = (baseUrl: string): ProviderAdapter => ({
  async testKey(apiKey, model) {
    const start = Date.now();
    try {
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: "ping" }],
          max_tokens: 1,
        }),
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) {
        const text = await res.text();
        const { error, code } = classifyHttpError(res.status, text);
        return { ok: false, error, errorCode: code, latencyMs };
      }
      return { ok: true, latencyMs };
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error ? e.message : "Network error",
        errorCode: "NETWORK_ERROR",
      };
    }
  },
  async chat(apiKey, model, messages) {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, messages }),
    });
    if (!res.ok) {
      const text = await res.text();
      const { error, code } = classifyHttpError(res.status, text);
      const err = new Error(error) as Error & { code?: string };
      err.code = code;
      throw err;
    }
    const data = await res.json();
    return { content: data?.choices?.[0]?.message?.content ?? "", raw: data };
  },
});

const anthropicAdapter: ProviderAdapter = {
  async testKey(apiKey, model) {
    const start = Date.now();
    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: 1,
          messages: [{ role: "user", content: "ping" }],
        }),
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) {
        const text = await res.text();
        const { error, code } = classifyHttpError(res.status, text);
        return { ok: false, error, errorCode: code, latencyMs };
      }
      return { ok: true, latencyMs };
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error ? e.message : "Network error",
        errorCode: "NETWORK_ERROR",
      };
    }
  },
  async chat(apiKey, model, messages) {
    // Anthropic's Messages API takes "system" separately from the
    // user/assistant turn list.
    const systemMessages = messages.filter((m) => m.role === "system");
    const turnMessages = messages.filter((m) => m.role !== "system");

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        ...(systemMessages.length
          ? { system: systemMessages.map((m) => m.content).join("\n\n") }
          : {}),
        messages: turnMessages.map((m) => ({
          role: m.role === "assistant" ? "assistant" : "user",
          content: m.content,
        })),
      }),
    });
    if (!res.ok) {
      const text = await res.text();
      const { error, code } = classifyHttpError(res.status, text);
      const err = new Error(error) as Error & { code?: string };
      err.code = code;
      throw err;
    }
    const data = await res.json();
    const content =
      data?.content?.map((block: { text?: string }) => block.text ?? "").join("") ?? "";
    return { content, raw: data };
  },
};

export const PROVIDER_ADAPTERS: Record<Provider, ProviderAdapter> = {
  gemini: geminiAdapter,
  openrouter: openAiCompatibleAdapter("https://openrouter.ai/api/v1"),
  deepseek: openAiCompatibleAdapter("https://api.deepseek.com/v1"),
  openai: openAiCompatibleAdapter("https://api.openai.com/v1"),
  groq: openAiCompatibleAdapter("https://api.groq.com/openai/v1"),
  mistral: openAiCompatibleAdapter("https://api.mistral.ai/v1"),
  anthropic: anthropicAdapter,
  // "custom" (user-supplied OpenAI-compatible base URL) is deferred to a
  // future iteration - selecting it currently has no working base URL.
  custom: openAiCompatibleAdapter(""),
};
