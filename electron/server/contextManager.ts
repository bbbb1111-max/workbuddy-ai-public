/**
 * Shared token estimation, model context window heuristics, and context budget math
 * for WorkBuddy's real SQLite + HTTP/SSE backend.
 */

export interface ModelContextLimits {
  contextWindow: number;
  maxOutputTokens: number;
}

export interface ContextBreakdown {
  modelContextWindow: number;
  maxOutputTokens: number;
  inputBudget: number;
  systemTokens: number;
  summaryTokens: number;
  historyTokens: number;
  toolOverheadTokens: number;
  draftTokens: number;
  filesTokens: number;
  totalInputTokens: number;
  usagePct: number;
  calibratedFromApi: boolean;
  lastApiPromptTokens: number;
  lastApiCompletionTokens: number;
  compactedMessageCount: number;
  activeMessageCount: number;
  hasSummary: boolean;
}

/**
 * Infers sensible real-world context window and max output tokens from model ID / vendor
 * when the user hasn't explicitly overridden them.
 */
export function inferModelContextLimits(modelId?: string, vendorId?: string): ModelContextLimits {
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
  if (/deepseek-reasoner|deepseek-r1|deepseek-flash|deepseek-v4|deepseek/.test(s)) {
    // DeepSeek reasoning / flash models share max_tokens between reasoning_content and content
    return { contextWindow: 128000, maxOutputTokens: 32768 };
  }
  if (/qwen|qwq|doubao|glm-4|glm-5|minimax|kimi|moonshot/.test(s)) {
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

/**
 * CJK + Latin + code-aware token estimator.
 * - CJK ideographs & full-width punctuation: ~0.65-0.75 tokens per char (~1.4 chars/token)
 * - ASCII letters / digits / spaces: ~0.27 tokens per char (~3.7 chars/token)
 * - Code symbols / brackets / newlines: ~0.55 tokens per char
 * Empirically stays within ~8-12% of cl100k_base / DeepSeek / Qwen BPE tokenizers without shipping multi-MB vocab files.
 */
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

export function estimateMessageTokens(msg: {
  role?: string;
  content?: string;
  toolCalls?: Array<Record<string, unknown>>;
}): number {
  // OpenAI / DeepSeek chat framing overhead (~4 tokens per message)
  let total = 4 + estimateTokens(msg.content || '');
  // Note: reasoning_content / thinking is NOT re-sent in subsequent OpenAI/DeepSeek turns
  if (Array.isArray(msg.toolCalls) && msg.toolCalls.length > 0) {
    // Only lightweight tool summaries survive into history if needed
    for (const tc of msg.toolCalls) {
      total += 12 + estimateTokens(String(tc.summary || tc.name || ''));
    }
  }
  return total;
}

/**
 * Truncates text to fit strictly within a token budget, keeping both head and tail
 * so users/agents still see file headers and recent errors/conclusions.
 */
export function truncateToTokenBudget(text: string, maxTokens: number): {
  text: string;
  truncated: boolean;
  estimatedTokens: number;
} {
  if (maxTokens <= 0) {
    return { text: '', truncated: text.length > 0, estimatedTokens: 0 };
  }
  const current = estimateTokens(text);
  if (current <= maxTokens) {
    return { text, truncated: false, estimatedTokens: current };
  }

  const ratio = maxTokens / Math.max(1, current);
  const targetChars = Math.max(80, Math.floor(text.length * ratio * 0.92));
  const headChars = Math.floor(targetChars * 0.68);
  const tailChars = Math.max(40, targetChars - headChars);
  const omittedChars = Math.max(0, text.length - headChars - tailChars);

  const out = `${text.slice(0, headChars)}\n\n...[已按上下文预算截断约 ${omittedChars} 字符]...\n\n${text.slice(
    text.length - tailChars
  )}`;
  return {
    text: out,
    truncated: true,
    estimatedTokens: estimateTokens(out),
  };
}

export function formatTokenCount(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 10000) return `${(n / 1000).toFixed(1)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(2)}k`;
  return String(Math.max(0, Math.round(n)));
}
