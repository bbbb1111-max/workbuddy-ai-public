import type { ContextFile, CustomModelEntry, MemoryItem, TaskItem } from '../types';

export interface ContextWindowLimits {
  contextWindow: number;
  maxOutputTokens: number;
}

export interface LiveContextStats {
  contextWindow: number;
  maxOutputTokens: number;
  inputBudget: number;
  systemTokens: number;
  summaryTokens: number;
  historyTokens: number;
  draftTokens: number;
  filesTokens: number;
  totalInputTokens: number;
  usagePct: number;
  calibratedFromApi: boolean;
  lastApiPromptTokens: number;
  lastApiCompletionTokens: number;
  sessionTotalTokens: number;
  compactedCount: number;
  activeHistoryCount: number;
  hasSummary: boolean;
  canCompact: boolean;
}

export const CONTEXT_WINDOW_PRESETS: Array<{ value: number; label: string }> = [
  { value: 8192, label: '8K (8,192)' },
  { value: 16384, label: '16K (16,384)' },
  { value: 32768, label: '32K (32,768)' },
  { value: 65536, label: '64K (65,536)' },
  { value: 128000, label: '128K (128,000)' },
  { value: 200000, label: '200K (200,000)' },
  { value: 300000, label: '300K (300,000)' },
  { value: 600000, label: '600K (600,000)' },
  { value: 1000000, label: '1M (1,000,000)' },
];

export const QUICK_CONTEXT_WINDOW_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 32768, label: '32K' },
  { value: 65536, label: '64K' },
  { value: 128000, label: '128K' },
  { value: 300000, label: '300K' },
  { value: 600000, label: '600K' },
  { value: 1000000, label: '1M' },
];

export function formatWindowLabel(tokens: number): string {
  if (tokens >= 1000000) return `${Math.round(tokens / 1000000)}M`;
  if (tokens === 65536) return '64K';
  if (tokens === 32768) return '32K';
  if (tokens === 16384) return '16K';
  if (tokens === 8192) return '8K';
  if (tokens >= 1000) return `${Math.round(tokens / 1000)}K`;
  return String(tokens);
}

export const MAX_OUTPUT_PRESETS: Array<{ value: number; label: string }> = [
  { value: 0, label: '跟随接口默认（不强行截断）' },
  { value: 4096, label: '4,096' },
  { value: 8192, label: '8,192' },
  { value: 16384, label: '16,384' },
  { value: 32768, label: '32,768（思考模型推荐）' },
  { value: 65536, label: '65,536' },
];

export function inferModelContextLimits(modelId?: string, vendorId?: string): ContextWindowLimits {
  const s = `${vendorId || ''} ${modelId || ''}`.toLowerCase();
  if (/gemini-2|gemini-1\.5|gemini-2\.5/.test(s)) {
    return { contextWindow: 1000000, maxOutputTokens: 32768 };
  }
  if (/claude/.test(s)) {
    return { contextWindow: 200000, maxOutputTokens: 16384 };
  }
  if (/gpt-4\.1|gpt-4o|o1|o3|o4/.test(s)) {
    return { contextWindow: 128000, maxOutputTokens: 32768 };
  }
  if (/deepseek|qwen|qwq|doubao|glm-4|glm-5|minimax|kimi|moonshot/.test(s)) {
    return { contextWindow: 128000, maxOutputTokens: 32768 };
  }
  if (/hunyuan/.test(s)) {
    return { contextWindow: 128000, maxOutputTokens: 16384 };
  }
  if (/ollama|lmstudio|llama|mistral|gemma|phi/.test(s)) {
    return { contextWindow: 32768, maxOutputTokens: 8192 };
  }
  return { contextWindow: 65536, maxOutputTokens: 16384 };
}

export function estimateTokens(text: string | undefined | null): number {
  if (!text) return 0;
  let cjk = 0;
  let symbols = 0;
  let ascii = 0;

  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjk++;
    } else if (
      (code >= 48 && code <= 57) ||
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) ||
      code === 32
    ) {
      ascii++;
    } else {
      symbols++;
    }
  }

  return Math.max(1, Math.ceil(cjk * 0.72 + ascii * 0.27 + symbols * 0.55));
}

export function formatTokenShort(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 10000) return `${(n / 1000).toFixed(1)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(2)}k`;
  return String(Math.max(0, Math.round(n)));
}

export function computeLiveContextStats(params: {
  task: TaskItem;
  model: CustomModelEntry | null;
  memories: MemoryItem[];
  customSystemPrompt?: string;
  toolsEnabled: boolean;
  draftText: string;
  contextFiles: ContextFile[];
}): LiveContextStats {
  const { task, model, memories, customSystemPrompt, toolsEnabled, draftText, contextFiles } = params;
  const fallback = inferModelContextLimits(model?.modelId, model?.vendorId);
  const contextWindow = model?.contextWindow && model.contextWindow >= 2048
    ? model.contextWindow
    : fallback.contextWindow;
  const maxOutputTokens =
    typeof model?.maxOutputTokens === 'number'
      ? model.maxOutputTokens === 0
        ? Math.min(16384, Math.floor(contextWindow * 0.25))
        : model.maxOutputTokens >= 256
        ? model.maxOutputTokens
        : fallback.maxOutputTokens
      : fallback.maxOutputTokens;

  const inputBudget = Math.max(1024, contextWindow - maxOutputTokens);

  const memoryChars = memories
    .filter((m) => m.enabled)
    .map((m) => `- (${m.category}) ${m.content}`)
    .join('\n');

  const baseSystemTokens =
    95 +
    estimateTokens(memoryChars) +
    estimateTokens(customSystemPrompt || '') +
    (toolsEnabled ? 680 : 0);

  const summaryTokens = task.contextSummary ? estimateTokens(task.contextSummary) + 24 : 0;

  const compactedBefore = task.compactedBeforeTs || 0;
  const activeMessages = task.messages.filter(
    (m) => m.createdAt > compactedBefore && Boolean(m.content)
  );

  // Notice: thinking/reasoning_content is NOT sent in subsequent prompt turns
  const estimatedHistoryTokens = activeMessages.reduce(
    (sum, m) => sum + 4 + estimateTokens(m.content),
    0
  );

  // Find latest assistant message with real API promptTokens calibration
  let lastApiPromptTokens = 0;
  let lastApiCompletionTokens = 0;
  let lastApiIdx = -1;
  let sessionTotalTokens = 0;

  task.messages.forEach((m, idx) => {
    if (m.totalTokens) sessionTotalTokens += m.totalTokens;
    if (m.role === 'assistant' && m.promptTokens && m.promptTokens > 0) {
      lastApiPromptTokens = m.promptTokens;
      lastApiCompletionTokens = m.completionTokens || 0;
      lastApiIdx = idx;
    }
  });

  const draftTokens = draftText.trim() ? estimateTokens(draftText) + 4 : 0;
  const filesTokens = contextFiles.reduce(
    (sum, f) => sum + estimateTokens(f.content) + 20,
    0
  );

  // If the last message already had real API promptTokens and no compaction happened after it,
  // calibrate next-turn context using: lastApiPromptTokens + lastAssistantReply + any messages since then
  let totalInputTokens = baseSystemTokens + summaryTokens + estimatedHistoryTokens + draftTokens + filesTokens;
  let calibratedFromApi = false;

  if (lastApiIdx >= 0 && lastApiIdx === task.messages.length - 1) {
    const lastMsg = task.messages[lastApiIdx];
    const hasOneOffTools = Array.isArray(lastMsg.toolCalls) && lastMsg.toolCalls.length > 0;
    if (lastMsg.createdAt > compactedBefore && !hasOneOffTools) {
      const replyIntoNextContext = estimateTokens(lastMsg.content) + 4;
      totalInputTokens = Math.max(
        baseSystemTokens + summaryTokens + draftTokens + filesTokens,
        lastApiPromptTokens + replyIntoNextContext + draftTokens + filesTokens
      );
      calibratedFromApi = true;
    }
  }

  const usagePct = Math.min(100, Math.round((totalInputTokens / inputBudget) * 100));

  return {
    contextWindow,
    maxOutputTokens,
    inputBudget,
    systemTokens: baseSystemTokens,
    summaryTokens,
    historyTokens: estimatedHistoryTokens,
    draftTokens,
    filesTokens,
    totalInputTokens,
    usagePct,
    calibratedFromApi,
    lastApiPromptTokens,
    lastApiCompletionTokens,
    sessionTotalTokens,
    compactedCount: task.compactedCount || 0,
    activeHistoryCount: activeMessages.length,
    hasSummary: Boolean(task.contextSummary),
    canCompact: activeMessages.length >= 4,
  };
}
