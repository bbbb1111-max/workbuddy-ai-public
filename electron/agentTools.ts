import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

export type PermissionMode = 'readonly' | 'ask' | 'full';
export type AgentMode = 'goal' | 'plan';

export interface AgentToolCallEvent {
  callId: string;
  name: string;
  args: Record<string, unknown>;
  status: 'pending_approval' | 'running' | 'completed' | 'rejected' | 'error';
  summary: string;
  output?: string;
  durationMs?: number;
  serverName?: string;
}

export interface OpenAIToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ToolExecutionContext {
  workspaceDir: string;
  /** Additional authorized local directories associated with the active Group (up to 16) */
  extraWorkspaceDirs?: string[];
  permissionMode: PermissionMode;
  agentMode?: AgentMode;
  signal?: AbortSignal;
  httpFetch?: typeof fetch;
  onUpdatePlan?: (plan: {
    goal: string;
    status?: 'draft' | 'approved' | 'executing' | 'completed';
    steps: Array<{
      id?: string;
      title: string;
      status: 'pending' | 'in_progress' | 'completed' | 'failed';
      note?: string;
    }>;
  }) => Promise<{ ok: boolean; output: string }> | { ok: boolean; output: string };
  onSaveMemory?: (
    content: string,
    category: '偏好' | '项目' | '规范'
  ) => Promise<{ ok: boolean; output: string }> | { ok: boolean; output: string };
  onSearchKnowledge?: (
    query: string,
    topK?: number
  ) => Promise<{ ok: boolean; output: string }> | { ok: boolean; output: string };
  onLoadSkill?: (
    name: string
  ) => Promise<{ ok: boolean; output: string }> | { ok: boolean; output: string };
}

// ---- Tool Definitions grouped by connector capability ----

const CORE_PLAN_AND_MEMORY_TOOLS: OpenAIToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'update_task_plan',
      description:
        '创建或更新当前任务的结构化执行计划与步骤进度（在计划模式中用于提交待确认方案，在目标模式中用于实时同步任务拆解与完成进度）。',
      parameters: {
        type: 'object',
        properties: {
          goal: {
            type: 'string',
            description: '本任务的最终目标一句话描述。',
          },
          status: {
            type: 'string',
            enum: ['draft', 'approved', 'executing', 'completed'],
            description: '计划整体状态：计划模式下填 draft，目标执行中填 executing，全部完成后填 completed。',
          },
          steps: {
            type: 'array',
            description: '有序执行步骤列表（3~10 步为宜）。',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string', description: '步骤唯一标识（如 s1, s2，可选）' },
                title: { type: 'string', description: '步骤简短标题' },
                status: {
                  type: 'string',
                  enum: ['pending', 'in_progress', 'completed', 'failed'],
                  description: '步骤状态',
                },
                note: { type: 'string', description: '可选备注（涉及文件或验证结论）' },
              },
              required: ['title', 'status'],
            },
          },
        },
        required: ['goal', 'steps'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'save_memory',
      description:
        '当发现用户的长期偏好、团队代码规范或重要项目背景时，将其沉淀为长期记忆供后续所有对话自动复用。不要保存一次性临时信息。',
      parameters: {
        type: 'object',
        properties: {
          content: {
            type: 'string',
            description: '简洁明确的中文记忆内容（建议 10~80 字）。',
          },
          category: {
            type: 'string',
            enum: ['偏好', '项目', '规范'],
            description: '记忆分类。',
          },
        },
        required: ['content', 'category'],
      },
    },
  },
];

const FILESYSTEM_TOOLS: OpenAIToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'list_workspace_files',
      description: '列出工作区目录的文件与子目录结构，支持递归树状浏览，用于快速摸清项目全貌。',
      parameters: {
        type: 'object',
        properties: {
          subDir: {
            type: 'string',
            description: '相对于工作区根目录的子目录路径，留空表示工作区根目录。',
          },
          recursive: {
            type: 'boolean',
            description: '是否递归列出子目录文件（默认 true）。',
          },
          maxDepth: {
            type: 'number',
            description: '递归最大深度（1~6，默认 3）。',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_local_file',
      description: '读取工作区内的文本文件内容，支持指定起始和结束行号，自动校验工作区边界与二进制文件。',
      parameters: {
        type: 'object',
        properties: {
          filePath: {
            type: 'string',
            description: '相对于工作区根目录的文件路径（或工作区内的绝对路径）。',
          },
          startLine: { type: 'number', description: '起始行号（从 1 开始，可选）' },
          endLine: { type: 'number', description: '结束行号（包含，可选，默认最多读 260 行）' },
        },
        required: ['filePath'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_in_files',
      description:
        '在工作区源码与文档中递归检索关键词或正则表达式，支持按文件名模式过滤，返回匹配路径、行号与上下文。',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: '要搜索的关键词或正则表达式。',
          },
          isRegex: {
            type: 'boolean',
            description: '是否按正则表达式匹配（默认 false）。',
          },
          filePattern: {
            type: 'string',
            description: '可选文件名通配过滤，如 "*.ts"、"*.md"、"*.py"。',
          },
          subDir: {
            type: 'string',
            description: '限定搜索的子目录（相对工作区根目录，可选）。',
          },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_local_file',
      description:
        '对工作区内已有文本文件进行局部精准替换（自动兼容 CRLF/LF 换行、防多处误改、受权限模式与工作区边界管控）。',
      parameters: {
        type: 'object',
        properties: {
          filePath: {
            type: 'string',
            description: '相对于工作区根目录的目标文件路径。',
          },
          target: {
            type: 'string',
            description: '文件中需要被替换的精确原始文本片段。',
          },
          replacement: {
            type: 'string',
            description: '替换后的新文本片段。',
          },
          replaceAll: {
            type: 'boolean',
            description: '若存在多处相同片段，是否全部替换（默认 false，要求唯一匹配以防误改）。',
          },
        },
        required: ['filePath', 'target', 'replacement'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_local_file',
      description: '在工作区内创建新文件、覆写或追加文本内容（自动创建父目录，受权限模式管控）。',
      parameters: {
        type: 'object',
        properties: {
          filePath: {
            type: 'string',
            description: '相对于工作区根目录的目标文件路径。',
          },
          content: {
            type: 'string',
            description: '要写入的文本内容。',
          },
          append: {
            type: 'boolean',
            description: '是否追加到文件末尾（默认 false 表示覆写）。',
          },
        },
        required: ['filePath', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'manage_files',
      description:
        '在工作区内执行文件/目录整理操作：创建目录(mkdir)、移动/重命名(move)、复制(copy)或删除(delete)。严格受权限模式与工作区边界管控。',
      parameters: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['mkdir', 'move', 'copy', 'delete'],
            description: '操作类型。',
          },
          sourcePath: {
            type: 'string',
            description: '源路径（相对于工作区根目录；mkdir 时为要创建的目录路径）。',
          },
          targetPath: {
            type: 'string',
            description: '目标路径（move / copy 操作必填）。',
          },
        },
        required: ['action', 'sourcePath'],
      },
    },
  },
];

const TERMINAL_TOOLS: OpenAIToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'run_terminal_command',
      description:
        '在工作区目录内执行终端命令并返回标准输出与错误输出（Windows 使用 UTF-8 PowerShell，受权限模式管控，支持中断即杀进程）。',
      parameters: {
        type: 'object',
        properties: {
          command: {
            type: 'string',
            description: '要执行的 Shell / PowerShell 命令。',
          },
          cwd: {
            type: 'string',
            description: '可选工作子目录（相对于工作区根目录）。',
          },
          timeoutSec: {
            type: 'number',
            description: '命令超时秒数（默认 60 秒，最高 300 秒）。',
          },
        },
        required: ['command'],
      },
    },
  },
];

const WEB_TOOLS: OpenAIToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'web_search',
      description: '联网检索公开网页资料，返回相关结果标题、URL 与摘要，适合调研事实与查阅最新技术文档。',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: '搜索关键词。',
          },
          maxResults: {
            type: 'number',
            description: '返回结果数量（1~10，默认 6）。',
          },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'fetch_webpage',
      description: '抓取指定公开 HTTP/HTTPS 网页并提取干净的正文纯文本内容，用于精读文档与资料核查。',
      parameters: {
        type: 'object',
        properties: {
          url: {
            type: 'string',
            description: '完整的 http:// 或 https:// URL。',
          },
        },
        required: ['url'],
      },
    },
  },
];

const KNOWLEDGE_TOOLS: OpenAIToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'search_knowledge_base',
      description:
        '在用户本地已索引的知识库文档中按相关性检索切片内容，返回最匹配的文档片段与来源路径。',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: '检索问题或关键词。',
          },
          topK: {
            type: 'number',
            description: '返回最相关片段数（1~10，默认 5）。',
          },
        },
        required: ['query'],
      },
    },
  },
];

const SKILL_PROGRESSIVE_TOOLS: OpenAIToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'load_skill',
      description:
        '按需加载指定已启用技能（SKILL.md）的完整标准作业流程（SOP）正文及附带脚本/参考资源路径（渐进式披露机制：当用户需求命中系统提示词中「已启用技能目录」里某项技能的描述或触发词时主动调用）。',
      parameters: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            description: '技能标识名（如 weekly-report、deep-code-review 等）。',
          },
        },
        required: ['name'],
      },
    },
  },
];

export const AGENT_TOOL_DEFINITIONS: OpenAIToolDefinition[] = [
  ...CORE_PLAN_AND_MEMORY_TOOLS,
  ...SKILL_PROGRESSIVE_TOOLS,
  ...FILESYSTEM_TOOLS,
  ...TERMINAL_TOOLS,
  ...WEB_TOOLS,
  ...KNOWLEDGE_TOOLS,
];

/**
 * Returns ONLY the builtin tools authorized by the user's enabled connectors and current mode.
 */
export function getActiveBuiltinTools(
  activeConnectors: string[],
  agentMode: AgentMode = 'goal',
  permissionMode: PermissionMode = 'ask',
  hasEnabledSkills = false
): OpenAIToolDefinition[] {
  const enabled = new Set(activeConnectors || []);
  const tools: OpenAIToolDefinition[] = [...CORE_PLAN_AND_MEMORY_TOOLS];
  if (hasEnabledSkills) {
    tools.push(...SKILL_PROGRESSIVE_TOOLS);
  }

  const isReadOnlyCtx = agentMode === 'plan' || permissionMode === 'readonly';

  if (enabled.has('filesystem')) {
    for (const tool of FILESYSTEM_TOOLS) {
      if (isReadOnlyCtx && isMutatingTool(tool.function.name)) {
        // Still expose in schema? Actually keeping read tools only in plan/readonly prevents wasted tool hops!
        // Exception: allow schema if caller wants enforcement test? Keep mutating tools out only? No,
        // wait: if a model tries to write in plan mode we ALSO enforce at runtime!
        // Exposing read tools in readonly keeps model focused; in plan mode we also enforce runtime block.
        continue;
      }
      tools.push(tool);
    }
  }

  if (enabled.has('terminal') && !isReadOnlyCtx) {
    tools.push(...TERMINAL_TOOLS);
  }

  if (enabled.has('web')) {
    tools.push(...WEB_TOOLS);
  }

  if (enabled.has('knowledge')) {
    tools.push(...KNOWLEDGE_TOOLS);
  }

  return tools;
}

// ---- Approval Management (scoped per requestId so cancelling one task never breaks another) ----

interface PendingApprovalEntry {
  requestId: string;
  resolve: (approved: boolean) => void;
}

const pendingApprovals = new Map<string, PendingApprovalEntry>();

export function resolveToolApproval(callId: string, approved: boolean): boolean {
  const entry = pendingApprovals.get(callId);
  if (entry) {
    pendingApprovals.delete(callId);
    entry.resolve(approved);
    return true;
  }
  return false;
}

export function rejectPendingApprovalsForRequest(requestId: string): void {
  for (const [id, entry] of pendingApprovals.entries()) {
    if (entry.requestId === requestId) {
      pendingApprovals.delete(id);
      entry.resolve(false);
    }
  }
}

export function rejectAllPendingApprovals(): void {
  for (const [id, entry] of pendingApprovals.entries()) {
    pendingApprovals.delete(id);
    entry.resolve(false);
  }
}

export function waitForUserApproval(
  callId: string,
  signal: AbortSignal,
  requestId = ''
): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(false);
      return;
    }
    const onAbort = () => {
      pendingApprovals.delete(callId);
      resolve(false);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    pendingApprovals.set(callId, {
      requestId,
      resolve: (approved) => {
        signal.removeEventListener('abort', onAbort);
        resolve(approved);
      },
    });
  });
}

export function isMutatingTool(name: string): boolean {
  return (
    name === 'write_local_file' ||
    name === 'edit_local_file' ||
    name === 'manage_files' ||
    name === 'run_terminal_command'
  );
}

export function getConnectorForTool(name: string): string | null {
  if (
    name === 'list_workspace_files' ||
    name === 'read_local_file' ||
    name === 'search_in_files' ||
    name === 'edit_local_file' ||
    name === 'write_local_file' ||
    name === 'manage_files'
  ) {
    return 'filesystem';
  }
  if (name === 'run_terminal_command') return 'terminal';
  if (name === 'web_search' || name === 'fetch_webpage') return 'web';
  if (name === 'search_knowledge_base') return 'knowledge';
  return null;
}

function getFilePathArg(args: Record<string, unknown>): string {
  const v = args.filePath ?? args.file_path ?? args.path;
  return typeof v === 'string' ? v.trim() : '';
}

export function summarizeToolCall(name: string, args: Record<string, unknown>): string {
  const fp = getFilePathArg(args);
  switch (name) {
    case 'update_task_plan': {
      const steps = Array.isArray(args.steps) ? args.steps.length : 0;
      return `更新执行计划（${steps} 个步骤）`;
    }
    case 'save_memory':
      return `沉淀长期记忆「${String(args.content || '').slice(0, 28)}」`;
    case 'load_skill':
      return `按需加载技能包 ${String(args.name || '')}`;
    case 'list_workspace_files':
      return `扫描工作区目录 ${args.subDir ? String(args.subDir) : '.'}`;
    case 'read_local_file':
      return `读取文件 ${fp}`;
    case 'search_in_files':
      return `检索代码 "${String(args.query || '').slice(0, 40)}"`;
    case 'edit_local_file':
      return `局部编辑 ${fp}`;
    case 'write_local_file':
      return `${args.append ? '追加写入' : '写入文件'} ${fp}`;
    case 'manage_files':
      return `文件操作 (${String(args.action || '')}) ${String(args.sourcePath || '')}`;
    case 'run_terminal_command':
      return `执行命令 ${String(args.command || '').slice(0, 64)}`;
    case 'web_search':
      return `联网搜索 "${String(args.query || '').slice(0, 40)}"`;
    case 'fetch_webpage':
      return `抓取网页 ${String(args.url || '').slice(0, 56)}`;
    case 'search_knowledge_base':
      return `检索知识库 "${String(args.query || '').slice(0, 40)}"`;
    default:
      return `调用工具 ${name}`;
  }
}

export function resolveWorkspacePath(workspaceDir: string, targetPath: string): string {
  const root = path.resolve(workspaceDir || process.cwd());
  if (!targetPath) return root;
  return path.isAbsolute(targetPath)
    ? path.resolve(targetPath)
    : path.resolve(root, targetPath);
}

/**
 * Reliable cross-platform workspace containment check (works even for drive roots like C:\).
 */
export function isInsideWorkspace(workspaceDir: string, targetPath: string): boolean {
  const root = path.resolve(workspaceDir || process.cwd());
  const resolved = path.resolve(targetPath);
  const normRoot = process.platform === 'win32' ? root.toLowerCase() : root;
  const normResolved = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  const rel = path.relative(normRoot, normResolved);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function wildcardToRegex(pattern: string): RegExp {
  const escaped = pattern
    .trim()
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`, 'i');
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16));
      } catch {
        return '';
      }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try {
        return String.fromCodePoint(parseInt(dec, 10));
      } catch {
        return '';
      }
    });
}

function htmlToPlainText(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ').trim()) : '';

  const cleaned = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article|br|hr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const lines = decodeHtmlEntities(cleaned)
    .split(/\r?\n/)
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean);

  return { title, text: lines.join('\n') };
}

function isBlockedPrivateHost(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return true;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('169.254.')
    ) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

async function runWebSearch(
  query: string,
  maxResults: number,
  httpFetch: typeof fetch,
  signal?: AbortSignal
): Promise<{ ok: boolean; output: string }> {
  const limit = Math.min(10, Math.max(1, maxResults || 6));
  const encoded = encodeURIComponent(query);
  const headers: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  };

  // Try DuckDuckGo HTML endpoint first, then Bing HTML fallback
  const results: Array<{ title: string; url: string; snippet: string }> = [];

  try {
    const ddgRes = await httpFetch(`https://html.duckduckgo.com/html/?q=${encoded}`, {
      method: 'GET',
      headers,
      signal,
    });
    if (ddgRes.ok) {
      const html = await ddgRes.text();
      const blocks = html.split(/class="result\s+results_links/i).slice(1);
      for (const blk of blocks) {
        if (results.length >= limit) break;
        const linkMatch = blk.match(/class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
        if (!linkMatch) continue;
        let href = decodeHtmlEntities(linkMatch[1]);
        const uddgMatch = href.match(/[?&]uddg=([^&]+)/);
        if (uddgMatch) {
          try {
            href = decodeURIComponent(uddgMatch[1]);
          } catch {
            // keep raw
          }
        }
        const title = decodeHtmlEntities(linkMatch[2].replace(/<[^>]+>/g, '').trim());
        const snipMatch = blk.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/i);
        const snippet = snipMatch
          ? decodeHtmlEntities(snipMatch[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim())
          : '';
        if (title && href.startsWith('http')) {
          results.push({ title, url: href, snippet });
        }
      }
    }
  } catch {
    // fallback to Bing
  }

  if (results.length === 0) {
    try {
      const bingRes = await httpFetch(`https://cn.bing.com/search?q=${encoded}`, {
        method: 'GET',
        headers,
        signal,
      });
      if (bingRes.ok) {
        const html = await bingRes.text();
        const blocks = html.split(/<li class="b_algo"/i).slice(1);
        for (const blk of blocks) {
          if (results.length >= limit) break;
          const linkMatch = blk.match(/<h2[^>]*>[\s\S]*?<a[^>]*href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
          if (!linkMatch) continue;
          const href = decodeHtmlEntities(linkMatch[1]);
          const title = decodeHtmlEntities(linkMatch[2].replace(/<[^>]+>/g, '').trim());
          const pMatch = blk.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
          const snippet = pMatch
            ? decodeHtmlEntities(pMatch[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim())
            : '';
          if (title && href) {
            results.push({ title, url: href, snippet });
          }
        }
      }
    } catch (err: unknown) {
      return {
        ok: false,
        output: `联网搜索请求失败：${err instanceof Error ? err.message : String(err)}（如在受限网络环境，请在「设置 -> 通用 -> 网络代理」配置代理）`,
      };
    }
  }

  if (results.length === 0) {
    return {
      ok: true,
      output: `未检索到与 "${query}" 相关的公开网页结果。`,
    };
  }

  const formatted = results
    .map((r, i) => `${i + 1}. ${r.title}\n   URL: ${r.url}${r.snippet ? `\n   摘要: ${r.snippet}` : ''}`)
    .join('\n\n');
  return {
    ok: true,
    output: `联网搜索 "${query}"（返回 ${results.length} 条）：\n\n${formatted}`,
  };
}

function killProcessTree(pid: number): void {
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else {
      process.kill(-pid, 'SIGKILL');
    }
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // already exited
    }
  }
}

export async function executeLocalTool(
  name: string,
  args: Record<string, unknown>,
  ctxOrWorkspace: string | ToolExecutionContext,
  legacyPermissionMode?: PermissionMode
): Promise<{ ok: boolean; output: string }> {
  const ctx: ToolExecutionContext =
    typeof ctxOrWorkspace === 'string'
      ? {
          workspaceDir: ctxOrWorkspace,
          permissionMode: legacyPermissionMode || 'ask',
        }
      : ctxOrWorkspace;

  const rawRoot = ctx.workspaceDir?.trim() || '';
  const hasWorkspace = Boolean(rawRoot && fs.existsSync(rawRoot));
  const root = hasWorkspace ? rawRoot : '';
  const allowedRoots: string[] = [];
  if (hasWorkspace) {
    allowedRoots.push(root);
    for (const extra of ctx.extraWorkspaceDirs || []) {
      const cleaned = typeof extra === 'string' ? extra.trim() : '';
      if (
        cleaned &&
        fs.existsSync(cleaned) &&
        !allowedRoots.some((r) => path.resolve(r).toLowerCase() === path.resolve(cleaned).toLowerCase())
      ) {
        allowedRoots.push(cleaned);
      }
    }
  }
  const isAllowedPath = (targetPath: string) =>
    allowedRoots.some((r) => isInsideWorkspace(r, targetPath));
  const formatAllowedPath = (fullPath: string) => {
    if (isInsideWorkspace(root, fullPath)) {
      return path.relative(root, fullPath).replace(/\\/g, '/') || '.';
    }
    return fullPath.replace(/\\/g, '/');
  };
  const httpFetch = ctx.httpFetch || fetch;

  if (ctx.agentMode === 'plan' && isMutatingTool(name)) {
    return {
      ok: false,
      output: '当前处于「计划模式」，仅允许只读调研与制定计划，已拦截文件修改或命令执行操作。',
    };
  }

  if (ctx.permissionMode === 'readonly' && isMutatingTool(name)) {
    return {
      ok: false,
      output: '当前处于「只读安全模式」，已拦截文件写入/删除/命令执行操作。请在输入栏左下角切换权限后重试。',
    };
  }

  try {
    // ---- Core Plan & Memory Tools ----
    if (name === 'update_task_plan') {
      const goal = String(args.goal || '').trim();
      const rawSteps = Array.isArray(args.steps) ? args.steps : [];
      if (!goal || rawSteps.length === 0) {
        return { ok: false, output: '缺少 goal 或非空 steps 步骤列表' };
      }
      const steps = rawSteps.slice(0, 16).map((s, idx) => {
        const rec = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
        const st = String(rec.status || 'pending');
        const status: 'pending' | 'in_progress' | 'completed' | 'failed' =
          st === 'in_progress' || st === 'completed' || st === 'failed' ? st : 'pending';
        return {
          id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `s${idx + 1}`,
          title: String(rec.title || `步骤 ${idx + 1}`).trim(),
          status,
          note: typeof rec.note === 'string' && rec.note.trim() ? rec.note.trim() : undefined,
        };
      });
      const rawStatus = String(args.status || (ctx.agentMode === 'plan' ? 'draft' : 'executing'));
      const status: 'draft' | 'approved' | 'executing' | 'completed' =
        rawStatus === 'draft' ||
        rawStatus === 'approved' ||
        rawStatus === 'executing' ||
        rawStatus === 'completed'
          ? rawStatus
          : ctx.agentMode === 'plan'
          ? 'draft'
          : 'executing';

      if (ctx.onUpdatePlan) {
        return await ctx.onUpdatePlan({ goal, status, steps });
      }
      return {
        ok: true,
        output: `已记录执行计划（${steps.length} 步）：${goal}`,
      };
    }

    if (name === 'save_memory') {
      const content = String(args.content || '').trim();
      const cat = String(args.category || '偏好');
      const category: '偏好' | '项目' | '规范' =
        cat === '项目' || cat === '规范' ? cat : '偏好';
      if (!content) return { ok: false, output: '缺少 content 记忆内容' };
      if (ctx.onSaveMemory) {
        return await ctx.onSaveMemory(content, category);
      }
      return { ok: true, output: `已保存长期记忆 (${category})：${content}` };
    }

    // ---- Agent Skills Progressive Disclosure Loader ----
    if (name === 'load_skill') {
      const skillName = String(args.name || '').trim();
      if (!skillName) return { ok: false, output: '缺少 name 技能标识参数' };
      if (ctx.onLoadSkill) {
        return await ctx.onLoadSkill(skillName);
      }
      return { ok: false, output: '技能加载器尚未初始化' };
    }

    // ---- Knowledge Base RAG Tool ----
    if (name === 'search_knowledge_base') {
      const query = String(args.query || '').trim();
      const topK = Math.min(10, Math.max(1, Number(args.topK) || 5));
      if (!query) return { ok: false, output: '缺少 query 检索关键词' };
      if (ctx.onSearchKnowledge) {
        return await ctx.onSearchKnowledge(query, topK);
      }
      return { ok: false, output: '知识库检索引擎尚未初始化' };
    }

    // ---- Web Tools ----
    if (name === 'web_search') {
      const query = String(args.query || '').trim();
      if (!query) return { ok: false, output: '缺少 query 搜索关键词' };
      return await runWebSearch(query, Number(args.maxResults) || 6, httpFetch, ctx.signal);
    }

    if (name === 'fetch_webpage') {
      const urlStr = String(args.url || '').trim();
      if (!urlStr) return { ok: false, output: '缺少 url 参数' };
      if (isBlockedPrivateHost(urlStr)) {
        return { ok: false, output: `安全保护：仅允许抓取公开 http/https 网址 (${urlStr})` };
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 15000);
      const onParentAbort = () => ctrl.abort();
      ctx.signal?.addEventListener('abort', onParentAbort, { once: true });
      try {
        const res = await httpFetch(urlStr, {
          method: 'GET',
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.8',
          },
          signal: ctrl.signal,
        });
        if (!res.ok) {
          return { ok: false, output: `抓取失败 (HTTP ${res.status}): ${res.statusText}` };
        }
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        const raw = await res.text();
        if (contentType.includes('application/json') || contentType.includes('text/plain')) {
          return {
            ok: true,
            output: `来源: ${urlStr}\n\n${raw.slice(0, 12000)}`,
          };
        }
        const parsed = htmlToPlainText(raw);
        return {
          ok: true,
          output: `标题: ${parsed.title || '(无标题)'}\n来源: ${urlStr}\n\n${parsed.text.slice(0, 12000)}`,
        };
      } catch (err: unknown) {
        return {
          ok: false,
          output: `抓取网页失败：${err instanceof Error ? err.message : String(err)}`,
        };
      } finally {
        clearTimeout(timer);
        ctx.signal?.removeEventListener('abort', onParentAbort);
      }
    }

    // ---- Filesystem & Terminal Tools (require an active bound project workspace) ----
    if (!hasWorkspace) {
      return {
        ok: false,
        output:
          '当前处于「无项目」模式（未绑定本地项目文件夹），无法执行本地文件读写或终端命令。请提示用户在输入栏左下角切换或打开项目文件夹。',
      };
    }

    if (name === 'list_workspace_files') {
      const subDir = typeof args.subDir === 'string' ? args.subDir : '';
      const dir = resolveWorkspacePath(root, subDir);
      if (!isAllowedPath(dir)) {
        return { ok: false, output: `安全保护：禁止浏览已授权工作区之外的目录 (${dir})` };
      }
      if (!fs.existsSync(dir)) {
        return { ok: false, output: `目录不存在: ${dir}` };
      }
      const recursive = args.recursive !== false;
      const maxDepth = Math.min(6, Math.max(1, Number(args.maxDepth) || 3));
      const ignore = new Set([
        'node_modules',
        '.git',
        'dist',
        'dist-electron',
        'release',
        '.next',
        '__pycache__',
        '.venv',
        'venv',
      ]);
      const lines: string[] = [];
      let truncated = false;

      const walk = (current: string, depth: number) => {
        if (lines.length >= 200) {
          truncated = true;
          return;
        }
        let entries: fs.Dirent[];
        try {
          entries = fs.readdirSync(current, { withFileTypes: true });
        } catch {
          return;
        }
        entries.sort((a, b) => {
          if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
          return a.name.localeCompare(b.name);
        });
        for (const e of entries) {
          if (lines.length >= 200) {
            truncated = true;
            break;
          }
          if (ignore.has(e.name)) continue;
          const full = path.join(current, e.name);
          const relBase = isInsideWorkspace(root, dir) ? root : dir;
          const rel = path.relative(relBase, full).replace(/\\/g, '/');
          if (e.isDirectory()) {
            lines.push(`[DIR]  ${rel}/`);
            if (recursive && depth < maxDepth) {
              walk(full, depth + 1);
            }
          } else {
            let sizeHint = '';
            try {
              const st = fs.statSync(full);
              sizeHint = st.size >= 1024 ? ` (${(st.size / 1024).toFixed(1)} KB)` : ` (${st.size} B)`;
            } catch {
              // ignore
            }
            lines.push(`[FILE] ${rel}${sizeHint}`);
          }
        }
      };

      walk(dir, 1);
      return {
        ok: true,
        output: `工作区根目录: ${root}\n当前浏览: ${dir}${truncated ? '（已达 200 项展示上限，可指定 subDir 深入查看）' : ''}\n${lines.join('\n') || '(空目录)'}`,
      };
    }

    if (name === 'read_local_file') {
      const fp = getFilePathArg(args);
      if (!fp) return { ok: false, output: '缺少 filePath 参数' };
      const fullPath = resolveWorkspacePath(root, fp);
      if (!isAllowedPath(fullPath)) {
        return { ok: false, output: `安全保护：禁止读取已授权工作区之外的文件 (${fullPath})` };
      }
      if (!fs.existsSync(fullPath)) {
        return { ok: false, output: `文件不存在: ${fullPath}` };
      }
      const stat = fs.statSync(fullPath);
      if (stat.isDirectory()) {
        return { ok: false, output: `目标是目录而非文件，请改用 list_workspace_files: ${fp}` };
      }
      if (stat.size > 5 * 1024 * 1024) {
        return {
          ok: false,
          output: `文件过大 (${(stat.size / (1024 * 1024)).toFixed(1)} MB)，拒绝直接整读以保护上下文。`,
        };
      }
      const buf = fs.readFileSync(fullPath);
      // Binary detection on first 4KB
      const sample = buf.subarray(0, Math.min(buf.length, 4096));
      if (sample.includes(0)) {
        return { ok: false, output: `检测到二进制文件（非纯文本），无法作为源码直接阅读: ${fp}` };
      }
      const raw = buf.toString('utf-8');
      const lines = raw.split(/\r?\n/);
      const start = Math.max(1, Number(args.startLine) || 1);
      const end = Math.min(
        lines.length,
        Number(args.endLine) || Math.min(lines.length, start + 259)
      );
      const slice = lines
        .slice(start - 1, end)
        .map((line, i) => `${start + i}: ${line}`)
        .join('\n');
      return {
        ok: true,
        output: `文件: ${formatAllowedPath(fullPath)}（共 ${lines.length} 行，展示第 ${start}-${end} 行）\n${slice.slice(0, 14000)}`,
      };
    }

    if (name === 'search_in_files') {
      const query = String(args.query || '').trim();
      if (!query) return { ok: false, output: '缺少 query 搜索关键词' };
      const subDir = typeof args.subDir === 'string' ? args.subDir : '';
      const startDir = resolveWorkspacePath(root, subDir);
      if (!isAllowedPath(startDir)) {
        return { ok: false, output: `安全保护：禁止搜索已授权工作区之外的目录 (${startDir})` };
      }
      if (!fs.existsSync(startDir)) {
        return { ok: false, output: `目录不存在: ${startDir}` };
      }

      const isRegex = Boolean(args.isRegex);
      let matcher: (line: string) => boolean;
      if (isRegex) {
        try {
          const re = new RegExp(query, 'i');
          matcher = (line) => re.test(line);
        } catch (err: unknown) {
          return {
            ok: false,
            output: `正则表达式语法错误: ${err instanceof Error ? err.message : String(err)}`,
          };
        }
      } else {
        const lowerQ = query.toLowerCase();
        matcher = (line) => line.toLowerCase().includes(lowerQ);
      }

      const fileRegex =
        typeof args.filePattern === 'string' && args.filePattern.trim()
          ? wildcardToRegex(args.filePattern)
          : null;

      const ignore = new Set([
        'node_modules',
        '.git',
        'dist',
        'dist-electron',
        'release',
        '.next',
        '__pycache__',
        '.venv',
      ]);
      const matches: string[] = [];
      let scannedFiles = 0;

      const walk = (dir: string, depth: number) => {
        if (depth > 8 || matches.length >= 80 || scannedFiles >= 800) return;
        let entries: fs.Dirent[];
        try {
          entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const entry of entries) {
          if (matches.length >= 80 || scannedFiles >= 800) break;
          if (ignore.has(entry.name)) continue;
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walk(full, depth + 1);
          } else {
            if (fileRegex && !fileRegex.test(entry.name)) continue;
            try {
              const stat = fs.statSync(full);
              if (stat.size > 1024 * 1024) continue;
              scannedFiles++;
              const buf = fs.readFileSync(full);
              if (buf.subarray(0, Math.min(buf.length, 2048)).includes(0)) continue;
              const text = buf.toString('utf-8');
              const lines = text.split(/\r?\n/);
              const rel = formatAllowedPath(full);
              for (let i = 0; i < lines.length; i++) {
                if (matcher(lines[i])) {
                  matches.push(`${rel}:${i + 1}: ${lines[i].trim().slice(0, 160)}`);
                  if (matches.length >= 80) break;
                }
              }
            } catch {
              // ignore unreadable
            }
          }
        }
      };

      walk(startDir, 0);
      return {
        ok: true,
        output:
          matches.length > 0
            ? `搜索 "${query}"${isRegex ? ' (正则)' : ''}${fileRegex ? ` [${String(args.filePattern)}]` : ''}（扫描 ${scannedFiles} 个文件，命中 ${matches.length} 处）：\n${matches.join('\n')}`
            : `扫描 ${scannedFiles} 个文件，未找到匹配 "${query}" 的内容。`,
      };
    }

    if (name === 'edit_local_file') {
      const fp = getFilePathArg(args);
      const target = String(args.target ?? '');
      const replacement = String(args.replacement ?? '');
      const replaceAll = Boolean(args.replaceAll);
      if (!fp || !target) return { ok: false, output: '缺少 filePath 或 target 参数' };
      const fullPath = resolveWorkspacePath(root, fp);
      if (!isAllowedPath(fullPath)) {
        return { ok: false, output: `安全保护：禁止修改已授权工作区之外的文件 (${fullPath})` };
      }
      if (!fs.existsSync(fullPath)) {
        return { ok: false, output: `目标文件不存在: ${fullPath}` };
      }
      const originalRaw = fs.readFileSync(fullPath, 'utf-8');
      const hadCrlf = originalRaw.includes('\r\n');
      const normOriginal = originalRaw.replace(/\r\n/g, '\n');
      const normTarget = target.replace(/\r\n/g, '\n');
      const normReplacement = replacement.replace(/\r\n/g, '\n');

      // Count occurrences cleanly without regex interpretation
      let count = 0;
      let idx = normOriginal.indexOf(normTarget);
      while (idx !== -1) {
        count++;
        idx = normOriginal.indexOf(normTarget, idx + normTarget.length);
      }

      if (count === 0) {
        return {
          ok: false,
          output: `未在 ${fp} 中找到精确匹配的原始片段，请先用 read_local_file 核对准确内容与缩进。`,
        };
      }
      if (count > 1 && !replaceAll) {
        return {
          ok: false,
          output: `在 ${fp} 中找到 ${count} 处相同的原始片段。为避免误改，请补充更多前后上下文行使其唯一，或显式传 replaceAll: true。`,
        };
      }

      const updatedNorm = replaceAll
        ? normOriginal.split(normTarget).join(normReplacement)
        : (() => {
            const pos = normOriginal.indexOf(normTarget);
            return (
              normOriginal.slice(0, pos) +
              normReplacement +
              normOriginal.slice(pos + normTarget.length)
            );
          })();

      const finalContent = hadCrlf ? updatedNorm.replace(/\n/g, '\r\n') : updatedNorm;
      fs.writeFileSync(fullPath, finalContent, 'utf-8');

      const oldLines = normTarget.split('\n').length;
      const newLines = normReplacement.split('\n').length;
      return {
        ok: true,
        output: `已完成局部编辑：${formatAllowedPath(fullPath)}（替换 ${replaceAll ? count : 1} 处，原 ${oldLines} 行 -> 新 ${newLines} 行，已保持原文件${hadCrlf ? 'CRLF' : 'LF'}换行）`,
      };
    }

    if (name === 'write_local_file') {
      const fp = getFilePathArg(args);
      const content = String(args.content ?? '');
      const append = Boolean(args.append);
      if (!fp) return { ok: false, output: '缺少 filePath 参数' };
      const fullPath = resolveWorkspacePath(root, fp);
      if (!isAllowedPath(fullPath)) {
        return {
          ok: false,
          output: `安全保护：禁止写入已授权工作区之外的路径 (${fullPath})`,
        };
      }
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      if (append) {
        fs.appendFileSync(fullPath, content, 'utf-8');
      } else {
        fs.writeFileSync(fullPath, content, 'utf-8');
      }
      return {
        ok: true,
        output: `已成功${append ? '追加' : '写入'} ${formatAllowedPath(fullPath)}（${Buffer.byteLength(content, 'utf-8')} 字节）`,
      };
    }

    if (name === 'manage_files') {
      const action = String(args.action || '').trim();
      const sourceRaw = String(args.sourcePath || '').trim();
      const targetRaw = String(args.targetPath || '').trim();
      if (!sourceRaw) return { ok: false, output: '缺少 sourcePath 参数' };
      const srcFull = resolveWorkspacePath(root, sourceRaw);
      if (!isAllowedPath(srcFull)) {
        return { ok: false, output: `安全保护：禁止操作已授权工作区之外的路径 (${srcFull})` };
      }

      if (action === 'mkdir') {
        fs.mkdirSync(srcFull, { recursive: true });
        return { ok: true, output: `已创建目录：${formatAllowedPath(srcFull)}` };
      }

      if (action === 'delete') {
        if (
          allowedRoots.some((r) => path.resolve(srcFull).toLowerCase() === path.resolve(r).toLowerCase())
        ) {
          return { ok: false, output: '安全保护：禁止删除工作区根目录本身' };
        }
        if (!fs.existsSync(srcFull)) {
          return { ok: false, output: `路径不存在: ${sourceRaw}` };
        }
        fs.rmSync(srcFull, { recursive: true, force: true });
        return { ok: true, output: `已删除：${formatAllowedPath(srcFull)}` };
      }

      if (action === 'move' || action === 'copy') {
        if (!targetRaw) return { ok: false, output: `${action} 操作缺少 targetPath 参数` };
        if (!fs.existsSync(srcFull)) return { ok: false, output: `源路径不存在: ${sourceRaw}` };
        const dstFull = resolveWorkspacePath(root, targetRaw);
        if (!isAllowedPath(dstFull)) {
          return { ok: false, output: `安全保护：目标路径越出已授权工作区 (${dstFull})` };
        }
        fs.mkdirSync(path.dirname(dstFull), { recursive: true });
        if (action === 'move') {
          fs.renameSync(srcFull, dstFull);
          return {
            ok: true,
            output: `已移动/重命名：${formatAllowedPath(srcFull)} -> ${formatAllowedPath(dstFull)}`,
          };
        }
        fs.cpSync(srcFull, dstFull, { recursive: true });
        return {
          ok: true,
          output: `已复制：${formatAllowedPath(srcFull)} -> ${formatAllowedPath(dstFull)}`,
        };
      }

      return { ok: false, output: `不支持的文件操作类型: ${action}` };
    }

    // ---- Terminal Tool (with real AbortSignal kill + UTF-8 PowerShell + configurable timeout) ----
    if (name === 'run_terminal_command') {
      const cmd = String(args.command || '').trim();
      if (!cmd) return { ok: false, output: '缺少 command 参数' };

      const cwdSub = typeof args.cwd === 'string' ? args.cwd.trim() : '';
      const runDir = cwdSub ? resolveWorkspacePath(root, cwdSub) : root;
      if (!isAllowedPath(runDir)) {
        return { ok: false, output: `安全保护：禁止在已授权工作区之外的目录执行命令 (${runDir})` };
      }
      if (!fs.existsSync(runDir)) {
        return { ok: false, output: `工作目录不存在: ${runDir}` };
      }

      const timeoutMs = Math.min(300, Math.max(5, Number(args.timeoutSec) || 60)) * 1000;

      return await new Promise((resolve) => {
        if (ctx.signal?.aborted) {
          resolve({ ok: false, output: '命令执行已被用户取消' });
          return;
        }

        const isWin = process.platform === 'win32';
        const wrappedCmd = isWin
          ? `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $OutputEncoding = [Console]::OutputEncoding; ${cmd}`
          : cmd;

        const child = isWin
          ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', wrappedCmd], {
              cwd: runDir,
              windowsHide: true,
              env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
            })
          : spawn('/bin/sh', ['-c', wrappedCmd], {
              cwd: runDir,
              detached: true,
              env: { ...process.env, LC_ALL: 'C.UTF-8', PYTHONIOENCODING: 'utf-8' },
            });

        let stdout = '';
        let stderr = '';
        let settled = false;
        const MAX_CAPTURE = 1024 * 256;

        const finish = (ok: boolean, output: string) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          ctx.signal?.removeEventListener('abort', onAbort);
          resolve({ ok, output: output.slice(0, 10000) });
        };

        const onAbort = () => {
          if (child.pid) killProcessTree(child.pid);
          finish(false, '命令已被用户中止执行。');
        };
        ctx.signal?.addEventListener('abort', onAbort, { once: true });

        const timer = setTimeout(() => {
          if (child.pid) killProcessTree(child.pid);
          const partial = [stdout.trim(), stderr.trim()].filter(Boolean).join('\n');
          finish(
            false,
            `命令执行超时（超过 ${timeoutMs / 1000}s 已终止）\n${partial}`.trim()
          );
        }, timeoutMs);

        child.stdout?.on('data', (chunk: Buffer) => {
          if (stdout.length < MAX_CAPTURE) stdout += chunk.toString('utf-8');
        });
        child.stderr?.on('data', (chunk: Buffer) => {
          if (stderr.length < MAX_CAPTURE) stderr += chunk.toString('utf-8');
        });

        child.on('error', (err) => {
          finish(false, `进程启动失败：${err.message}`);
        });

        child.on('close', (code) => {
          const combined = [stdout.trim(), stderr.trim()].filter(Boolean).join('\n');
          if (code === 0) {
            finish(true, combined || '(命令执行成功，无输出)');
          } else {
            finish(false, `退出码 ${code ?? 1}\n${combined || '(无输出)'}`);
          }
        });
      });
    }

    return { ok: false, output: `未知工具: ${name}` };
  } catch (err: unknown) {
    return {
      ok: false,
      output: err instanceof Error ? err.message : String(err),
    };
  }
}
