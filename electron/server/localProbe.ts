import type { DbModelConfig } from './db';
import { inferModelContextLimits } from './contextManager';

export interface LocalProbeReport {
  ollamaDetected: boolean;
  lmStudioDetected: boolean;
  envKeysDetected: string[];
  discoveredModels: DbModelConfig[];
}

async function fetchWithTimeout(url: string, timeoutMs = 1800): Promise<Response | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    return res;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function probeLocalModelBackends(): Promise<LocalProbeReport> {
  const discoveredModels: DbModelConfig[] = [];
  const envKeysDetected: string[] = [];
  let ollamaDetected = false;
  let lmStudioDetected = false;
  const now = Date.now();

  // 1. Probe local Ollama (http://127.0.0.1:11434/api/tags)
  const ollamaRes = await fetchWithTimeout('http://127.0.0.1:11434/api/tags', 1600);
  if (ollamaRes && ollamaRes.ok) {
    ollamaDetected = true;
    try {
      const json = (await ollamaRes.json()) as {
        models?: Array<{ name?: string; model?: string }>;
      };
      for (const m of json.models || []) {
        const name = (m.name || m.model || '').trim();
        if (!name) continue;
        const limits = inferModelContextLimits(name, 'ollama');
        discoveredModels.push({
          id: `ollama-${name.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
          modelId: name,
          displayName: name,
          vendorId: 'ollama',
          vendorName: 'Ollama 本地',
          baseUrl: 'http://127.0.0.1:11434/v1',
          apiKey: '',
          apiFormat: 'openai',
          supportsThinking: /r1|qwq|qwen3|think|deepseek/i.test(name),
          supportsTools: true,
          contextWindow: limits.contextWindow,
          maxOutputTokens: limits.maxOutputTokens,
          source: 'ollama',
          createdAt: now,
        });
      }
    } catch {
      // ignore parse error
    }
  }

  // 2. Probe local LM Studio (http://127.0.0.1:1234/v1/models)
  const lmsRes = await fetchWithTimeout('http://127.0.0.1:1234/v1/models', 1500);
  if (lmsRes && lmsRes.ok) {
    lmStudioDetected = true;
    try {
      const json = (await lmsRes.json()) as { data?: Array<{ id?: string }> };
      for (const m of json.data || []) {
        const id = (m.id || '').trim();
        if (!id) continue;
        const limits = inferModelContextLimits(id, 'lmstudio');
        discoveredModels.push({
          id: `lmstudio-${id.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
          modelId: id,
          displayName: id,
          vendorId: 'lmstudio',
          vendorName: 'LM Studio',
          baseUrl: 'http://127.0.0.1:1234/v1',
          apiKey: 'lm-studio',
          apiFormat: 'openai',
          supportsThinking: /r1|qwq|qwen3|think|deepseek/i.test(id),
          supportsTools: true,
          contextWindow: limits.contextWindow,
          maxOutputTokens: limits.maxOutputTokens,
          source: 'lmstudio',
          createdAt: now,
        });
      }
    } catch {
      // ignore
    }
  }

  // 3. Probe OS Environment Variables
  const envProviders: Array<{
    envVar: string;
    vendorId: string;
    vendorName: string;
    baseUrl: string;
    apiFormat: 'openai' | 'anthropic';
    models: Array<{ id: string; name: string; thinking: boolean }>;
  }> = [
    {
      envVar: 'DEEPSEEK_API_KEY',
      vendorId: 'deepseek',
      vendorName: 'DeepSeek',
      baseUrl: process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1',
      apiFormat: 'openai',
      models: [
        { id: 'deepseek-reasoner', name: 'DeepSeek-R1', thinking: true },
        { id: 'deepseek-chat', name: 'DeepSeek-V3', thinking: false },
      ],
    },
    {
      envVar: 'OPENAI_API_KEY',
      vendorId: 'openai',
      vendorName: 'OpenAI',
      baseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
      apiFormat: 'openai',
      models: [
        { id: 'gpt-4.1', name: 'GPT-4.1', thinking: false },
        { id: 'gpt-4o', name: 'GPT-4o', thinking: false },
      ],
    },
    {
      envVar: 'ANTHROPIC_API_KEY',
      vendorId: 'anthropic',
      vendorName: 'Anthropic',
      baseUrl: process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com/v1',
      apiFormat: 'anthropic',
      models: [{ id: 'claude-sonnet-4-20250514', name: 'Claude Sonnet 4', thinking: true }],
    },
    {
      envVar: 'DASHSCOPE_API_KEY',
      vendorId: 'qwen',
      vendorName: '通义千问',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      apiFormat: 'openai',
      models: [
        { id: 'qwen-plus', name: 'Qwen-Plus', thinking: true },
        { id: 'qwq-plus', name: 'QwQ-Plus', thinking: true },
      ],
    },
  ];

  for (const ep of envProviders) {
    const key = process.env[ep.envVar]?.trim();
    if (key) {
      envKeysDetected.push(ep.envVar);
      for (const m of ep.models) {
        const limits = inferModelContextLimits(m.id, ep.vendorId);
        discoveredModels.push({
          id: `env-${ep.vendorId}-${m.id}`,
          modelId: m.id,
          displayName: m.name,
          vendorId: ep.vendorId,
          vendorName: `${ep.vendorName} (Env)`,
          baseUrl: ep.baseUrl,
          apiKey: key,
          apiFormat: ep.apiFormat,
          supportsThinking: m.thinking,
          supportsTools: true,
          contextWindow: limits.contextWindow,
          maxOutputTokens: limits.maxOutputTokens,
          source: 'env',
          createdAt: now,
        });
      }
    }
  }

  return {
    ollamaDetected,
    lmStudioDetected,
    envKeysDetected,
    discoveredModels,
  };
}
