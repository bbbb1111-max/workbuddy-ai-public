import * as fs from 'fs';
import * as path from 'path';
import {
  executeLocalTool,
  getActiveBuiltinTools,
  getConnectorForTool,
  isMutatingTool,
  rejectPendingApprovalsForRequest,
  summarizeToolCall,
  waitForUserApproval,
  type AgentMode,
  type AgentToolCallEvent,
  type OpenAIToolDefinition,
  type PermissionMode,
} from '../agentTools';
import {
  estimateMessageTokens,
  estimateTokens,
  inferModelContextLimits,
  truncateToTokenBudget,
} from './contextManager';
import type {
  DbArtifact,
  DbMemory,
  DbMessage,
  DbModelConfig,
  DbTask,
  DbTaskPlan,
  WorkBuddyDatabase,
} from './db';
import { searchKnowledgeBase } from './knowledgeBase';
import type { BackendLogger } from './logger';
import type { McpManager } from './mcpManager';
import {
  buildAvailableSkillsMetadataPrompt,
  loadAllSkills,
  readProjectMemory,
  resolveSkillContentForAgent,
} from './skillsManager';

export interface RuntimeStreamEvent {
  requestId: string;
  type:
    | 'started'
    | 'thinking'
    | 'content'
    | 'status'
    | 'tool_call'
    | 'plan_updated'
    | 'memory_saved'
    | 'artifact'
    | 'usage'
    | 'title_updated'
    | 'context_compacted'
    | 'done'
    | 'error';
  userMessageId?: string;
  assistantMessageId?: string;
  delta?: string;
  statusText?: string;
  toolCall?: AgentToolCallEvent;
  plan?: DbTaskPlan;
  memory?: DbMemory;
  artifact?: DbArtifact;
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
  title?: string;
  contextSummary?: string;
  compactedBeforeTs?: number;
  compactedCount?: number;
  savedTokens?: number;
  error?: string;
  errorCode?: string;
}

export interface ChatTurnInput {
  requestId: string;
  taskId: string;
  userText: string;
  modelRefId: string;
  auxiliaryModelRefId?: string;
  permissionMode: PermissionMode;
  agentMode?: AgentMode;
  /** Empty string '' means explicit "No Project" mode (never falls back to process.cwd()) */
  workspaceDir?: string;
  activeConnectors?: string[];
  /** Legacy flag fallback when activeConnectors is omitted */
  enableTools?: boolean;
  deepThinkingEnabled: boolean;
  thinkingIntensity?: 'off' | 'low' | 'high' | 'max';
  autoExpandThinking: boolean;
  temperature: number;
  customSystemPrompt?: string;
  extraSystemPrompt?: string;
  skillCommand?: string;
  skillSystemPrompt?: string;
  contextFiles?: Array<{ name: string; path: string; content: string }>;
  /** True for unattended background scheduled jobs (disables interactive approval prompts) */
  backgroundJob?: boolean;
}

const activeControllers = new Map<string, AbortController>();

export function getHttpFetch(): typeof fetch {
  try {
    // Use Electron net.fetch inside Electron so session proxy settings apply automatically
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const electronMod = require('electron');
    if (electronMod?.net && typeof electronMod.net.fetch === 'function') {
      return electronMod.net.fetch.bind(electronMod.net) as unknown as typeof fetch;
    }
  } catch {
    // Standalone Node.js mode
  }
  return fetch;
}

export function abortRuntimeStream(requestId: string): boolean {
  rejectPendingApprovalsForRequest(requestId);
  const ctrl = activeControllers.get(requestId);
  if (ctrl) {
    ctrl.abort();
    activeControllers.delete(requestId);
    return true;
  }
  return false;
}

export function buildChatEndpoint(baseUrl: string, apiFormat: 'openai' | 'anthropic' = 'openai'): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (apiFormat === 'anthropic') {
    if (trimmed.endsWith('/messages')) return trimmed;
    return `${trimmed}/messages`;
  }
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  return `${trimmed}/chat/completions`;
}

export function buildModelsEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) {
    return trimmed.replace(/\/chat\/completions$/, '/models');
  }
  if (trimmed.endsWith('/messages')) {
    return trimmed.replace(/\/messages$/, '/models');
  }
  if (trimmed.endsWith('/models')) return trimmed;
  return `${trimmed}/models`;
}

export async function testProviderConnection(config: {
  baseUrl: string;
  apiKey: string;
  model: string;
  apiFormat?: 'openai' | 'anthropic';
}): Promise<{ ok: boolean; latencyMs?: number; message: string }> {
  const started = Date.now();
  const format = config.apiFormat === 'anthropic' ? 'anthropic' : 'openai';
  try {
    const endpoint = buildChatEndpoint(config.baseUrl, format);
    const doFetch = getHttpFetch();

    if (format === 'anthropic') {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'anthropic-version': '2023-06-01',
      };
      if (config.apiKey.trim()) headers['x-api-key'] = config.apiKey.trim();
      const res = await doFetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: config.model,
          max_tokens: 32,
          messages: [{ role: 'user', content: 'Hi' }],
        }),
      });
      const latencyMs = Date.now() - started;
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        return {
          ok: false,
          latencyMs,
          message: `HTTP ${res.status}: ${text.slice(0, 180) || res.statusText}`,
        };
      }
      return { ok: true, latencyMs, message: `Anthropic 接口连通（${latencyMs} ms）` };
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (config.apiKey.trim()) {
      headers['Authorization'] = `Bearer ${config.apiKey.trim()}`;
    }
    const isOSeries = /\b(o1|o3|o4|gpt-5)/i.test(config.model);
    const bodyObj: Record<string, unknown> = {
      model: config.model,
      messages: [{ role: 'user', content: 'Reply OK' }],
    };
    if (isOSeries) {
      bodyObj.max_completion_tokens = 64;
    } else {
      bodyObj.max_tokens = 32;
    }

    let res = await doFetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyObj),
    });

    // Fallback if a gateway rejects max_tokens / max_completion_tokens for test probe
    if (res.status === 400) {
      delete bodyObj.max_tokens;
      delete bodyObj.max_completion_tokens;
      res = await doFetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyObj),
      });
    }

    const latencyMs = Date.now() - started;
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return {
        ok: false,
        latencyMs,
        message: `HTTP ${res.status}: ${text.slice(0, 180) || res.statusText}`,
      };
    }
    return { ok: true, latencyMs, message: `连接成功（${latencyMs} ms）` };
  } catch (err: unknown) {
    return { ok: false, message: err instanceof Error ? err.message : '网络连接失败' };
  }
}

export async function discoverRemoteModels(config: {
  baseUrl: string;
  apiKey: string;
  apiFormat?: 'openai' | 'anthropic';
}): Promise<{ ok: boolean; models: string[]; message: string }> {
  try {
    const endpoint = buildModelsEndpoint(config.baseUrl);
    const headers: Record<string, string> = {};
    if (config.apiFormat === 'anthropic') {
      headers['anthropic-version'] = '2023-06-01';
      if (config.apiKey.trim()) headers['x-api-key'] = config.apiKey.trim();
    } else if (config.apiKey.trim()) {
      headers['Authorization'] = `Bearer ${config.apiKey.trim()}`;
    }
    const doFetch = getHttpFetch();
    const res = await doFetch(endpoint, { method: 'GET', headers });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return {
        ok: false,
        models: [],
        message: `拉取失败 (HTTP ${res.status}): ${text.slice(0, 140) || res.statusText}`,
      };
    }
    const json = (await res.json()) as {
      data?: Array<{ id?: string }>;
      models?: Array<{ id?: string; name?: string }>;
    };
    const ids = new Set<string>();
    if (Array.isArray(json.data)) {
      for (const item of json.data) if (item?.id) ids.add(item.id);
    } else if (Array.isArray(json.models)) {
      for (const item of json.models) if (item?.id || item?.name) ids.add(item.id || item.name!);
    }
    const list = Array.from(ids).sort();
    return { ok: true, models: list, message: `接口实测发现 ${list.length} 个可用模型` };
  } catch (err: unknown) {
    return { ok: false, models: [], message: err instanceof Error ? err.message : '请求失败' };
  }
}

function makeInitialTitle(userText: string): string {
  const cleaned = userText
    .replace(/\s+/g, ' ')
    .replace(/^(请帮我|帮我|请你|请|麻烦帮我|麻烦|能否帮我|可以帮我)\s*/, '')
    .trim();
  if (!cleaned) return '新对话任务';
  const firstClause = cleaned.split(/[，。！？?!；;\n]/)[0]?.trim() || cleaned;
  if (firstClause.length <= 18) return firstClause;
  return `${firstClause.slice(0, 17)}…`;
}

export async function runAuxiliaryCompletion(
  model: DbModelConfig | null,
  systemPrompt: string,
  userContent: string,
  maxTokens = 256,
  logger?: BackendLogger
): Promise<{
  ok: boolean;
  text: string;
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
  error?: string;
}> {
  if (!model || !model.baseUrl.trim()) {
    return { ok: false, text: '', error: '请先添加并配置一个真实可用的模型' };
  }
  try {
    const doFetch = getHttpFetch();

    // Anthropic Messages API path
    if (model.apiFormat === 'anthropic') {
      const endpoint = buildChatEndpoint(model.baseUrl, 'anthropic');
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'anthropic-version': '2023-06-01',
      };
      if (model.apiKey.trim()) headers['x-api-key'] = model.apiKey.trim();
      const res = await doFetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: model.modelId,
          system: systemPrompt,
          max_tokens: Math.max(maxTokens, 512),
          temperature: 0.3,
          messages: [{ role: 'user', content: userContent }],
        }),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return { ok: false, text: '', error: `HTTP ${res.status}: ${errBody.slice(0, 140)}` };
      }
      const data = (await res.json()) as {
        content?: Array<{ type?: string; text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      const text = (data.content || [])
        .filter((b) => b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('')
        .trim();
      const usage = data.usage
        ? {
            promptTokens: Number(data.usage.input_tokens || 0),
            completionTokens: Number(data.usage.output_tokens || 0),
            totalTokens: Number(data.usage.input_tokens || 0) + Number(data.usage.output_tokens || 0),
          }
        : undefined;
      return text ? { ok: true, text, usage } : { ok: false, text: '', usage, error: '模型返回为空' };
    }

    // OpenAI compatible path
    const endpoint = buildChatEndpoint(model.baseUrl, 'openai');
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (model.apiKey.trim()) headers['Authorization'] = `Bearer ${model.apiKey.trim()}`;

    const isThinkingCapable =
      model.supportsThinking ||
      /qwen|qwq|doubao|deepseek|glm|hunyuan|r1|reasoner|flash|o1|o3|o4|t1|z1/i.test(
        model.modelId + model.baseUrl
      );
    const initialMaxTokens = isThinkingCapable ? Math.max(maxTokens, 4096) : maxTokens;

    const executeOnce = async (tokenCap: number, withThinkingHints: boolean) => {
      const payload: Record<string, unknown> = {
        model: model.modelId,
        temperature: 0.3,
        max_tokens: tokenCap,
        messages: [
          {
            role: 'system',
            content: isThinkingCapable
              ? `${systemPrompt}\n请尽量精简内部思考，直接输出最终文本。`
              : systemPrompt,
          },
          { role: 'user', content: userContent },
        ],
      };
      if (withThinkingHints && isThinkingCapable) {
        payload.enable_thinking = false;
        payload.reasoning_effort = 'low';
      }

      let res = await doFetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      if (res.status === 400 && withThinkingHints) {
        delete payload.enable_thinking;
        delete payload.reasoning_effort;
        res = await doFetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });
      }
      return res;
    };

    const parseAuxJson = async (res: Response) => {
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return {
          ok: false as const,
          status: res.status,
          error: `HTTP ${res.status}: ${errBody.slice(0, 120) || res.statusText}`,
        };
      }
      const data = (await res.json()) as {
        choices?: Array<{
          finish_reason?: string;
          message?: { content?: string; reasoning_content?: string; reasoning?: string };
        }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      };
      const choice = data?.choices?.[0];
      const text = (choice?.message?.content || '')
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .trim();
      const reasoningLen =
        (choice?.message?.reasoning_content || choice?.message?.reasoning || '').length;
      const usage = data?.usage
        ? {
            promptTokens: Number(data.usage.prompt_tokens || 0),
            completionTokens: Number(data.usage.completion_tokens || 0),
            totalTokens:
              Number(data.usage.total_tokens || 0) ||
              Number(data.usage.prompt_tokens || 0) + Number(data.usage.completion_tokens || 0),
          }
        : undefined;
      return {
        ok: true as const,
        text,
        finishReason: choice?.finish_reason || null,
        reasoningLen,
        usage,
      };
    };

    let parsed = await parseAuxJson(await executeOnce(initialMaxTokens, true));
    if (!parsed.ok) {
      logger?.warn('aux', 'Auxiliary completion HTTP error', {
        model: model.modelId,
        error: parsed.error,
      });
      return { ok: false, text: '', error: parsed.error };
    }

    if (!parsed.text && parsed.finishReason === 'length' && initialMaxTokens < 8192) {
      logger?.warn('aux', 'Auxiliary reasoning hit length cap, retrying with 8192 tokens', {
        model: model.modelId,
        reasoningLen: parsed.reasoningLen,
      });
      parsed = await parseAuxJson(await executeOnce(8192, false));
      if (!parsed.ok) {
        return { ok: false, text: '', error: parsed.error };
      }
    }

    return parsed.text
      ? { ok: true, text: parsed.text, usage: parsed.usage }
      : {
          ok: false,
          text: '',
          usage: parsed.usage,
          error:
            parsed.finishReason === 'length'
              ? '辅助模型思考超限未吐出正文，请在设置中指定非思考模型或重试'
              : '模型返回为空',
        };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '请求异常';
    logger?.error('aux', 'Auxiliary completion failed', { model: model.modelId, error: msg });
    return { ok: false, text: '', error: msg };
  }
}

export interface CompactContextResult {
  ok: boolean;
  task: DbTask | null;
  compactedNow: number;
  beforeTokens: number;
  afterTokens: number;
  savedTokens: number;
  message: string;
}

export async function compactTaskContext(
  db: WorkBuddyDatabase,
  taskId: string,
  modelRefId?: string,
  keepRecentCount = 2
): Promise<CompactContextResult> {
  const task = db.getTask(taskId);
  if (!task) {
    return {
      ok: false,
      task: null,
      compactedNow: 0,
      beforeTokens: 0,
      afterTokens: 0,
      savedTokens: 0,
      message: '任务不存在',
    };
  }

  const prevBoundary = task.compactedBeforeTs || 0;
  const activeMessages = task.messages.filter(
    (m) => m.createdAt > prevBoundary && Boolean(m.content?.trim())
  );

  if (activeMessages.length < keepRecentCount + 2) {
    return {
      ok: false,
      task,
      compactedNow: 0,
      beforeTokens: 0,
      afterTokens: 0,
      savedTokens: 0,
      message: '当前活跃上下文轮次较少，暂无需压缩',
    };
  }

  const toCompact = activeMessages.slice(0, activeMessages.length - keepRecentCount);
  const beforeTokens =
    (task.contextSummary ? estimateTokens(task.contextSummary) : 0) +
    toCompact.reduce((sum, m) => sum + estimateMessageTokens(m), 0);

  const model =
    (modelRefId && modelRefId !== 'auto' ? db.getModelById(modelRefId) : null) ||
    db.listModels()[0] ||
    null;

  const transcriptBudget = Math.min(
    18000,
    Math.max(4000, Math.floor(((model?.contextWindow || 65536) - 2048) * 0.45))
  );
  const rawTranscript = [
    task.contextSummary ? `【此前已压缩摘要】\n${task.contextSummary}` : '',
    ...toCompact.map(
      (m) =>
        `[${m.role === 'user' ? '用户' : 'WorkBuddy'}]: ${
          truncateToTokenBudget(m.content, 1800).text
        }`
    ),
  ]
    .filter(Boolean)
    .join('\n\n');

  const safeTranscript = truncateToTokenBudget(rawTranscript, transcriptBudget).text;

  let summaryText = '';
  if (model) {
    const auxRes = await runAuxiliaryCompletion(
      model,
      '你是严谨的 AI Agent 上下文压缩器。请将给定早期对话历史压缩为高信息密度的结构化中文摘要，严格保留：1）用户的核心目标与约束；2）已确认的结论、代码决策、关键文件路径与命令结果；3）尚未完成的待办项。要求精简、客观、无寒暄，控制在 450~700 字以内。',
      safeTranscript,
      900
    );
    if (auxRes.ok && auxRes.text) {
      summaryText = auxRes.text;
      if (auxRes.usage && auxRes.usage.totalTokens > 0) {
        db.recordUsage({
          taskId,
          model: `${model.displayName} · ${model.vendorName} (压缩)`,
          ...auxRes.usage,
        });
      }
    }
  }

  if (!summaryText) {
    const bullets = toCompact.map((m) => {
      const who = m.role === 'user' ? '用户要求' : '助手结论';
      const cleaned = m.content.replace(/```[\s\S]*?```/g, '[代码块]').replace(/\s+/g, ' ').trim();
      return `- ${who}：${cleaned.slice(0, 140)}`;
    });
    summaryText = [
      task.contextSummary ? `${task.contextSummary}\n` : '',
      '早期对话要点汇总：',
      ...bullets.slice(-10),
    ]
      .filter(Boolean)
      .join('\n');
  }

  const newBoundary = toCompact[toCompact.length - 1].createdAt;
  const newCompactedCount = (task.compactedCount || 0) + toCompact.length;
  db.updateTask(taskId, {
    contextSummary: summaryText,
    compactedBeforeTs: newBoundary,
    compactedCount: newCompactedCount,
  });

  const afterTokens = estimateTokens(summaryText);
  const savedTokens = Math.max(0, beforeTokens - afterTokens);
  const updated = db.getTask(taskId);

  return {
    ok: true,
    task: updated,
    compactedNow: toCompact.length,
    beforeTokens,
    afterTokens,
    savedTokens,
    message: `已压缩 ${toCompact.length} 条早期消息，释放约 ${savedTokens.toLocaleString()} Tokens`,
  };
}

interface ParsedTurnResult {
  content: string;
  thinking: string;
  finishReason: string | null;
  toolCalls: Array<{ id: string; name: string; argumentsStr: string }>;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
}

async function consumeOpenAIStreamTurn(
  endpoint: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  requestId: string,
  signal: AbortSignal,
  emit: (event: RuntimeStreamEvent) => void
): Promise<ParsedTurnResult> {
  const doFetch = getHttpFetch();
  const response = await doFetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    const err = new Error(
      `API 请求失败 (${response.status}): ${errBody.slice(0, 280) || response.statusText}`
    ) as Error & { status?: number };
    err.status = response.status;
    throw err;
  }

  if (!response.body) {
    throw new Error('上游模型接口未返回流式响应体');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let insideThinkTag = false;
  let fullContent = '';
  let fullThinking = '';
  let finishReason: string | null = null;
  const usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  const toolMap = new Map<number, { id: string; name: string; argumentsStr: string }>();

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith('data:')) continue;
      const dataStr = trimmed.slice(5).trim();
      if (dataStr === '[DONE]') {
        return {
          content: fullContent,
          thinking: fullThinking,
          finishReason,
          toolCalls: Array.from(toolMap.values()),
          usage,
        };
      }

      try {
        const parsed = JSON.parse(dataStr);

        if (parsed?.usage) {
          usage.promptTokens = Number(parsed.usage.prompt_tokens || usage.promptTokens);
          usage.completionTokens = Number(parsed.usage.completion_tokens || usage.completionTokens);
          usage.totalTokens =
            Number(parsed.usage.total_tokens || 0) ||
            usage.promptTokens + usage.completionTokens;
        }

        const choice = parsed?.choices?.[0];
        if (typeof choice?.finish_reason === 'string' && choice.finish_reason) {
          finishReason = choice.finish_reason;
        }
        const delta = choice?.delta;
        if (!delta) continue;

        const reasoning = delta.reasoning_content ?? delta.reasoning;
        if (typeof reasoning === 'string' && reasoning.length > 0) {
          fullThinking += reasoning;
          emit({ requestId, type: 'thinking', delta: reasoning });
        }

        if (Array.isArray(delta.tool_calls)) {
          for (const tc of delta.tool_calls) {
            const idx = typeof tc.index === 'number' ? tc.index : 0;
            const current = toolMap.get(idx) || {
              id: tc.id || `call_${Date.now()}_${idx}`,
              name: '',
              argumentsStr: '',
            };
            if (tc.id) current.id = tc.id;
            if (tc.function?.name) current.name += tc.function.name;
            if (tc.function?.arguments) current.argumentsStr += tc.function.arguments;
            toolMap.set(idx, current);
          }
        }

        if (typeof delta.content === 'string' && delta.content.length > 0) {
          let chunk: string = delta.content;
          while (chunk.length > 0) {
            if (!insideThinkTag) {
              const startIdx = chunk.indexOf('<think>');
              if (startIdx === -1) {
                fullContent += chunk;
                emit({ requestId, type: 'content', delta: chunk });
                break;
              } else {
                if (startIdx > 0) {
                  const before = chunk.slice(0, startIdx);
                  fullContent += before;
                  emit({ requestId, type: 'content', delta: before });
                }
                insideThinkTag = true;
                chunk = chunk.slice(startIdx + 7);
              }
            } else {
              const endIdx = chunk.indexOf('</think>');
              if (endIdx === -1) {
                fullThinking += chunk;
                emit({ requestId, type: 'thinking', delta: chunk });
                break;
              } else {
                if (endIdx > 0) {
                  const seg = chunk.slice(0, endIdx);
                  fullThinking += seg;
                  emit({ requestId, type: 'thinking', delta: seg });
                }
                insideThinkTag = false;
                emit({ requestId, type: 'status', statusText: '思考完成，正在整理回答...' });
                chunk = chunk.slice(endIdx + 8);
              }
            }
          }
        }
      } catch {
        // ignore partial SSE JSON
      }
    }
  }

  return {
    content: fullContent,
    thinking: fullThinking,
    finishReason,
    toolCalls: Array.from(toolMap.values()),
    usage,
  };
}

/**
 * Native Anthropic Messages API SSE streaming adapter (supports extended thinking + tool_use).
 */
async function consumeAnthropicStreamTurn(
  endpoint: string,
  apiKey: string,
  modelId: string,
  systemText: string,
  openAiMessages: Array<Record<string, unknown>>,
  tools: OpenAIToolDefinition[] | null,
  maxTokens: number,
  temperature: number,
  enableThinking: boolean,
  thinkingIntensity: 'off' | 'low' | 'high' | 'max',
  requestId: string,
  signal: AbortSignal,
  emit: (event: RuntimeStreamEvent) => void
): Promise<ParsedTurnResult> {
  const anthMessages: Array<{ role: 'user' | 'assistant'; content: unknown }> = [];

  for (const m of openAiMessages) {
    if (m.role === 'system') continue;
    if (m.role === 'user') {
      anthMessages.push({ role: 'user', content: String(m.content || '') });
    } else if (m.role === 'assistant') {
      const blocks: Array<Record<string, unknown>> = [];
      if (typeof m.content === 'string' && m.content) {
        blocks.push({ type: 'text', text: m.content });
      }
      if (Array.isArray(m.tool_calls)) {
        for (const tc of m.tool_calls as Array<{ id: string; function: { name: string; arguments: string } }>) {
          let parsedInput: Record<string, unknown> = {};
          try {
            parsedInput = JSON.parse(tc.function?.arguments || '{}');
          } catch {
            parsedInput = {};
          }
          blocks.push({
            type: 'tool_use',
            id: tc.id,
            name: tc.function?.name,
            input: parsedInput,
          });
        }
      }
      anthMessages.push({
        role: 'assistant',
        content: blocks.length > 0 ? blocks : String(m.content || ''),
      });
    } else if (m.role === 'tool') {
      const toolResultBlock = {
        type: 'tool_result',
        tool_use_id: String(m.tool_call_id || ''),
        content: String(m.content || ''),
      };
      const prev = anthMessages[anthMessages.length - 1];
      if (prev && prev.role === 'user' && Array.isArray(prev.content)) {
        (prev.content as Array<unknown>).push(toolResultBlock);
      } else {
        anthMessages.push({ role: 'user', content: [toolResultBlock] });
      }
    }
  }

  const body: Record<string, unknown> = {
    model: modelId,
    system: systemText,
    messages: anthMessages,
    max_tokens: Math.max(1024, maxTokens),
    stream: true,
  };

  if (enableThinking && thinkingIntensity !== 'off') {
    const budget =
      thinkingIntensity === 'low' ? 2048 : thinkingIntensity === 'max' ? 12000 : 6000;
    const safeBudget = Math.min(budget, Math.max(1024, Number(body.max_tokens) - 512));
    if (Number(body.max_tokens) > safeBudget) {
      body.thinking = { type: 'enabled', budget_tokens: safeBudget };
    } else {
      body.temperature = temperature;
    }
  } else {
    body.temperature = temperature;
  }

  if (tools && tools.length > 0) {
    body.tools = tools.map((t) => ({
      name: t.function.name,
      description: t.function.description,
      input_schema: t.function.parameters || { type: 'object', properties: {} },
    }));
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'anthropic-version': '2023-06-01',
  };
  if (apiKey.trim()) headers['x-api-key'] = apiKey.trim();

  const doFetch = getHttpFetch();
  const response = await doFetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    const err = new Error(
      `Anthropic API 请求失败 (${response.status}): ${errBody.slice(0, 280) || response.statusText}`
    ) as Error & { status?: number };
    err.status = response.status;
    throw err;
  }
  if (!response.body) throw new Error('Anthropic 接口未返回流式响应体');

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullContent = '';
  let fullThinking = '';
  let finishReason: string | null = null;
  const usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  const toolBlocks = new Map<number, { id: string; name: string; argumentsStr: string }>();

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const dataStr = trimmed.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') continue;
      try {
        const ev = JSON.parse(dataStr);
        if (ev.type === 'message_start' && ev.message?.usage) {
          usage.promptTokens = Number(ev.message.usage.input_tokens || 0);
        } else if (ev.type === 'content_block_start' && ev.content_block?.type === 'tool_use') {
          const idx = Number(ev.index ?? 0);
          toolBlocks.set(idx, {
            id: String(ev.content_block.id || `call_${Date.now()}_${idx}`),
            name: String(ev.content_block.name || ''),
            argumentsStr: '',
          });
        } else if (ev.type === 'content_block_delta') {
          const idx = Number(ev.index ?? 0);
          const d = ev.delta;
          if (d?.type === 'thinking_delta' && typeof d.thinking === 'string') {
            fullThinking += d.thinking;
            emit({ requestId, type: 'thinking', delta: d.thinking });
          } else if (d?.type === 'text_delta' && typeof d.text === 'string') {
            fullContent += d.text;
            emit({ requestId, type: 'content', delta: d.text });
          } else if (d?.type === 'input_json_delta' && typeof d.partial_json === 'string') {
            const cur = toolBlocks.get(idx);
            if (cur) cur.argumentsStr += d.partial_json;
          }
        } else if (ev.type === 'message_delta') {
          if (ev.delta?.stop_reason) {
            finishReason =
              ev.delta.stop_reason === 'max_tokens' ? 'length' : String(ev.delta.stop_reason);
          }
          if (ev.usage?.output_tokens) {
            usage.completionTokens = Number(ev.usage.output_tokens);
            usage.totalTokens = usage.promptTokens + usage.completionTokens;
          }
        }
      } catch {
        // ignore partial JSON
      }
    }
  }

  return {
    content: fullContent,
    thinking: fullThinking,
    finishReason,
    toolCalls: Array.from(toolBlocks.values()),
    usage,
  };
}

/**
 * Extracts ALL complete HTML/SVG artifacts from markdown (supports multiple code blocks per response).
 */
function extractArtifactsFromMarkdown(
  markdown: string,
  taskTitle: string
): Array<{ title: string; language: 'html' | 'svg'; code: string }> {
  const results: Array<{ title: string; language: 'html' | 'svg'; code: string }> = [];
  const seen = new Set<string>();

  const regex = /```(html|svg)\s*\n([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  let index = 0;

  while ((match = regex.exec(markdown)) !== null) {
    const lang = match[1].toLowerCase() as 'html' | 'svg';
    const rawCode = (match[2] || '').trim();
    if (!rawCode || rawCode.length < 30) continue;
    if (seen.has(rawCode)) continue;
    seen.add(rawCode);
    index++;

    if (lang === 'html') {
      const titleMatch = rawCode.match(/<title>([^<]+)<\/title>/i);
      const base = (titleMatch?.[1] || `${taskTitle}${index > 1 ? `_${index}` : ''}`).trim().slice(0, 28);
      results.push({
        title: base.endsWith('.html') ? base : `${base}.html`,
        language: 'html',
        code: rawCode,
      });
    } else {
      const wrapped = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"/><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#111112;padding:24px;}svg{max-width:100%;height:auto;}</style></head><body>${rawCode}</body></html>`;
      const base = `${taskTitle.slice(0, 24)}${index > 1 ? `_${index}` : ''}`;
      results.push({
        title: `${base}.svg`,
        language: 'svg',
        code: wrapped,
      });
    }
  }

  return results;
}

export async function executeRealChatTurn(
  db: WorkBuddyDatabase,
  input: ChatTurnInput,
  emit: (event: RuntimeStreamEvent) => void,
  logger?: BackendLogger,
  mcpManager?: McpManager
): Promise<{ userMessage: DbMessage; assistantMessage: DbMessage }> {
  const controller = new AbortController();
  activeControllers.set(input.requestId, controller);
  const startedAt = Date.now();

  const existingTask = db.getTask(input.taskId) || db.createTask(input.userText.slice(0, 20));
  const isFirstTurn = existingTask.messages.length === 0 || existingTask.title === '新对话任务';

  const modelConfig =
    db.getModelById(input.modelRefId) || db.listModels()[0] || null;

  const taskGroup = existingTask.groupId ? db.getGroup(existingTask.groupId) : null;
  const rawWorkspace =
    typeof input.workspaceDir === 'string'
      ? input.workspaceDir.trim()
      : (typeof existingTask.workspaceDir === 'string'
          ? existingTask.workspaceDir.trim()
          : (taskGroup?.primaryFolder || '').trim());
  const effectiveWorkspace =
    rawWorkspace && fs.existsSync(rawWorkspace) ? rawWorkspace : '';
  const hasWorkspace = Boolean(effectiveWorkspace);
  const extraWorkspaceDirs: string[] =
    hasWorkspace && taskGroup
      ? taskGroup.folders.filter(
          (f) =>
            fs.existsSync(f) &&
            path.resolve(f).toLowerCase() !== path.resolve(effectiveWorkspace).toLowerCase()
        )
      : [];

  // Load enabled Agent Skills (3-layer progressive disclosure: metadata always-on + on-demand SKILL.md via load_skill)
  const enabledSkills = loadAllSkills(db, effectiveWorkspace).filter((s) => s.enabled);
  for (const sk of enabledSkills) {
    if (sk.dirPath && fs.existsSync(sk.dirPath) && !extraWorkspaceDirs.includes(sk.dirPath)) {
      extraWorkspaceDirs.push(sk.dirPath);
    }
  }

  const userMessage: DbMessage = {
    id: `msg-u-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    taskId: existingTask.id,
    role: 'user',
    content: input.userText,
    contextFiles: input.contextFiles?.map((f) => ({ name: f.name, path: f.path })),
    skillCommand: input.skillCommand,
    createdAt: Date.now(),
  };

  const assistantMessage: DbMessage = {
    id: `msg-a-${Date.now() + 1}-${Math.random().toString(36).slice(2, 5)}`,
    taskId: existingTask.id,
    role: 'assistant',
    content: '',
    thinking: '',
    thinkingExpanded: input.autoExpandThinking,
    statusText: modelConfig ? `正在连接 ${modelConfig.displayName}...` : '等待模型配置',
    durationSec: 1,
    model: modelConfig ? `${modelConfig.displayName} · ${modelConfig.vendorName}` : undefined,
    toolCalls: [],
    createdAt: Date.now() + 1,
  };

  const initialTitle = isFirstTurn ? makeInitialTitle(input.userText) : existingTask.title;
  db.upsertMessage(userMessage);
  db.upsertMessage(assistantMessage);
  db.updateTask(existingTask.id, {
    title: initialTitle,
    status: 'running',
    updatedAt: Date.now(),
  });

  // Immediately emit canonical DB message IDs so aborting mid-stream NEVER leaves orphan temp IDs!
  emit({
    requestId: input.requestId,
    type: 'started',
    userMessageId: userMessage.id,
    assistantMessageId: assistantMessage.id,
  });

  if (isFirstTurn) {
    emit({ requestId: input.requestId, type: 'title_updated', title: initialTitle });
  }

  if (!modelConfig) {
    const errMsg =
      '尚未接入任何真实大模型。请点击左下角「模型设置」添加 DeepSeek / OpenAI / Anthropic / 通义千问等 API Key，或在本地启动 Ollama 后点击「探测本地」。';
    assistantMessage.error = errMsg;
    assistantMessage.durationSec = 1;
    db.upsertMessage(assistantMessage);
    db.updateTask(existingTask.id, { status: 'done', updatedAt: Date.now() });
    emit({
      requestId: input.requestId,
      type: 'error',
      errorCode: 'NO_MODEL_CONFIGURED',
      error: errMsg,
    });
    activeControllers.delete(input.requestId);
    return { userMessage, assistantMessage };
  }

  try {
    // Resolve active connectors with backward compatibility for enableTools boolean
    const resolvedConnectors = Array.isArray(input.activeConnectors)
      ? input.activeConnectors.map((c) => (c === 'terminal-plan' ? 'terminal' : c))
      : input.enableTools === false
      ? ['artifact-preview']
      : ['filesystem', 'terminal', 'web', 'knowledge', 'artifact-preview'];

    // In "No Project" mode (no bound workspaceDir), omit workspace-dependent filesystem/terminal tools
    // while keeping web, knowledge, artifact-preview, core plan/memory, and MCP tools active.
    const effectiveConnectorsForTurn = hasWorkspace
      ? resolvedConnectors
      : resolvedConnectors.filter((c) => c !== 'filesystem' && c !== 'terminal');

    const effectiveAgentMode: AgentMode = input.agentMode === 'plan' ? 'plan' : 'goal';
    const effectivePermission: PermissionMode = input.backgroundJob
      ? input.permissionMode === 'full'
        ? 'full'
        : 'readonly'
      : input.permissionMode;

    // Assemble EXACT tools authorized by enabled connectors + enabled Skills + enabled MCP servers
    const modelSupportsTools = modelConfig.supportsTools !== false;
    const builtinTools = modelSupportsTools
      ? getActiveBuiltinTools(
          effectiveConnectorsForTurn,
          effectiveAgentMode,
          effectivePermission,
          enabledSkills.length > 0
        )
      : [];
    const mcpTools =
      modelSupportsTools && mcpManager
        ? await mcpManager.getActiveToolDefinitions(effectiveWorkspace)
        : [];
    const allActiveTools: OpenAIToolDefinition[] = [...builtinTools, ...mcpTools];

    const limits = inferModelContextLimits(modelConfig.modelId, modelConfig.vendorId);
    const contextWindow =
      modelConfig.contextWindow && modelConfig.contextWindow >= 2048
        ? modelConfig.contextWindow
        : limits.contextWindow;
    const unlimitedMaxOutput = modelConfig.maxOutputTokens === 0;
    const configuredMaxOutput = unlimitedMaxOutput
      ? Math.min(32768, Math.floor(contextWindow * 0.3))
      : modelConfig.maxOutputTokens && modelConfig.maxOutputTokens >= 256
      ? modelConfig.maxOutputTokens
      : limits.maxOutputTokens;
    const outputReserve = Math.min(configuredMaxOutput, Math.floor(contextWindow * 0.4));
    const toolSchemaReserve = allActiveTools.length > 0 ? Math.min(2600, allActiveTools.length * 140) : 0;
    const inputBudget = Math.max(2048, contextWindow - outputReserve - toolSchemaReserve);

    const resolvedIntensity: 'off' | 'low' | 'high' | 'max' =
      input.thinkingIntensity ?? (input.deepThinkingEnabled ? 'high' : 'off');
    const effectiveDeepThinking = resolvedIntensity !== 'off' && modelConfig.supportsThinking;

    logger?.info('chat', 'Turn started', {
      requestId: input.requestId,
      taskId: existingTask.id,
      model: modelConfig.modelId,
      apiFormat: modelConfig.apiFormat,
      agentMode: effectiveAgentMode,
      permissionMode: effectivePermission,
      connectors: resolvedConnectors,
      toolCount: allActiveTools.length,
      mcpToolCount: mcpTools.length,
      deepThinking: effectiveDeepThinking,
      thinkingIntensity: resolvedIntensity,
    });

    // Build structured system context: Base + Mode + Assistant Persona + Project Memory + Global Memory + User Prompt + Skill
    const enabledMemories = db.listMemories().filter((m) => m.enabled);
    const memoryBlock =
      enabledMemories.length > 0
        ? `【用户长期记忆】\n${enabledMemories.map((m) => `- (${m.category}) ${m.content}`).join('\n')}`
        : '';

    const projectMem = hasWorkspace ? readProjectMemory(effectiveWorkspace) : null;
    const projectMemBlock =
      projectMem && projectMem.exists && projectMem.content.trim()
        ? `【当前工作区项目记忆 (${projectMem.fileName})】\n${truncateToTokenBudget(projectMem.content, 1600).text}`
        : '';

    const assistantBlock = existingTask.assistantSystemPrompt?.trim()
      ? `【当前专属助理角色：${existingTask.assistantName || '专属助理'}】\n${existingTask.assistantSystemPrompt.trim()}`
      : '';

    const existingPlanBlock =
      existingTask.plan && existingTask.plan.steps.length > 0
        ? `【当前任务计划 (${existingTask.plan.status})】\n目标：${existingTask.plan.goal}\n${existingTask.plan.steps
            .map((s, idx) => `${idx + 1}. [${s.status}] ${s.title}${s.note ? ` — ${s.note}` : ''}`)
            .join('\n')}`
        : '';

    const intensityHint =
      resolvedIntensity === 'low'
        ? '思考强度（低）：保持推理简练，尽快输出清晰结果。'
        : resolvedIntensity === 'max'
        ? '思考强度（极致）：对复杂逻辑、边界条件与工程细节做充分推演后给出严谨方案。'
        : '';

    const agentModeHint =
      effectiveAgentMode === 'plan'
        ? '当前处于「计划模式 (Plan Mode)」：只允许调研与规划，严禁写文件或执行命令。请先通过只读工具查清事实，调用 `update_task_plan`（status="draft"）生成结构化步骤清单，并用清晰的中文说明方案、涉及文件与验收标准，等待用户点击「批准并执行」。'
        : '当前处于「目标模式 (Goal Mode)」：围绕用户最终目标自主拆解并连续推进（调研 → 实施 → 验证），遇到复杂多步任务可调用 `update_task_plan` 同步实时进度，直到交付经过验证的完整成果。';

    const skillsCatalogBlock = buildAvailableSkillsMetadataPrompt(enabledSkills);

    const baseSystemText = [
      [
        '你是 WorkBuddy，一位严谨、克制、以交付结果为导向的桌面端 AI Agent 工作台助手。默认使用中文回答。',
        taskGroup ? `当前任务所属分组：「${taskGroup.name}」` : '',
        hasWorkspace
          ? `主要工作区根目录：${effectiveWorkspace}`
          : '当前工作区状态：无项目模式（未绑定本地项目文件夹，已自动禁用本地文件与终端工具；若用户需要读写本地项目代码或运行命令，请提示其在输入栏左下角点击「无项目」切换或新建/打开项目文件夹）。',
        extraWorkspaceDirs.length > 0 && hasWorkspace
          ? `已授权附加目录（可直接传绝对路径读取）：\n${extraWorkspaceDirs
              .map((d) => `- ${d}`)
              .join('\n')}`
          : '',
        '工具与交付准则：',
        '1. 生成独立单文件 HTML/SVG 动画网页、纯写作或方案设计时，直接输出完整闭合的回答与 ```html 源码代码块（不要无故扫描工作区或写入临时脚本）。',
        '2. 需要排查、修改本地代码、整理文件、检索知识库、调用 MCP 连接器或查阅联网资料时，精准调用已授权工具，先查证事实再动手修改，改完尽量验证。',
        '3. 每次工具调用拿到所需信息后，务必输出清晰完整的最终中文交付结果。',
      ].join('\n'),
      agentModeHint,
      intensityHint,
      skillsCatalogBlock,
      assistantBlock,
      existingPlanBlock,
      projectMemBlock,
      memoryBlock,
      input.customSystemPrompt?.trim() || '',
      input.extraSystemPrompt?.trim() || '',
      input.skillSystemPrompt?.trim()
        ? `【用户显式指定调用的技能 SOP (${input.skillCommand || 'skill'})】\n${input.skillSystemPrompt.trim()}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const systemTokens = estimateTokens(baseSystemText) + 16;

    // Token-budgeted mounting for attached @contextFiles
    let finalUserPrompt = input.userText;
    const rawUserTokens = estimateTokens(input.userText) + 8;
    if (input.contextFiles && input.contextFiles.length > 0) {
      const filesBudget = Math.max(
        1024,
        Math.min(
          Math.floor(inputBudget * 0.45),
          inputBudget - systemTokens - rawUserTokens - 1024
        )
      );
      const perFileBudget = Math.max(512, Math.floor(filesBudget / input.contextFiles.length));
      const ctxText = input.contextFiles
        .map((f) => {
          const fitted = truncateToTokenBudget(f.content, perFileBudget);
          return `【挂载文件: ${f.name} (${f.path})${fitted.truncated ? ' · 已按上下文预算截断' : ''}】\n\`\`\`\n${fitted.text}\n\`\`\``;
        })
        .join('\n\n');
      finalUserPrompt = `${ctxText}\n\n${input.userText}`;
    }

    const currentUserTokens = estimateTokens(finalUserPrompt) + 8;

    // Context window protection: auto-compact when approaching 82% of input budget
    let workingTask: DbTask = existingTask;
    let prevBoundary = workingTask.compactedBeforeTs || 0;
    let activeHistory = workingTask.messages.filter(
      (m) => m.createdAt > prevBoundary && Boolean(m.content)
    );

    const calcHistoryTokens = (msgs: DbMessage[], summary?: string) =>
      (summary ? estimateTokens(summary) + 24 : 0) +
      msgs.reduce((sum, m) => sum + estimateMessageTokens(m), 0);

    const estimatedBeforeCompact =
      systemTokens + calcHistoryTokens(activeHistory, workingTask.contextSummary) + currentUserTokens;

    if (estimatedBeforeCompact > inputBudget * 0.82 && activeHistory.length >= 4) {
      emit({
        requestId: input.requestId,
        type: 'status',
        statusText: `上下文接近窗口上限 (${Math.round((estimatedBeforeCompact / inputBudget) * 100)}%)，正在自动压缩早期对话...`,
      });
      const auxModelRef =
        input.auxiliaryModelRefId && input.auxiliaryModelRefId !== 'auto'
          ? input.auxiliaryModelRefId
          : input.modelRefId;
      const compacted = await compactTaskContext(db, workingTask.id, auxModelRef, 2);
      if (compacted.ok && compacted.task) {
        workingTask = compacted.task;
        prevBoundary = workingTask.compactedBeforeTs || 0;
        activeHistory = workingTask.messages.filter(
          (m) =>
            m.id !== userMessage.id &&
            m.id !== assistantMessage.id &&
            m.createdAt > prevBoundary &&
            Boolean(m.content)
        );
        emit({
          requestId: input.requestId,
          type: 'context_compacted',
          contextSummary: workingTask.contextSummary,
          compactedBeforeTs: workingTask.compactedBeforeTs,
          compactedCount: workingTask.compactedCount,
          savedTokens: compacted.savedTokens,
        });
      }
    }

    const summaryBlock = workingTask.contextSummary
      ? `【早期对话压缩摘要（共折叠 ${workingTask.compactedCount || 0} 条历史消息）】\n${workingTask.contextSummary}`
      : '';
    const fullSystemContent = [baseSystemText, summaryBlock].filter(Boolean).join('\n\n');
    const fullSystemTokens = estimateTokens(fullSystemContent) + 12;

    let remainingHistoryBudget = Math.max(0, inputBudget - fullSystemTokens - currentUserTokens - 256);
    const selectedHistory: Array<{ role: 'user' | 'assistant'; content: string }> = [];

    for (let i = activeHistory.length - 1; i >= 0; i--) {
      const m = activeHistory[i];
      if (m.id === userMessage.id || m.id === assistantMessage.id) continue;
      const msgTok = estimateTokens(m.content) + 4;
      if (msgTok <= remainingHistoryBudget) {
        selectedHistory.unshift({ role: m.role, content: m.content });
        remainingHistoryBudget -= msgTok;
      } else if (selectedHistory.length === 0 && remainingHistoryBudget >= 400) {
        const fitted = truncateToTokenBudget(m.content, remainingHistoryBudget - 32);
        selectedHistory.unshift({ role: m.role, content: fitted.text });
        remainingHistoryBudget = 0;
        break;
      } else {
        break;
      }
    }

    const apiMessages: Array<Record<string, unknown>> = [
      { role: 'system', content: fullSystemContent },
      ...selectedHistory,
      { role: 'user', content: finalUserPrompt },
    ];

    let estimatedContextTokens =
      fullSystemTokens +
      selectedHistory.reduce((s, m) => s + estimateTokens(m.content) + 4, 0) +
      currentUserTokens;

    const endpoint = buildChatEndpoint(modelConfig.baseUrl, modelConfig.apiFormat);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (modelConfig.apiKey.trim()) {
      headers['Authorization'] = `Bearer ${modelConfig.apiKey.trim()}`;
    }

    emit({
      requestId: input.requestId,
      type: 'status',
      statusText: `正在调用 ${modelConfig.displayName}...`,
    });

    // Feature flags with staged 400 fallback (NEVER kill tools just because thinking flag was rejected!)
    let useTools = allActiveTools.length > 0;
    let useStreamOptions = true;
    let sendThinkingFlag =
      modelConfig.supportsThinking &&
      /qwen|qwq|doubao|deepseek|glm|hunyuan/i.test(modelConfig.modelId + modelConfig.baseUrl);
    let sendReasoningEffort =
      effectiveDeepThinking &&
      /deepseek|o1|o3|o4|gpt-5|qwen|qwq|doubao|glm/i.test(modelConfig.modelId + modelConfig.baseUrl);
    let preserveReasoningInTools = true;

    const totalUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
    const collectedToolCalls: AgentToolCallEvent[] = [];
    const writtenPreviewFiles: string[] = [];
    let lastFinishReason: string | null = null;

    const MAX_TOOL_TURNS = 18;
    let endedWithPendingTools = false;

    const runStreamWithFallback = async (
      messagesPayload: Array<Record<string, unknown>>,
      allowTools: boolean,
      separateTurnContent: boolean,
      forceDisableThinking = false
    ): Promise<ParsedTurnResult> => {
      let insertedSeparator = false;
      const forwardEvent = (ev: RuntimeStreamEvent) => {
        if (ev.type === 'thinking' && ev.delta) {
          assistantMessage.thinking = (assistantMessage.thinking || '') + ev.delta;
        } else if (ev.type === 'content' && ev.delta) {
          if (
            separateTurnContent &&
            !insertedSeparator &&
            assistantMessage.content.trim().length > 0 &&
            !assistantMessage.content.endsWith('\n\n')
          ) {
            const sep = assistantMessage.content.endsWith('\n') ? '\n' : '\n\n';
            assistantMessage.content += sep;
            emit({ requestId: input.requestId, type: 'content', delta: sep });
          }
          insertedSeparator = true;
          assistantMessage.content += ev.delta;
        }
        emit(ev);
      };

      const safeMaxTokens = Math.min(
        configuredMaxOutput,
        Math.max(
          512,
          contextWindow - estimatedContextTokens - (allowTools ? toolSchemaReserve : 0) - 128
        )
      );

      // Native Anthropic Messages API path
      if (modelConfig.apiFormat === 'anthropic') {
        const sysMsg = String(messagesPayload[0]?.role === 'system' ? messagesPayload[0].content : fullSystemContent);
        return await consumeAnthropicStreamTurn(
          endpoint,
          modelConfig.apiKey,
          modelConfig.modelId,
          sysMsg,
          messagesPayload,
          allowTools && useTools ? allActiveTools : null,
          safeMaxTokens,
          input.temperature,
          !forceDisableThinking && effectiveDeepThinking,
          resolvedIntensity,
          input.requestId,
          controller.signal,
          forwardEvent
        );
      }

      const buildBody = (msgs: Array<Record<string, unknown>>) => {
        const b: Record<string, unknown> = {
          model: modelConfig.modelId,
          messages: msgs,
          stream: true,
          temperature: input.temperature,
        };
        if (!unlimitedMaxOutput) {
          b.max_tokens = safeMaxTokens;
        }
        if (useStreamOptions) b.stream_options = { include_usage: true };
        if (allowTools && useTools) b.tools = allActiveTools;
        if (sendThinkingFlag) {
          b.enable_thinking = forceDisableThinking ? false : effectiveDeepThinking;
        }
        if (sendReasoningEffort && !forceDisableThinking && effectiveDeepThinking) {
          b.reasoning_effort = resolvedIntensity === 'low' ? 'low' : 'high';
        }
        return b;
      };

      const stripReasoning = (msgs: Array<Record<string, unknown>>) =>
        msgs.map((m) => {
          if ('reasoning_content' in m) {
            const copy = { ...m };
            delete copy.reasoning_content;
            return copy;
          }
          return m;
        });

      // Staged 400 compatibility fallback:
      // Stage 1: strip thinking hints only (preserve tools & stream_options!)
      // Stage 2: strip stream_options (preserve tools!)
      // Stage 3: strip tools last
      let curMsgs = messagesPayload;
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          return await consumeOpenAIStreamTurn(
            endpoint,
            headers,
            buildBody(curMsgs),
            input.requestId,
            controller.signal,
            forwardEvent
          );
        } catch (err: unknown) {
          const httpErr = err as Error & { status?: number };
          if (httpErr.status !== 400 || controller.signal.aborted) throw err;

          if (sendThinkingFlag || sendReasoningEffort || preserveReasoningInTools) {
            sendThinkingFlag = false;
            sendReasoningEffort = false;
            preserveReasoningInTools = false;
            curMsgs = stripReasoning(curMsgs);
            logger?.warn('chat', 'HTTP 400 stage-1 fallback: stripped thinking params, keeping tools');
            continue;
          }
          if (useStreamOptions) {
            useStreamOptions = false;
            logger?.warn('chat', 'HTTP 400 stage-2 fallback: stripped stream_options, keeping tools');
            continue;
          }
          if (useTools && allowTools) {
            useTools = false;
            logger?.warn('chat', 'HTTP 400 stage-3 fallback: stripped tools for incompatible model');
            continue;
          }
          throw err;
        }
      }

      throw new Error('上游 API 参数协商失败 (HTTP 400)');
    };

    // Main ReAct Agent Loop
    for (let turn = 0; turn < MAX_TOOL_TURNS; turn++) {
      if (controller.signal.aborted) break;

      const result = await runStreamWithFallback(apiMessages, true, turn > 0);
      lastFinishReason = result.finishReason;

      totalUsage.promptTokens += result.usage.promptTokens;
      totalUsage.completionTokens += result.usage.completionTokens;
      totalUsage.totalTokens += result.usage.totalTokens;

      logger?.info('chat', `Stream turn ${turn + 1} finished`, {
        requestId: input.requestId,
        finishReason: result.finishReason,
        contentLen: result.content.length,
        thinkingLen: result.thinking.length,
        toolCalls: result.toolCalls.length,
        usage: result.usage,
      });

      if (result.toolCalls.length === 0) {
        endedWithPendingTools = false;

        // Auto-recover Case A: thinking exhausted max_tokens before emitting any answer content
        if (
          result.finishReason === 'length' &&
          assistantMessage.content.trim().length === 0 &&
          result.thinking.length > 0 &&
          !controller.signal.aborted
        ) {
          logger?.warn('chat', 'Thinking exhausted max_tokens with empty content; auto-recovering final answer', {
            requestId: input.requestId,
            thinkingLen: result.thinking.length,
          });
          emit({
            requestId: input.requestId,
            type: 'status',
            statusText: '思考过程已达单次输出上限，正在直接输出完整答复...',
          });
          const thinkingNotes = truncateToTokenBudget(result.thinking, 1800).text;
          const recoveryMessages: Array<Record<string, unknown>> = [
            ...apiMessages,
            {
              role: 'user',
              content: `你刚才已完成详细构思（要点摘要如下），但因输出长度上限未能吐出正文。请**跳过重复思考，直接输出完整、可运行、完整闭合的最终答复与代码**：\n\n【构思摘要】\n${thinkingNotes}`,
            },
          ];
          const recovery = await runStreamWithFallback(recoveryMessages, false, true, true);
          lastFinishReason = recovery.finishReason;
          totalUsage.promptTokens += recovery.usage.promptTokens;
          totalUsage.completionTokens += recovery.usage.completionTokens;
          totalUsage.totalTokens += recovery.usage.totalTokens;
        }

        // Auto-recover Case B: answer content itself was truncated mid-way (e.g. HTML cut off mid-tag!)
        let continuationRound = 0;
        while (
          lastFinishReason === 'length' &&
          assistantMessage.content.trim().length > 0 &&
          continuationRound < 2 &&
          !controller.signal.aborted
        ) {
          continuationRound++;
          logger?.warn('chat', `Output truncated mid-stream (finish_reason=length), auto-continuing #${continuationRound}`, {
            requestId: input.requestId,
            currentContentLen: assistantMessage.content.length,
          });
          emit({
            requestId: input.requestId,
            type: 'status',
            statusText: `输出触及单次长度上限，正在自动无缝续写剩余内容 (${continuationRound}/2)...`,
          });
          const tailAnchor = assistantMessage.content.slice(-320);
          const partialForModel = truncateToTokenBudget(assistantMessage.content, Math.floor(inputBudget * 0.45)).text;
          const contMessages: Array<Record<string, unknown>> = [
            ...apiMessages,
            { role: 'assistant', content: partialForModel },
            {
              role: 'user',
              content: `你的上一条回答因单次输出长度限制在末尾被截断。请紧接着下面这段末尾字符**无缝续写剩余部分**（严禁重复已写内容、不要加开场白、保持相同代码块或HTML结构直至完整闭合）：\n\`\`\`\n${tailAnchor}\n\`\`\``,
            },
          ];
          // separateTurnContent=false so continuation glues seamlessly onto the truncated code/text!
          const contRes = await runStreamWithFallback(contMessages, false, false, true);
          lastFinishReason = contRes.finishReason;
          totalUsage.promptTokens += contRes.usage.promptTokens;
          totalUsage.completionTokens += contRes.usage.completionTokens;
          totalUsage.totalTokens += contRes.usage.totalTokens;
          if (!contRes.content.trim()) break;
        }

        break;
      }

      endedWithPendingTools = true;
      const assistantToolMsg: Record<string, unknown> = {
        role: 'assistant',
        content: result.content || null,
        tool_calls: result.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: tc.argumentsStr || '{}' },
        })),
      };
      if (preserveReasoningInTools && result.thinking) {
        assistantToolMsg.reasoning_content = result.thinking;
      }
      apiMessages.push(assistantToolMsg);

      for (const tc of result.toolCalls) {
        if (controller.signal.aborted) break;
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = JSON.parse(tc.argumentsStr || '{}');
        } catch {
          parsedArgs = {};
        }

        const mcpMeta = mcpManager?.getMcpToolMeta(tc.name) || null;
        const summary = mcpMeta
          ? `MCP[${mcpMeta.serverName}] · ${mcpMeta.toolName}`
          : summarizeToolCall(tc.name, parsedArgs);
        let toolOutput = '';

        const updateToolRecord = (rec: AgentToolCallEvent) => {
          const idx = collectedToolCalls.findIndex((c) => c.callId === rec.callId);
          if (idx >= 0) collectedToolCalls[idx] = rec;
          else collectedToolCalls.push(rec);
          assistantMessage.toolCalls = [...collectedToolCalls] as unknown as Array<
            Record<string, unknown>
          >;
          emit({ requestId: input.requestId, type: 'tool_call', toolCall: rec });
        };

        // Defense-in-depth: enforce workspace binding and connector authorization even if model hallucinates disabled tool
        const requiredConnector = mcpMeta ? null : getConnectorForTool(tc.name);
        if (!hasWorkspace && (requiredConnector === 'filesystem' || requiredConnector === 'terminal')) {
          toolOutput =
            '当前处于「无项目」模式（未绑定本地项目文件夹），已拦截本地文件或终端操作。请先在输入栏左下角切换或打开项目文件夹。';
          updateToolRecord({
            callId: tc.id,
            name: tc.name,
            args: parsedArgs,
            status: 'rejected',
            summary,
            output: toolOutput,
          });
        } else if (requiredConnector && !effectiveConnectorsForTurn.includes(requiredConnector)) {
          toolOutput = `权限拦截：当前未启用「${requiredConnector}」连接器，无法调用 ${tc.name}。`;
          updateToolRecord({
            callId: tc.id,
            name: tc.name,
            args: parsedArgs,
            status: 'rejected',
            summary,
            output: toolOutput,
          });
        } else if (effectiveAgentMode === 'plan' && (isMutatingTool(tc.name) || Boolean(mcpMeta))) {
          toolOutput =
            '当前处于「计划模式」，仅允许只读调研与调用 update_task_plan 制定计划，已拦截修改或外部执行操作。请先完成计划并等待用户批准。';
          updateToolRecord({
            callId: tc.id,
            name: tc.name,
            args: parsedArgs,
            status: 'rejected',
            summary,
            output: toolOutput,
            serverName: mcpMeta?.serverName,
          });
        } else if (effectivePermission === 'readonly' && (isMutatingTool(tc.name) || Boolean(mcpMeta))) {
          toolOutput = '当前处于「只读安全模式」，已拦截文件修改、命令执行或外部 MCP 调用。';
          updateToolRecord({
            callId: tc.id,
            name: tc.name,
            args: parsedArgs,
            status: 'rejected',
            summary,
            output: toolOutput,
            serverName: mcpMeta?.serverName,
          });
        } else {
          let approved = true;
          const needsApproval =
            effectivePermission === 'ask' &&
            !input.backgroundJob &&
            (isMutatingTool(tc.name) || Boolean(mcpMeta));

          if (needsApproval) {
            emit({
              requestId: input.requestId,
              type: 'status',
              statusText: `等待你确认：${summary}`,
            });
            updateToolRecord({
              callId: tc.id,
              name: tc.name,
              args: parsedArgs,
              status: 'pending_approval',
              summary,
              serverName: mcpMeta?.serverName,
            });
            approved = await waitForUserApproval(tc.id, controller.signal, input.requestId);
          }

          if (!approved) {
            toolOutput = '用户已拒绝本次操作。';
            updateToolRecord({
              callId: tc.id,
              name: tc.name,
              args: parsedArgs,
              status: 'rejected',
              summary,
              output: toolOutput,
              serverName: mcpMeta?.serverName,
            });
          } else {
            emit({
              requestId: input.requestId,
              type: 'status',
              statusText: `步骤 ${collectedToolCalls.length + 1}：${summary}`,
            });
            updateToolRecord({
              callId: tc.id,
              name: tc.name,
              args: parsedArgs,
              status: 'running',
              summary,
              serverName: mcpMeta?.serverName,
            });
            const t0 = Date.now();

            let res: { ok: boolean; output: string };
            if (mcpMeta && mcpManager) {
              res = await mcpManager.callTool(tc.name, parsedArgs);
            } else {
              res = await executeLocalTool(tc.name, parsedArgs, {
                workspaceDir: effectiveWorkspace,
                extraWorkspaceDirs,
                permissionMode: effectivePermission,
                agentMode: effectiveAgentMode,
                signal: controller.signal,
                httpFetch: getHttpFetch(),
                onUpdatePlan: (planInput) => {
                  const nextPlan: DbTaskPlan = {
                    goal: planInput.goal,
                    status: planInput.status || (effectiveAgentMode === 'plan' ? 'draft' : 'executing'),
                    updatedAt: Date.now(),
                    steps: planInput.steps.map((s, idx) => ({
                      id: s.id || `s${idx + 1}`,
                      title: s.title,
                      status: s.status,
                      note: s.note,
                    })),
                  };
                  db.updateTask(existingTask.id, { plan: nextPlan });
                  emit({ requestId: input.requestId, type: 'plan_updated', plan: nextPlan });
                  return {
                    ok: true,
                    output: `已更新任务计划（状态: ${nextPlan.status}，共 ${nextPlan.steps.length} 步）`,
                  };
                },
                onSaveMemory: (content, category) => {
                  const savedMem = db.addMemory(content, category);
                  emit({ requestId: input.requestId, type: 'memory_saved', memory: savedMem });
                  return {
                    ok: true,
                    output: `已存入长期记忆 [${savedMem.category}]：${savedMem.content}`,
                  };
                },
                onLoadSkill: (skillName) => resolveSkillContentForAgent(enabledSkills, skillName),
                onSearchKnowledge: (query, topK) => {
                  const hits = searchKnowledgeBase(db, query, topK || 5);
                  if (hits.length === 0) {
                    return {
                      ok: true,
                      output: `本地知识库中未检索到与 "${query}" 相关的内容（当前共索引 ${db.listKnowledgeDocs().length} 份文档）。`,
                    };
                  }
                  const lines = hits.map(
                    (h, idx) =>
                      `[${idx + 1}] 文档: ${h.docTitle}${h.filePath ? ` (${h.filePath})` : ''} · 相关度 ${h.score}\n${h.snippet}`
                  );
                  return {
                    ok: true,
                    output: `知识库命中 ${hits.length} 个相关片段：\n\n${lines.join('\n\n---\n\n')}`,
                  };
                },
              });
            }

            toolOutput = res.output;
            const writtenPath =
              typeof parsedArgs.filePath === 'string'
                ? parsedArgs.filePath
                : typeof parsedArgs.file_path === 'string'
                ? parsedArgs.file_path
                : typeof parsedArgs.path === 'string'
                ? parsedArgs.path
                : '';
            if (
              res.ok &&
              (tc.name === 'write_local_file' || tc.name === 'edit_local_file') &&
              writtenPath &&
              /\.(html|htm|svg)$/i.test(writtenPath)
            ) {
              writtenPreviewFiles.push(writtenPath);
            }
            updateToolRecord({
              callId: tc.id,
              name: tc.name,
              args: parsedArgs,
              status: res.ok ? 'completed' : 'error',
              summary,
              output: res.output,
              durationMs: Date.now() - t0,
              serverName: mcpMeta?.serverName,
            });
          }
        }

        const remainingForTools = Math.max(512, inputBudget - estimatedContextTokens - 512);
        const perToolLimit = Math.min(6000, Math.max(512, Math.floor(remainingForTools * 0.45)));
        const fittedTool = truncateToTokenBudget(toolOutput, perToolLimit);
        estimatedContextTokens += fittedTool.estimatedTokens + 16;

        apiMessages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: fittedTool.text,
        });
      }

      if (estimatedContextTokens >= inputBudget * 0.88) {
        break;
      }

      emit({
        requestId: input.requestId,
        type: 'status',
        statusText: `已完成 ${collectedToolCalls.length} 项操作，正在继续推理...`,
      });
    }

    // Mandatory final synthesis turn if loop ended on tool results
    if (endedWithPendingTools && !controller.signal.aborted) {
      emit({
        requestId: input.requestId,
        type: 'status',
        statusText: '正在汇总全部执行结果并生成最终交付...',
      });
      apiMessages.push({
        role: 'user',
        content:
          '请不再调用任何工具，直接基于上方已完成的操作与结果，为用户输出清晰、完整、可直接使用的最终答复（如需交付网页请附上完整闭合的 ```html 代码块）。',
      });
      const finalResult = await runStreamWithFallback(apiMessages, false, true);
      lastFinishReason = finalResult.finishReason;
      totalUsage.promptTokens += finalResult.usage.promptTokens;
      totalUsage.completionTokens += finalResult.usage.completionTokens;
      totalUsage.totalTokens += finalResult.usage.totalTokens;
    }

    if (totalUsage.totalTokens === 0 && (assistantMessage.content || assistantMessage.thinking)) {
      totalUsage.promptTokens = Math.max(1, estimatedContextTokens);
      totalUsage.completionTokens = Math.max(
        1,
        estimateTokens(assistantMessage.content) + estimateTokens(assistantMessage.thinking)
      );
      totalUsage.totalTokens = totalUsage.promptTokens + totalUsage.completionTokens;
    }

    assistantMessage.durationSec = Math.max(1, Math.floor((Date.now() - startedAt) / 1000));
    assistantMessage.promptTokens = totalUsage.promptTokens;
    assistantMessage.completionTokens = totalUsage.completionTokens;
    assistantMessage.totalTokens = totalUsage.totalTokens;
    assistantMessage.finishReason = lastFinishReason || undefined;
    assistantMessage.statusText = undefined;
    db.upsertMessage(assistantMessage);

    if (totalUsage.totalTokens > 0) {
      db.recordUsage({
        taskId: existingTask.id,
        model: `${modelConfig.displayName} · ${modelConfig.vendorName}`,
        ...totalUsage,
      });
      emit({ requestId: input.requestId, type: 'usage', usage: totalUsage });
    }

    // Only extract & push preview artifacts when `artifact-preview` connector is enabled!
    if (resolvedConnectors.includes('artifact-preview')) {
      const savedCodes = new Set<string>();

      // 1. Prioritize files explicitly written to workspace via write_local_file / edit_local_file
      if (hasWorkspace) {
        for (const relOrAbs of Array.from(new Set(writtenPreviewFiles))) {
          const absPath = path.isAbsolute(relOrAbs)
            ? relOrAbs
            : path.resolve(effectiveWorkspace, relOrAbs);
          try {
            if (fs.existsSync(absPath)) {
              const rawCode = fs.readFileSync(absPath, 'utf-8');
              if (!rawCode.trim() || savedCodes.has(rawCode.trim())) continue;
              savedCodes.add(rawCode.trim());
              const isSvg = /\.svg$/i.test(absPath);
              const code = isSvg
                ? `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"/><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#111112;padding:24px;}svg{max-width:100%;height:auto;}</style></head><body>${rawCode}</body></html>`
                : rawCode;
              const savedArt = db.saveArtifactToDisk({
                taskId: existingTask.id,
                messageId: assistantMessage.id,
                title: path.basename(absPath),
                language: isSvg ? 'svg' : 'html',
                code,
              });
              emit({ requestId: input.requestId, type: 'artifact', artifact: savedArt });
            }
          } catch {
            // ignore unreadable artifact
          }
        }
      }

      // 2. Extract ALL complete HTML/SVG blocks from markdown answer
      const extractedList = extractArtifactsFromMarkdown(assistantMessage.content, initialTitle);
      for (const extracted of extractedList) {
        if (savedCodes.has(extracted.code.trim())) continue;
        savedCodes.add(extracted.code.trim());
        const savedArt = db.saveArtifactToDisk({
          taskId: existingTask.id,
          messageId: assistantMessage.id,
          title: extracted.title,
          language: extracted.language,
          code: extracted.code,
        });
        emit({ requestId: input.requestId, type: 'artifact', artifact: savedArt });
      }
    }

    db.updateTask(existingTask.id, { status: 'done', updatedAt: Date.now() });

    // Background concise session title via Auxiliary Model on first turn
    if (isFirstTurn && !controller.signal.aborted) {
      const auxModel =
        (input.auxiliaryModelRefId && input.auxiliaryModelRefId !== 'auto'
          ? db.getModelById(input.auxiliaryModelRefId)
          : null) || modelConfig;
      const sum = await runAuxiliaryCompletion(
        auxModel,
        '你是会话标题提炼助手。请将用户的首轮提问归纳为 4~14 字中文短标题，不加引号、不加标点、直接输出标题本身。',
        input.userText.slice(0, 400),
        96
      );
      if (sum.ok && sum.text) {
        const cleanTitle = sum.text.replace(/["'“”《》\n]/g, '').trim().slice(0, 22);
        if (cleanTitle) {
          db.updateTask(existingTask.id, { title: cleanTitle });
          emit({ requestId: input.requestId, type: 'title_updated', title: cleanTitle });
        }
      }
    }

    db.flushPersist();
    emit({ requestId: input.requestId, type: 'done' });
    return { userMessage, assistantMessage };
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      assistantMessage.durationSec = Math.max(1, Math.floor((Date.now() - startedAt) / 1000));
      assistantMessage.statusText = undefined;
      db.upsertMessage(assistantMessage);
      db.updateTask(existingTask.id, { status: 'done', updatedAt: Date.now() });
      db.flushPersist();
      emit({ requestId: input.requestId, type: 'done' });
    } else {
      const msg = err instanceof Error ? err.message : String(err);
      logger?.error('chat', 'Turn failed with error', {
        requestId: input.requestId,
        taskId: existingTask.id,
        error: msg,
      });
      assistantMessage.error = msg;
      assistantMessage.statusText = undefined;
      assistantMessage.durationSec = Math.max(1, Math.floor((Date.now() - startedAt) / 1000));
      db.upsertMessage(assistantMessage);
      db.updateTask(existingTask.id, { status: 'done', updatedAt: Date.now() });
      db.flushPersist();
      emit({ requestId: input.requestId, type: 'error', error: msg });
    }
    return { userMessage, assistantMessage };
  } finally {
    rejectPendingApprovalsForRequest(input.requestId);
    activeControllers.delete(input.requestId);
  }
}
