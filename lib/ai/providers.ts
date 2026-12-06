import type { ModelErrorType, ProviderId } from '@/types/database';

export interface ProviderMetadata {
  id: ProviderId;
  name: string;
  shortName: string;
  sharedQuota: boolean;
  quotaBadge: string;
  requiresBaseUrl: boolean;
  defaultBaseUrl: string;
  placeholderKey: string;
  defaultModels: string[];
}

export const PROVIDERS: Record<ProviderId, ProviderMetadata> = {
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    shortName: 'Gemini',
    sharedQuota: true,
    quotaBadge: 'Shared quota, add multiple freely',
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    placeholderKey: 'AIzaSy...',
    defaultModels: [
      'gemini-2.5-flash',
      'gemini-2.5-pro',
      'gemini-2.0-flash',
      'gemini-1.5-pro',
      'gemini-1.5-flash',
    ],
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    shortName: 'OpenRouter',
    sharedQuota: true,
    quotaBadge: 'Shared quota, add multiple freely',
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    placeholderKey: 'sk-or-v1-...',
    defaultModels: [
      'anthropic/claude-sonnet-4',
      'openai/gpt-4o',
      'google/gemini-2.5-flash',
      'deepseek/deepseek-chat-v3-0324',
      'meta-llama/llama-3.3-70b-instruct',
    ],
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    shortName: 'OpenAI',
    sharedQuota: false,
    quotaBadge: 'Per-model rate limits — test individually',
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://api.openai.com/v1',
    placeholderKey: 'sk-proj-...',
    defaultModels: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'o3-mini'],
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic',
    shortName: 'Anthropic',
    sharedQuota: false,
    quotaBadge: 'Per-model rate limits — test individually',
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    placeholderKey: 'sk-ant-...',
    defaultModels: [
      'claude-sonnet-4-20250514',
      'claude-3-7-sonnet-20250219',
      'claude-3-5-haiku-20241022',
    ],
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    shortName: 'DeepSeek',
    sharedQuota: false,
    quotaBadge: 'Per-model access — test individually',
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    placeholderKey: 'sk-...',
    defaultModels: ['deepseek-chat', 'deepseek-reasoner'],
  },
  groq: {
    id: 'groq',
    name: 'Groq',
    shortName: 'Groq',
    sharedQuota: false,
    quotaBadge: 'Per-model token limits — test individually',
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    placeholderKey: 'gsk_...',
    defaultModels: [
      'llama-3.3-70b-versatile',
      'llama-3.1-8b-instant',
      'mixtral-8x7b-32768',
    ],
  },
  mistral: {
    id: 'mistral',
    name: 'Mistral',
    shortName: 'Mistral',
    sharedQuota: false,
    quotaBadge: 'Per-model access — test individually',
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    placeholderKey: 'mistral-...',
    defaultModels: ['mistral-large-latest', 'mistral-small-latest', 'codestral-latest'],
  },
  custom: {
    id: 'custom',
    name: 'Custom (OpenAI-Compatible)',
    shortName: 'Custom',
    sharedQuota: false,
    quotaBadge: 'Custom endpoint — test each model',
    requiresBaseUrl: true,
    defaultBaseUrl: 'https://api.example.com/v1',
    placeholderKey: 'sk-...',
    defaultModels: ['gpt-4o-mini'],
  },
};

export const PROVIDER_LIST: ProviderMetadata[] = Object.values(PROVIDERS);

export const DEFAULT_PROVIDER_PRIORITY: ProviderId[] = [
  'gemini',
  'openrouter',
  'openai',
  'anthropic',
  'deepseek',
  'groq',
  'mistral',
  'custom',
];

export const ERROR_TYPE_LABELS: Record<ModelErrorType, string> = {
  auth_error: 'Auth error',
  quota_exceeded: 'Quota exceeded',
  rate_limit: 'Rate limit',
  model_not_found: 'Model not found',
  server_error: 'Server error',
  network_error: 'Network error',
};
