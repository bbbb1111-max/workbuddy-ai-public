import type {
  AppSettings,
  ModelFamily,
  SkillCommand,
  UsageSummary,
  UserPreferences,
  VendorPreset,
} from '../types';

export const DEFAULT_PREFERENCES: UserPreferences = {
  language: 'zh-CN',
  fontSizeStep: 2,
  linkOpenMode: 'builtin',
  lockScreenMode: 'keep-awake',
  preventSleep: true,
  autoLaunch: false,
  networkProxy: 'direct',
  customProxyUrl: 'http://127.0.0.1:7890',
  theme: 'dark',
  sendOnEnter: true,
  autoExpandThinking: true,
  deepThinkingEnabled: true,
  thinkingIntensity: 'high',
  autoScrollOnStream: true,
  notifyOnComplete: true,
  customSystemPrompt: '',
  temperature: 0.7,
  browserSandboxScripts: true,
  browserAutoPreview: true,
  hideOtherSectionsInRecent: false,
  sidebarSectionOrder: 'recent-first',
  hideEmptyGroups: false,
};

export const DEFAULT_SETTINGS: AppSettings = {
  selectedModel: '',
  auxiliaryModelId: 'auto',
  permissionMode: 'ask',
  agentMode: 'goal',
  workspaceDir: '',
  recentProjects: [],
  activeConnectors: ['filesystem', 'terminal', 'web', 'knowledge', 'artifact-preview'],
  userName: '',
  preferences: DEFAULT_PREFERENCES,
};

/**
 * 每一项内置工具连接器都会在后端精确控制对应工具注入与行为，绝无空壳开关。
 */
export const SKILL_CONNECTORS = [
  {
    id: 'filesystem',
    name: '本地文件系统工具集',
    desc: '授权 Agent 递归浏览工作区、读取源码、正则检索、精准局部编辑与文件整理（受工作区边界与权限模式管控）',
    tools: [
      'list_workspace_files',
      'read_local_file',
      'search_in_files',
      'edit_local_file',
      'write_local_file',
      'manage_files',
    ],
  },
  {
    id: 'terminal',
    name: '本地终端命令执行器',
    desc: '授权 Agent 在工作区运行 PowerShell / Shell 命令，支持实时超时控制与中断即杀进程',
    tools: ['run_terminal_command'],
  },
  {
    id: 'web',
    name: '联网搜索与网页抓取',
    desc: '授权 Agent 检索公开网页资料并抓取指定 URL 正文用于调研分析（走系统代理配置）',
    tools: ['web_search', 'fetch_webpage'],
  },
  {
    id: 'knowledge',
    name: '本地知识库检索 (RAG)',
    desc: '授权 Agent 检索已索引的本地文档资料库，按相关性召回精准片段作为问答与写作依据',
    tools: ['search_knowledge_base'],
  },
  {
    id: 'artifact-preview',
    name: 'HTML / SVG 实时产物沙箱',
    desc: '自动识别对话输出或落盘的 HTML/SVG 交付件，保存到本地并在右侧隔离沙箱实时渲染预览',
    tools: [],
  },
] as const;

export const EMPTY_USAGE: UsageSummary = {
  totalRequests: 0,
  totalPromptTokens: 0,
  totalCompletionTokens: 0,
  totalTokens: 0,
  todayTokens: 0,
  byModel: [],
};

export const FONT_SIZE_MAP: Record<number, number> = {
  1: 13,
  2: 14,
  3: 15,
  4: 16,
  5: 17,
  6: 18,
};

export const VENDOR_PRESETS: VendorPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek 官方开放平台',
    shortName: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    apiFormat: 'openai',
    requiresKey: true,
    docsUrl: 'https://api-docs.deepseek.com/',
    suggestedModels: ['deepseek-reasoner', 'deepseek-chat'],
  },
  {
    id: 'openai',
    label: 'OpenAI 官方 / 兼容中转',
    shortName: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    apiFormat: 'openai',
    requiresKey: true,
    docsUrl: 'https://platform.openai.com/docs',
    suggestedModels: ['gpt-4.1', 'gpt-4o', 'o3-mini', 'o4-mini'],
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude（原生 Messages API）',
    shortName: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    apiFormat: 'anthropic',
    requiresKey: true,
    docsUrl: 'https://docs.anthropic.com/en/api/messages',
    suggestedModels: ['claude-sonnet-4-20250514', 'claude-3-7-sonnet-20250219', 'claude-3-5-haiku-20241022'],
  },
  {
    id: 'gemini',
    label: 'Google Gemini（OpenAI 兼容接口）',
    shortName: 'Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    apiFormat: 'openai',
    requiresKey: true,
    docsUrl: 'https://ai.google.dev/gemini-api/docs/openai',
    suggestedModels: ['gemini-2.5-pro', 'gemini-2.5-flash'],
  },
  {
    id: 'qwen',
    label: '阿里云百炼 / 通义千问',
    shortName: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    apiFormat: 'openai',
    requiresKey: true,
    docsUrl: 'https://help.aliyun.com/zh/model-studio/',
    suggestedModels: ['qwen-plus', 'qwen-max', 'qwen3-235b-a22b', 'qwq-plus', 'deepseek-r1'],
  },
  {
    id: 'tencent-hunyuan',
    label: '腾讯云混元 / 知识引擎兼容 API',
    shortName: '腾讯云',
    baseUrl: 'https://api.hunyuan.cloud.tencent.com/v1',
    apiFormat: 'openai',
    requiresKey: true,
    docsUrl: 'https://cloud.tencent.com/document/product/1729/111007',
    modelIdHint: '混元原生填 hunyuan-turbos-latest / hunyuan-t1-latest；知识引擎 DeepSeek 请改地址为 api.lkeap.cloud.tencent.com/v1',
    suggestedModels: ['hunyuan-turbos-latest', 'hunyuan-t1-latest', 'hunyuan-pro'],
  },
  {
    id: 'volcengine',
    label: '火山方舟 / 豆包 Ark',
    shortName: '火山方舟',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    apiFormat: 'openai',
    requiresKey: true,
    docsUrl: 'https://www.volcengine.com/docs/82379',
    modelIdHint: '部分账号需填写推理接入点 ID（形如 ep-2025xxxx）或直接点击拉取远端列表',
    suggestedModels: ['doubao-seed-1-6-thinking', 'deepseek-r1-250528', 'deepseek-v3-250324'],
  },
  {
    id: 'zhipu',
    label: '智谱 AI 开放平台 (GLM)',
    shortName: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    apiFormat: 'openai',
    requiresKey: true,
    docsUrl: 'https://bigmodel.cn/dev/api',
    suggestedModels: ['glm-4.5', 'glm-4-plus', 'glm-z1-air'],
  },
  {
    id: 'moonshot',
    label: '月之暗面 Moonshot / Kimi',
    shortName: 'Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    apiFormat: 'openai',
    requiresKey: true,
    docsUrl: 'https://platform.moonshot.cn/docs',
    suggestedModels: ['kimi-k2-0711-preview', 'moonshot-v1-128k'],
  },
  {
    id: 'minimax',
    label: 'MiniMax 开放平台',
    shortName: 'MiniMax',
    baseUrl: 'https://api.minimaxi.com/v1',
    apiFormat: 'openai',
    requiresKey: true,
    docsUrl: 'https://platform.minimaxi.com/document',
    suggestedModels: ['MiniMax-M1', 'MiniMax-Text-01'],
  },
  {
    id: 'siliconflow',
    label: '硅基流动 SiliconFlow',
    shortName: 'SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    apiFormat: 'openai',
    requiresKey: true,
    docsUrl: 'https://docs.siliconflow.cn/',
    suggestedModels: ['deepseek-ai/DeepSeek-R1', 'deepseek-ai/DeepSeek-V3', 'Qwen/Qwen3-32B'],
  },
  {
    id: 'openrouter',
    label: 'OpenRouter 聚合网关',
    shortName: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    apiFormat: 'openai',
    requiresKey: true,
    docsUrl: 'https://openrouter.ai/docs',
    suggestedModels: ['anthropic/claude-sonnet-4', 'openai/gpt-4.1', 'deepseek/deepseek-r1'],
  },
  {
    id: 'ollama',
    label: 'Ollama 本地私有服务（免 API Key）',
    shortName: 'Ollama 本地',
    baseUrl: 'http://127.0.0.1:11434/v1',
    apiFormat: 'openai',
    requiresKey: false,
    docsUrl: 'https://ollama.com/library',
    suggestedModels: ['qwen3:8b', 'deepseek-r1:8b', 'llama3.2'],
  },
  {
    id: 'lmstudio',
    label: 'LM Studio 本地私有服务（免 API Key）',
    shortName: 'LM Studio',
    baseUrl: 'http://127.0.0.1:1234/v1',
    apiFormat: 'openai',
    requiresKey: false,
    docsUrl: 'https://lmstudio.ai/docs',
    suggestedModels: [],
  },
  {
    id: 'custom',
    label: '自定义 OpenAI / Anthropic 兼容网关',
    shortName: '自定义',
    baseUrl: '',
    apiFormat: 'openai',
    requiresKey: true,
    docsUrl: 'https://platform.openai.com/docs/api-reference/chat',
    suggestedModels: [],
  },
];

export const BUILTIN_SKILL_COMMANDS: SkillCommand[] = [
  {
    command: '/init',
    label: '初始化项目记忆 (WORKBUDDY.md)',
    description: '扫描当前工作区架构、脚本与规范，自动生成或更新项目记忆文件 WORKBUDDY.md',
    systemPrompt:
      '请先调用工作区扫描与读文件工具了解当前项目的目录结构、技术栈、依赖配置与核心模块，然后整理出一份精炼实用的项目上下文文档并写入工作区根目录 `WORKBUDDY.md`（若处于只读/计划模式，则先完整输出文档内容供用户确认）。',
  },
  {
    command: '/plan',
    label: '拆解结构化执行计划',
    description: '只读调研现状并调用任务规划工具生成分步 Todo 计划表，待确认后执行',
    systemPrompt:
      '请先通过只读工具充分调研需求与现状，然后调用 `update_task_plan` 生成清晰的分步执行计划（含目标、关键步骤、涉及文件与验证标准），并用结构化中文向用户呈现方案等待确认。',
  },
  {
    command: '/html',
    label: '生成可交互单文件网页',
    description: '输出单文件 HTML/CSS/SVG/JS 交付件，自动落盘并在右侧沙箱实时预览',
    systemPrompt:
      '你是资深前端设计工程师。请使用原生单文件 HTML、CSS 和 SVG/JS 实现高完成度、审美克制、交互流畅的页面，将完整可离线运行的源码放在 ```html 代码块中（确保闭合完整）。',
  },
  {
    command: '/review',
    label: '深度代码审查与排障',
    description: '结合本地检索与读文件工具定位真实 Bug、安全隐患与架构问题',
    systemPrompt:
      '请作为资深代码审查专家，先调用本地检索与读文件工具查证真实代码，再按严重程度（高/中/低）列出确凿问题、对应文件路径与行号，以及可直接落地的修复方案。',
  },
  {
    command: '/research',
    label: '联网深度调研与报告',
    description: '调用联网搜索与网页抓取工具汇总多源资料，输出结构化调研报告',
    systemPrompt:
      '请作为行业与技术调研专家，优先调用 `web_search` 和 `fetch_webpage` 检索核实一手信息与公开文档，归纳对比核心事实、附带参考链接并输出结论清晰的中文报告。',
  },
  {
    command: '/report',
    label: '周报与文档结构化整理',
    description: '将零散进展或工作区改动提炼为清晰的工作周报或技术方案',
    systemPrompt:
      '请将素材整理为结构清晰的中文工作周报或技术文档，包含：核心交付、关键数据/改动点、风险与阻塞、下阶段计划。表达克制客观，避免空话。',
  },
  {
    command: '/kb',
    label: '基于本地知识库问答',
    description: '调用知识库检索工具召回已索引文档片段，严格依据内部资料作答',
    systemPrompt:
      '请先调用 `search_knowledge_base` 检索本地已索引知识库，优先依据召回的文档片段回答用户问题，明确标明信息来自哪份文档；若知识库中无相关内容，请如实告知不要臆造。',
  },
];

// Backward-compatible export alias
export const SKILL_COMMANDS = BUILTIN_SKILL_COMMANDS;

export function inferModelFamily(vendorId?: string, modelId?: string): ModelFamily {
  const s = `${vendorId || ''} ${modelId || ''}`.toLowerCase();
  if (s.includes('deepseek')) return 'deepseek';
  if (s.includes('hunyuan') || s.includes('tencent')) return 'hy';
  if (s.includes('minimax')) return 'minimax';
  if (s.includes('glm') || s.includes('zhipu')) return 'glm';
  if (s.includes('claude') || s.includes('anthropic')) return 'anthropic';
  if (s.includes('gemini')) return 'gemini';
  if (s.includes('ollama') || s.includes('lmstudio')) return 'ollama';
  if (s.includes('qwen') || s.includes('qwq')) return 'qwen';
  if (s.includes('openai') || s.includes('gpt') || /\bo[134]\b/.test(s)) return 'openai';
  return 'custom';
}

export function inferSupportsThinking(modelId?: string, vendorId?: string): boolean {
  const s = `${vendorId || ''} ${modelId || ''}`.toLowerCase();
  return /reasoner|r1|flash|qwq|think|qwen3|o1|o3|o4|t1|z1|m1|claude-3-7|claude-sonnet-4|claude-opus-4|gemini-2\.5/.test(
    s
  );
}
