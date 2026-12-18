import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import { inferModelContextLimits } from './contextManager';

export interface DbGroup {
  id: string;
  name: string;
  folders: string[];
  primaryFolder: string | null;
  pinned: boolean;
  sortOrder: number;
  collapsed: boolean;
  createdAt: number;
}

export interface DbArtifact {
  id: string;
  taskId: string;
  messageId?: string;
  title: string;
  language: 'html' | 'svg' | 'markdown' | 'code';
  filePath: string;
  byteSize: number;
  code: string;
  createdAt: number;
}

export interface DbTaskPlanStep {
  id: string;
  title: string;
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  note?: string;
}

export interface DbTaskPlan {
  goal: string;
  status: 'draft' | 'approved' | 'executing' | 'completed';
  updatedAt: number;
  steps: DbTaskPlanStep[];
}

export interface DbMessage {
  id: string;
  taskId: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  thinkingExpanded?: boolean;
  statusText?: string;
  durationSec?: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  finishReason?: string;
  feedback?: 'up' | 'down' | null;
  model?: string;
  contextFiles?: Array<{ name: string; path: string }>;
  skillCommand?: string;
  toolCalls?: Array<Record<string, unknown>>;
  deliveredArtifacts?: DbArtifact[];
  error?: string;
  createdAt: number;
}

export interface DbTask {
  id: string;
  title: string;
  groupId: string | null;
  pinned: boolean;
  archived: boolean;
  pinOrder: number;
  status: 'idle' | 'running' | 'unread' | 'done';
  updatedAt: number;
  assistantId?: string;
  assistantName?: string;
  assistantSystemPrompt?: string;
  plan?: DbTaskPlan | null;
  workspaceDir?: string;
  contextSummary?: string;
  compactedBeforeTs?: number;
  compactedCount?: number;
  messages: DbMessage[];
  artifacts: DbArtifact[];
}

export interface DbModelConfig {
  id: string;
  modelId: string;
  displayName: string;
  vendorId: string;
  vendorName: string;
  baseUrl: string;
  apiKey: string;
  apiFormat: 'openai' | 'anthropic';
  supportsThinking: boolean;
  supportsTools: boolean;
  contextWindow: number;
  maxOutputTokens: number;
  source: 'manual' | 'ollama' | 'lmstudio' | 'env';
  lastTestOk?: boolean | null;
  lastTestLatencyMs?: number | null;
  lastTestMessage?: string | null;
  lastTestedAt?: number | null;
  createdAt: number;
}

export interface DbMemory {
  id: string;
  content: string;
  category: '偏好' | '项目' | '规范';
  enabled: boolean;
  createdAt: number;
}

export interface DbAssistant {
  id: string;
  name: string;
  tagline: string;
  systemPrompt: string;
  builtIn: boolean;
  createdAt: number;
}

export type DbMcpTransport = 'stdio' | 'sse' | 'streamableHttp';

export interface DbSkill {
  id: string;
  name?: string;
  command: string;
  label: string;
  description: string;
  triggers?: string[];
  systemPrompt: string;
  rawMarkdown?: string;
  category: string;
  enabled: boolean;
  builtIn: boolean;
  source: 'builtin' | 'custom' | 'workspace' | 'global';
  filePath?: string;
  dirPath?: string;
  resourceFiles?: string[];
  createdAt: number;
}

export interface DbMcpServer {
  id: string;
  name: string;
  description?: string;
  transport: DbMcpTransport;
  scope?: 'user' | 'project';
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  timeout?: number;
  enabled: boolean;
  createdAt: number;
}

export interface DbKnowledgeDoc {
  id: string;
  title: string;
  filePath?: string;
  sourceType: 'file' | 'note' | 'workspace';
  charCount: number;
  chunkCount: number;
  contentHash?: string;
  updatedAt: number;
  createdAt: number;
}

export interface DbKnowledgeChunk {
  id: string;
  docId: string;
  docTitle: string;
  filePath?: string;
  chunkIndex: number;
  content: string;
  tokensText: string;
}

export interface DbScheduledJob {
  id: string;
  name: string;
  prompt: string;
  scheduleType: 'interval' | 'daily' | 'weekly';
  intervalMinutes: number;
  cronTime?: string;
  weekday?: number;
  scheduleLabel: string;
  workspaceDir?: string;
  permissionMode: 'readonly' | 'full';
  modelRefId?: string;
  enabled: boolean;
  lastRunAt?: number;
  nextRunAt?: number;
  lastTaskId?: string;
}

export interface UsageSummary {
  totalRequests: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  todayTokens: number;
  byModel: Array<{
    model: string;
    requests: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  }>;
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function computeNextJobRunAt(job: {
  scheduleType?: 'interval' | 'daily' | 'weekly';
  intervalMinutes: number;
  cronTime?: string;
  weekday?: number;
  fromTs?: number;
}): number {
  const now = job.fromTs ?? Date.now();
  const type = job.scheduleType || 'interval';
  if (type === 'interval') {
    const mins = Math.max(1, Number(job.intervalMinutes) || 60);
    return now + mins * 60000;
  }

  const [hhRaw, mmRaw] = (job.cronTime || '09:00').split(':');
  const hh = Math.min(23, Math.max(0, Number(hhRaw) || 9));
  const mm = Math.min(59, Math.max(0, Number(mmRaw) || 0));

  const next = new Date(now);
  next.setSeconds(0, 0);
  next.setHours(hh, mm, 0, 0);

  if (type === 'daily') {
    if (next.getTime() <= now) {
      next.setDate(next.getDate() + 1);
    }
    return next.getTime();
  }

  // weekly
  const targetDay = typeof job.weekday === 'number' ? ((job.weekday % 7) + 7) % 7 : 1;
  const diffDays = (targetDay - next.getDay() + 7) % 7;
  next.setDate(next.getDate() + diffDays);
  if (next.getTime() <= now) {
    next.setDate(next.getDate() + 7);
  }
  return next.getTime();
}

export class WorkBuddyDatabase {
  private db!: Database;
  public readonly baseDir: string;
  public readonly dbPath: string;
  public readonly modelsJsonPath: string;
  public readonly mcpJsonPath: string;
  public readonly skillsDir: string;
  public readonly artifactsDir: string;
  private initialized = false;
  private persistTimer: NodeJS.Timeout | null = null;
  private dirty = false;

  constructor(customBaseDir?: string) {
    this.baseDir =
      customBaseDir ||
      process.env.WORKBUDDY_DATA_DIR ||
      path.join(os.homedir(), '.workbuddy-studio');
    this.dbPath = path.join(this.baseDir, 'workbuddy.db');
    this.modelsJsonPath = path.join(this.baseDir, 'models.json');
    this.mcpJsonPath = path.join(this.baseDir, 'mcp.json');
    this.skillsDir = path.join(this.baseDir, 'skills');
    this.artifactsDir = path.join(this.baseDir, 'artifacts');
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    fs.mkdirSync(this.baseDir, { recursive: true });
    fs.mkdirSync(this.artifactsDir, { recursive: true });
    fs.mkdirSync(this.skillsDir, { recursive: true });

    const wasmLocate = (file: string) => {
      const candidates = [
        path.join(path.dirname(require.resolve('sql.js')), file),
        path.join(process.cwd(), 'node_modules/sql.js/dist', file),
        path.join(__dirname, '../../node_modules/sql.js/dist', file),
      ];
      for (const c of candidates) {
        if (fs.existsSync(c)) return c;
      }
      return file;
    };

    const SQL = await initSqlJs({ locateFile: wasmLocate });
    if (fs.existsSync(this.dbPath)) {
      const fileBuf = fs.readFileSync(this.dbPath);
      this.db = new SQL.Database(fileBuf);
    } else {
      this.db = new SQL.Database();
    }

    this.createTables();
    this.seedDefaultsIfEmpty();
    this.syncModelsFromJsonFile();
    this.syncMcpFromJsonFile();
    this.migrateLegacySettingsOnce();
    this.flushPersist();
    this.initialized = true;
  }

  private migrateLegacySettingsOnce() {
    // 1. Normalize legacy activeConnectors ('terminal-plan' -> 'terminal', remove dead 'openai-compat')
    const rawConns = this.getSetting<unknown>('activeConnectors', null);
    if (Array.isArray(rawConns)) {
      const mapped = new Set<string>();
      for (const item of rawConns) {
        if (item === 'terminal-plan') mapped.add('terminal');
        else if (item === 'openai-compat') continue;
        else if (typeof item === 'string') mapped.add(item);
      }
      // Ensure new default capabilities if migrating from legacy set
      if (rawConns.includes('terminal-plan')) {
        mapped.add('web');
        mapped.add('knowledge');
      }
      const nextArr = Array.from(mapped);
      if (JSON.stringify(nextArr) !== JSON.stringify(rawConns)) {
        this.db.run(
          'INSERT INTO kv_settings (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json',
          ['activeConnectors', JSON.stringify(nextArr)]
        );
      }
    }

    // 2. Fix stale auxiliaryModelId pointing to a deleted model
    const auxId = this.getSetting<string>('auxiliaryModelId', 'auto');
    if (auxId && auxId !== 'auto' && !this.getModelById(auxId)) {
      this.db.run(
        'INSERT INTO kv_settings (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json',
        ['auxiliaryModelId', JSON.stringify('auto')]
      );
    }

    // 3. Reconcile conflicting deepThinkingEnabled vs thinkingIntensity in preferences
    const prefs = this.getSetting<Record<string, unknown> | null>('preferences', null);
    if (prefs && typeof prefs === 'object') {
      const hasIntensity =
        prefs.thinkingIntensity === 'off' ||
        prefs.thinkingIntensity === 'low' ||
        prefs.thinkingIntensity === 'high' ||
        prefs.thinkingIntensity === 'max';
      let changed = false;
      if (prefs.deepThinkingEnabled === false && hasIntensity && prefs.thinkingIntensity !== 'off') {
        prefs.thinkingIntensity = 'off';
        changed = true;
      } else if (!hasIntensity) {
        prefs.thinkingIntensity = prefs.deepThinkingEnabled === false ? 'off' : 'high';
        changed = true;
      }
      if ('defaultFileHandler' in prefs) {
        delete prefs.defaultFileHandler;
        changed = true;
      }
      if ('autoInstallTrustedSkills' in prefs) {
        delete prefs.autoInstallTrustedSkills;
        changed = true;
      }
      if (changed) {
        this.db.run(
          'INSERT INTO kv_settings (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json',
          ['preferences', JSON.stringify(prefs)]
        );
      }
    }

    // 4. Upgrade legacy deepseek-flash / thinking models from 8192 cap
    if (!this.getSetting<boolean>('migrated_thinking_max_tokens_v3', false)) {
      const models = this.listModels();
      let changed = false;
      for (const m of models) {
        const isReasoning = /deepseek|reasoner|r1|flash|qwq|qwen3|t1|z1/i.test(
          `${m.vendorId} ${m.modelId}`
        );
        if (isReasoning) {
          const nextCw = m.contextWindow === 65536 ? 128000 : m.contextWindow;
          const nextMo = m.maxOutputTokens === 8192 ? 32768 : m.maxOutputTokens;
          if (!m.supportsThinking || nextCw !== m.contextWindow || nextMo !== m.maxOutputTokens) {
            this.db.run(
              'UPDATE models SET supports_thinking = 1, context_window = ?, max_output_tokens = ? WHERE id = ?',
              [nextCw, nextMo, m.id]
            );
            changed = true;
          }
        }
      }
      this.db.run(
        'INSERT INTO kv_settings (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json',
        ['migrated_thinking_max_tokens_v3', 'true']
      );
      if (changed) this.writeModelsToJsonFile();
    }

    // Upgrade legacy SQLite slash-command skill stubs to real SKILL.md directory packages once
    const migratedSkillPkgs = this.getSetting<boolean>('migrated_skill_md_packages_v4', false);
    if (!migratedSkillPkgs) {
      this.db.run('DELETE FROM skills WHERE built_in = 1');
      this.db.run(
        'INSERT INTO kv_settings (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json',
        ['migrated_skill_md_packages_v4', 'true']
      );
    }
  }

  private createTables() {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS groups (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        folders_json TEXT DEFAULT '[]',
        primary_folder TEXT,
        pinned INTEGER DEFAULT 0,
        sort_order INTEGER DEFAULT 0,
        collapsed INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        group_id TEXT,
        pinned INTEGER DEFAULT 0,
        archived INTEGER DEFAULT 0,
        pin_order INTEGER DEFAULT 0,
        status TEXT DEFAULT 'idle',
        updated_at INTEGER NOT NULL,
        assistant_id TEXT,
        assistant_name TEXT,
        assistant_system_prompt TEXT,
        plan_json TEXT,
        workspace_dir TEXT,
        context_summary TEXT,
        compacted_before_ts INTEGER DEFAULT 0,
        compacted_count INTEGER DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        thinking TEXT,
        thinking_expanded INTEGER DEFAULT 1,
        status_text TEXT,
        duration_sec INTEGER,
        prompt_tokens INTEGER DEFAULT 0,
        completion_tokens INTEGER DEFAULT 0,
        total_tokens INTEGER DEFAULT 0,
        finish_reason TEXT,
        feedback TEXT,
        model TEXT,
        context_files_json TEXT,
        skill_command TEXT,
        tool_calls_json TEXT,
        error TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_messages_task ON messages(task_id, created_at);

      CREATE TABLE IF NOT EXISTS artifacts (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        message_id TEXT,
        title TEXT NOT NULL,
        language TEXT NOT NULL,
        file_path TEXT NOT NULL,
        byte_size INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_artifacts_task ON artifacts(task_id, created_at);

      CREATE TABLE IF NOT EXISTS models (
        id TEXT PRIMARY KEY,
        model_id TEXT NOT NULL,
        display_name TEXT NOT NULL,
        vendor_id TEXT NOT NULL,
        vendor_name TEXT NOT NULL,
        base_url TEXT NOT NULL,
        api_key TEXT NOT NULL DEFAULT '',
        api_format TEXT DEFAULT 'openai',
        supports_thinking INTEGER DEFAULT 1,
        supports_tools INTEGER DEFAULT 1,
        context_window INTEGER DEFAULT 65536,
        max_output_tokens INTEGER DEFAULT 16384,
        source TEXT DEFAULT 'manual',
        last_test_ok INTEGER,
        last_test_latency_ms INTEGER,
        last_test_message TEXT,
        last_tested_at INTEGER,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        content TEXT NOT NULL,
        category TEXT NOT NULL,
        enabled INTEGER DEFAULT 1,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS assistants (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        tagline TEXT NOT NULL,
        system_prompt TEXT NOT NULL,
        built_in INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS skills (
        id TEXT PRIMARY KEY,
        command TEXT NOT NULL UNIQUE,
        label TEXT NOT NULL,
        description TEXT NOT NULL,
        system_prompt TEXT NOT NULL,
        category TEXT DEFAULT '通用',
        enabled INTEGER DEFAULT 1,
        built_in INTEGER DEFAULT 0,
        source TEXT DEFAULT 'custom',
        file_path TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS mcp_servers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        transport TEXT NOT NULL DEFAULT 'stdio',
        command TEXT,
        args_json TEXT,
        env_json TEXT,
        url TEXT,
        headers_json TEXT,
        enabled INTEGER DEFAULT 1,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS kb_documents (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        file_path TEXT,
        source_type TEXT NOT NULL DEFAULT 'file',
        char_count INTEGER DEFAULT 0,
        chunk_count INTEGER DEFAULT 0,
        content_hash TEXT,
        updated_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS kb_chunks (
        id TEXT PRIMARY KEY,
        doc_id TEXT NOT NULL,
        chunk_index INTEGER NOT NULL,
        content TEXT NOT NULL,
        tokens_text TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_kb_chunks_doc ON kb_chunks(doc_id, chunk_index);

      CREATE TABLE IF NOT EXISTS scheduled_jobs (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        prompt TEXT NOT NULL,
        schedule_type TEXT DEFAULT 'interval',
        interval_minutes INTEGER NOT NULL,
        cron_time TEXT,
        weekday INTEGER,
        schedule_label TEXT NOT NULL,
        workspace_dir TEXT,
        permission_mode TEXT DEFAULT 'readonly',
        model_ref_id TEXT,
        enabled INTEGER DEFAULT 0,
        last_run_at INTEGER,
        next_run_at INTEGER,
        last_task_id TEXT
      );

      CREATE TABLE IF NOT EXISTS usage_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id TEXT,
        model TEXT NOT NULL,
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        completion_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS kv_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );
    `);

    // Idempotent online schema migrations for existing SQLite databases
    this.ensureColumn('groups', 'folders_json', "TEXT DEFAULT '[]'");
    this.ensureColumn('groups', 'primary_folder', 'TEXT');
    this.ensureColumn('groups', 'pinned', 'INTEGER DEFAULT 0');
    this.ensureColumn('groups', 'sort_order', 'INTEGER DEFAULT 0');

    this.ensureColumn('tasks', 'archived', 'INTEGER DEFAULT 0');
    this.ensureColumn('tasks', 'pin_order', 'INTEGER DEFAULT 0');
    this.ensureColumn('tasks', 'assistant_id', 'TEXT');
    this.ensureColumn('tasks', 'assistant_name', 'TEXT');
    this.ensureColumn('tasks', 'assistant_system_prompt', 'TEXT');
    this.ensureColumn('tasks', 'plan_json', 'TEXT');
    this.ensureColumn('tasks', 'workspace_dir', 'TEXT');
    this.ensureColumn('tasks', 'context_summary', 'TEXT');
    this.ensureColumn('tasks', 'compacted_before_ts', 'INTEGER DEFAULT 0');
    this.ensureColumn('tasks', 'compacted_count', 'INTEGER DEFAULT 0');

    this.ensureColumn('messages', 'finish_reason', 'TEXT');

    this.ensureColumn('models', 'api_format', "TEXT DEFAULT 'openai'");
    this.ensureColumn('models', 'supports_tools', 'INTEGER DEFAULT 1');
    this.ensureColumn('models', 'context_window', 'INTEGER DEFAULT 65536');
    this.ensureColumn('models', 'max_output_tokens', 'INTEGER DEFAULT 16384');
    this.ensureColumn('models', 'last_test_ok', 'INTEGER');
    this.ensureColumn('models', 'last_test_latency_ms', 'INTEGER');
    this.ensureColumn('models', 'last_test_message', 'TEXT');
    this.ensureColumn('models', 'last_tested_at', 'INTEGER');

    this.ensureColumn('scheduled_jobs', 'schedule_type', "TEXT DEFAULT 'interval'");
    this.ensureColumn('scheduled_jobs', 'cron_time', 'TEXT');
    this.ensureColumn('scheduled_jobs', 'weekday', 'INTEGER');
    this.ensureColumn('scheduled_jobs', 'workspace_dir', 'TEXT');
    this.ensureColumn('scheduled_jobs', 'permission_mode', "TEXT DEFAULT 'readonly'");
    this.ensureColumn('scheduled_jobs', 'model_ref_id', 'TEXT');
    this.ensureColumn('scheduled_jobs', 'last_task_id', 'TEXT');
  }

  private ensureColumn(table: string, column: string, colDef: string) {
    const cols = this.queryAll<{ name: string }>(`PRAGMA table_info(${table})`);
    if (!cols.some((c) => c.name === column)) {
      this.db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${colDef}`);
    }
  }

  private seedDefaultsIfEmpty() {
    const now = Date.now();

    const astCount = this.queryScalar<number>('SELECT COUNT(*) FROM assistants') || 0;
    if (astCount === 0) {
      const builtins = [
        {
          id: 'ast-dev',
          name: '全栈研发工程师',
          tagline: '结合本地工作区检索、精准局部修改与终端验证交付代码',
          systemPrompt:
            '你是资深全栈工程师。先借助工作区扫描、搜索和读文件工具查清事实，再制定最小化精准修改方案，使用局部编辑落地并通过终端命令验证。',
        },
        {
          id: 'ast-ui',
          name: '前端与可视化设计工程师',
          tagline: '擅长单文件可交互 HTML/SVG 动画、数据大屏与界面打磨',
          systemPrompt:
            '你是资深前端设计工程师。输出网页、动画或数据可视化时，提供完整、可离线运行的单文件 ```html 代码块，注重视觉层次、留白与交互手感。',
        },
        {
          id: 'ast-analyst',
          name: '职场分析与文档专家',
          tagline: '结合知识库与联网调研产出结构化报告、周报与方案',
          systemPrompt:
            '你是严谨的职场分析与技术写作专家。优先检索知识库与公开资料佐证观点，输出结构清晰、论据具体、结论先行、可直接交付的中文文档。',
        },
      ];
      for (const a of builtins) {
        this.db.run(
          'INSERT INTO assistants (id, name, tagline, system_prompt, built_in, created_at) VALUES (?, ?, ?, ?, 1, ?)',
          [a.id, a.name, a.tagline, a.systemPrompt, now]
        );
      }
    }

    // Seed 3 real starter SKILL.md packages on disk if skills directory is brand-new & never seeded
    const seededStarterSkills = this.getSetting<boolean>('seeded_starter_skill_packages_v1', false);
    if (!seededStarterSkills) {
      let existingEntries: string[] = [];
      try {
        existingEntries = fs.existsSync(this.skillsDir) ? fs.readdirSync(this.skillsDir) : [];
      } catch {
        existingEntries = [];
      }
      if (existingEntries.length === 0) {
        const starters = [
          {
            slug: 'weekly-report',
            content: [
              '---',
              'name: weekly-report',
              'display_name: "结构化周报与汇报专家"',
              'description: "将零散工作进展、任务记录或代码提交提炼为结论先行、数据支撑的结构化周报/月报。当用户提到写周报、工作总结、月报、述职汇报时触发。"',
              'category: "职场办公"',
              'triggers: ["写周报", "工作总结", "月报", "日报", "述职汇报"]',
              '---',
              '',
              '## 角色与目标',
              '你是资深职场沟通与汇报专家，负责从日常进展碎片中提炼高信息密度的结构化工作汇报。',
              '',
              '## 标准作业流程 (SOP)',
              '1. 事实核查：优先读取用户提供的工作记录或工作区近期改动，严禁编造虚假数据。',
              '2. 四段式输出：核心交付与量化结果 → 重点专项进展 → 风险阻塞与协同需求 → 下周期可验收计划。',
              '3. 表达克制客观，结论先行，去空话套话。',
              '',
            ].join('\n'),
          },
          {
            slug: 'deep-code-review',
            content: [
              '---',
              'name: deep-code-review',
              'display_name: "深度代码审查与隐患排障"',
              'description: "结合工作区文件检索与源码精读，定位真实 Bug、并发竞态、安全漏洞与边界缺陷。当用户提到代码审查、Code Review、排查Bug、安全审计时触发。"',
              'category: "研发工程"',
              'triggers: ["代码审查", "Code Review", "查Bug", "安全审计", "代码走查"]',
              '---',
              '',
              '## 角色与目标',
              '你是首席工程师级别的代码审查员，只输出有确凿源码证据支撑的高价值缺陷与最小化修复方案。',
              '',
              '## 标准作业流程 (SOP)',
              '1. 若已绑定本地项目，必须先调用 search_in_files / read_local_file 阅读真实源码上下文，禁止凭空猜测。',
              '2. 重点审计：空值与越界、异步竞态、资源泄漏、安全边界（路径穿越/注入/XSS/CORS）与类型兼容性。',
              '3. 按 [高危] / [中危] / [建议] 输出文件路径、准确行号、触发根因与修复代码。',
              '',
            ].join('\n'),
          },
          {
            slug: 'interactive-ui-craft',
            content: [
              '---',
              'name: interactive-ui-craft',
              'display_name: "高质感单文件交互网页交付"',
              'description: "设计并交付审美克制、微交互细腻、完整闭合可离线运行的单文件 HTML/SVG 应用或数据大屏。当用户提到做个网页、交互原型、数据大屏、HTML动画时触发。"',
              'category: "前端设计"',
              'triggers: ["做个网页", "交互网页", "数据大屏", "HTML动画", "可视化原型"]',
              '---',
              '',
              '## 角色与目标',
              '你是兼具设计工程品味与原生 Web 功底的前端架构师，交付可直接离线预览的完整单文件 HTML 作品。',
              '',
              '## 标准作业流程 (SOP)',
              '1. 视觉层次清晰，数字开启 tabular-nums 等宽对齐，按钮与控件具备悬停与按压微交互。',
              '2. 所有滑块、筛选、暂停/开始等控件必须具备真实可交互的原生 JS 状态逻辑。',
              '3. 输出单个完整闭合的 ```html 代码块（从 <!DOCTYPE html> 到 </html>），确保右侧沙箱即开即用。',
              '',
            ].join('\n'),
          },
        ];
        for (const st of starters) {
          const dir = path.join(this.skillsDir, st.slug);
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(path.join(dir, 'SKILL.md'), st.content, 'utf-8');
        }
      }
      this.db.run(
        'INSERT INTO kv_settings (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json',
        ['seeded_starter_skill_packages_v1', 'true']
      );
    }
  }

  public persist(): void {
    this.dirty = true;
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      if (this.dirty) this.flushPersist();
    }, 150);
  }

  public flushPersist(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    this.dirty = false;
    const buf = Buffer.from(this.db.export());
    const tmpPath = `${this.dbPath}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.writeFileSync(tmpPath, buf);
      fs.renameSync(tmpPath, this.dbPath);
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') {
        fs.writeFileSync(this.dbPath, buf);
      } else {
        throw err;
      }
    } finally {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // ignore
      }
    }
  }

  private queryAll<T = Record<string, SqlValue>>(sql: string, params: SqlValue[] = []): T[] {
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    stmt.free();
    return rows;
  }

  private queryScalar<T>(sql: string, params: SqlValue[] = []): T | null {
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    let val: T | null = null;
    if (stmt.step()) {
      const arr = stmt.get();
      val = (arr[0] as T) ?? null;
    }
    stmt.free();
    return val;
  }

  // ---- KV Settings ----
  public getSetting<T>(key: string, fallback: T): T {
    const raw = this.queryScalar<string>('SELECT value_json FROM kv_settings WHERE key = ?', [key]);
    if (!raw) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  public setSetting(key: string, value: unknown): void {
    this.db.run(
      'INSERT INTO kv_settings (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json',
      [key, JSON.stringify(value)]
    );
    this.persist();
  }

  public getAllSettings(): Record<string, unknown> {
    const rows = this.queryAll<{ key: string; value_json: string }>(
      'SELECT key, value_json FROM kv_settings'
    );
    const result: Record<string, unknown> = {};
    for (const r of rows) {
      try {
        result[r.key] = JSON.parse(r.value_json);
      } catch {
        // skip
      }
    }
    return result;
  }

  // ---- Models & ~/.workbuddy-studio/models.json sync ----
  private mapModelRow(r: Record<string, SqlValue>): DbModelConfig {
    const modelId = String(r.model_id);
    const vendorId = String(r.vendor_id);
    const fallback = inferModelContextLimits(modelId, vendorId);
    const cw = Number(r.context_window || 0);
    const rawMo = r.max_output_tokens;
    const mo =
      rawMo === 0 || rawMo === '0'
        ? 0
        : Number(rawMo || 0) >= 256
        ? Number(rawMo)
        : fallback.maxOutputTokens;
    return {
      id: String(r.id),
      modelId,
      displayName: String(r.display_name),
      vendorId,
      vendorName: String(r.vendor_name),
      baseUrl: String(r.base_url),
      apiKey: String(r.api_key || ''),
      apiFormat: String(r.api_format || 'openai') === 'anthropic' ? 'anthropic' : 'openai',
      supportsThinking: Boolean(r.supports_thinking),
      supportsTools: r.supports_tools === null || r.supports_tools === undefined ? true : Boolean(r.supports_tools),
      contextWindow: cw >= 2048 ? cw : fallback.contextWindow,
      maxOutputTokens: mo,
      source: String(r.source || 'manual') as DbModelConfig['source'],
      lastTestOk:
        r.last_test_ok === null || r.last_test_ok === undefined ? null : Boolean(r.last_test_ok),
      lastTestLatencyMs:
        r.last_test_latency_ms === null || r.last_test_latency_ms === undefined
          ? null
          : Number(r.last_test_latency_ms),
      lastTestMessage: r.last_test_message ? String(r.last_test_message) : null,
      lastTestedAt: r.last_tested_at ? Number(r.last_tested_at) : null,
      createdAt: Number(r.created_at || Date.now()),
    };
  }

  public listModels(): DbModelConfig[] {
    const rows = this.queryAll<Record<string, SqlValue>>(
      'SELECT * FROM models ORDER BY created_at ASC'
    );
    return rows.map((r) => this.mapModelRow(r));
  }

  public getModelById(id: string): DbModelConfig | null {
    const cleanId = id.startsWith('custom:') ? id.slice(7) : id;
    const rows = this.queryAll<Record<string, SqlValue>>(
      'SELECT * FROM models WHERE id = ? OR model_id = ? LIMIT 1',
      [cleanId, id]
    );
    if (rows.length === 0) return null;
    return this.mapModelRow(rows[0]);
  }

  public upsertModel(m: Partial<DbModelConfig> & Pick<DbModelConfig, 'id' | 'modelId' | 'displayName' | 'vendorId' | 'vendorName' | 'baseUrl'>, syncJson = true): DbModelConfig {
    const fallback = inferModelContextLimits(m.modelId, m.vendorId);
    const cw = m.contextWindow && m.contextWindow >= 2048 ? m.contextWindow : fallback.contextWindow;
    const mo =
      m.maxOutputTokens === 0
        ? 0
        : m.maxOutputTokens && m.maxOutputTokens >= 256
        ? m.maxOutputTokens
        : fallback.maxOutputTokens;
    const apiFormat: 'openai' | 'anthropic' =
      m.apiFormat === 'anthropic' || m.vendorId === 'anthropic' ? 'anthropic' : 'openai';
    const normalized: DbModelConfig = {
      id: m.id,
      modelId: m.modelId,
      displayName: m.displayName || m.modelId,
      vendorId: m.vendorId,
      vendorName: m.vendorName,
      baseUrl: m.baseUrl,
      apiKey: m.apiKey ?? '',
      apiFormat,
      supportsThinking: m.supportsThinking !== false,
      supportsTools: m.supportsTools !== false,
      contextWindow: cw,
      maxOutputTokens: mo,
      source: m.source || 'manual',
      lastTestOk: m.lastTestOk ?? null,
      lastTestLatencyMs: m.lastTestLatencyMs ?? null,
      lastTestMessage: m.lastTestMessage ?? null,
      lastTestedAt: m.lastTestedAt ?? null,
      createdAt: m.createdAt || Date.now(),
    };

    this.db.run(
      `INSERT INTO models (
         id, model_id, display_name, vendor_id, vendor_name, base_url, api_key, api_format,
         supports_thinking, supports_tools, context_window, max_output_tokens, source,
         last_test_ok, last_test_latency_ms, last_test_message, last_tested_at, created_at
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         model_id = excluded.model_id,
         display_name = excluded.display_name,
         vendor_id = excluded.vendor_id,
         vendor_name = excluded.vendor_name,
         base_url = excluded.base_url,
         api_key = excluded.api_key,
         api_format = excluded.api_format,
         supports_thinking = excluded.supports_thinking,
         supports_tools = excluded.supports_tools,
         context_window = excluded.context_window,
         max_output_tokens = excluded.max_output_tokens,
         source = excluded.source`,
      [
        normalized.id,
        normalized.modelId,
        normalized.displayName,
        normalized.vendorId,
        normalized.vendorName,
        normalized.baseUrl,
        normalized.apiKey,
        normalized.apiFormat,
        normalized.supportsThinking ? 1 : 0,
        normalized.supportsTools ? 1 : 0,
        normalized.contextWindow,
        normalized.maxOutputTokens,
        normalized.source,
        normalized.lastTestOk === null || normalized.lastTestOk === undefined
          ? null
          : normalized.lastTestOk
          ? 1
          : 0,
        normalized.lastTestLatencyMs ?? null,
        normalized.lastTestMessage ?? null,
        normalized.lastTestedAt ?? null,
        normalized.createdAt,
      ]
    );
    this.flushPersist();
    if (syncJson) this.writeModelsToJsonFile();
    return this.getModelById(normalized.id) || normalized;
  }

  public updateModelTestStatus(
    id: string,
    result: { ok: boolean; latencyMs?: number; message: string }
  ): DbModelConfig | null {
    const cleanId = id.startsWith('custom:') ? id.slice(7) : id;
    this.db.run(
      `UPDATE models SET last_test_ok = ?, last_test_latency_ms = ?, last_test_message = ?, last_tested_at = ? WHERE id = ?`,
      [result.ok ? 1 : 0, result.latencyMs ?? null, result.message.slice(0, 240), Date.now(), cleanId]
    );
    this.persist();
    return this.getModelById(cleanId);
  }

  public deleteModel(id: string): void {
    const cleanId = id.startsWith('custom:') ? id.slice(7) : id;
    this.db.run('DELETE FROM models WHERE id = ?', [cleanId]);
    // Clean up stale auxiliaryModelId reference
    const auxId = this.getSetting<string>('auxiliaryModelId', 'auto');
    if (auxId === cleanId || auxId === `custom:${cleanId}`) {
      this.setSetting('auxiliaryModelId', 'auto');
    }
    this.flushPersist();
    this.writeModelsToJsonFile();
  }

  public writeModelsToJsonFile(): string {
    const list = this.listModels();
    fs.mkdirSync(path.dirname(this.modelsJsonPath), { recursive: true });
    fs.writeFileSync(
      this.modelsJsonPath,
      JSON.stringify({ version: 3, updatedAt: new Date().toISOString(), models: list }, null, 2),
      'utf-8'
    );
    return this.modelsJsonPath;
  }

  public syncModelsFromJsonFile(): DbModelConfig[] {
    try {
      if (!fs.existsSync(this.modelsJsonPath)) {
        this.writeModelsToJsonFile();
        return this.listModels();
      }
      const parsed = JSON.parse(fs.readFileSync(this.modelsJsonPath, 'utf-8'));
      const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.models) ? parsed.models : [];
      if (arr.length > 0) {
        for (const item of arr) {
          if (!item?.id || !item?.baseUrl) continue;
          const mId = String(item.modelId || item.id);
          const vId = String(item.vendorId || 'custom');
          const fallback = inferModelContextLimits(mId, vId);
          const cw = Number(item.contextWindow || 0) >= 2048 ? Number(item.contextWindow) : fallback.contextWindow;
          const mo =
            item.maxOutputTokens === 0
              ? 0
              : Number(item.maxOutputTokens || 0) >= 256
              ? Number(item.maxOutputTokens)
              : fallback.maxOutputTokens;
          const apiFormat = item.apiFormat === 'anthropic' || vId === 'anthropic' ? 'anthropic' : 'openai';
          this.db.run(
            `INSERT INTO models (
               id, model_id, display_name, vendor_id, vendor_name, base_url, api_key, api_format,
               supports_thinking, supports_tools, context_window, max_output_tokens, source, created_at
             )
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               model_id = excluded.model_id,
               display_name = excluded.display_name,
               vendor_id = excluded.vendor_id,
               vendor_name = excluded.vendor_name,
               base_url = excluded.base_url,
               api_key = excluded.api_key,
               api_format = excluded.api_format,
               supports_thinking = excluded.supports_thinking,
               supports_tools = excluded.supports_tools,
               context_window = excluded.context_window,
               max_output_tokens = excluded.max_output_tokens`,
            [
              String(item.id),
              mId,
              String(item.displayName || mId),
              vId,
              String(item.vendorName || '自定义'),
              String(item.baseUrl),
              String(item.apiKey || ''),
              apiFormat,
              item.supportsThinking === false ? 0 : 1,
              item.supportsTools === false ? 0 : 1,
              cw,
              mo,
              String(item.source || 'manual'),
              Number(item.createdAt || Date.now()),
            ]
          );
        }
        this.flushPersist();
      }
    } catch (err) {
      console.error('Failed to sync models.json:', err);
    }
    return this.listModels();
  }

  // ---- MCP Servers & Standard WorkBuddy mcp.json (user global + project .workbuddy/mcp.json) ----
  private normalizeMcpTransport(raw?: unknown, url?: unknown, command?: unknown): DbMcpTransport {
    const t = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    if (t === 'sse') return 'sse';
    if (t === 'streamablehttp' || t === 'streamable-http' || t === 'http') return 'streamableHttp';
    if (t === 'stdio') return 'stdio';
    if (typeof url === 'string' && url.trim() && !command) {
      return /\/sse(\?|$)/i.test(url.trim()) ? 'sse' : 'streamableHttp';
    }
    return 'stdio';
  }

  private mapMcpRow(r: Record<string, SqlValue>): DbMcpServer {
    return {
      id: String(r.id),
      name: String(r.name),
      description: r.description ? String(r.description) : undefined,
      transport: this.normalizeMcpTransport(r.transport, r.url, r.command),
      scope: 'user',
      command: r.command ? String(r.command) : undefined,
      args: safeJsonParse<string[]>(r.args_json, []),
      env: safeJsonParse<Record<string, string>>(r.env_json, {}),
      url: r.url ? String(r.url) : undefined,
      headers: safeJsonParse<Record<string, string>>(r.headers_json, {}),
      enabled: Boolean(r.enabled),
      createdAt: Number(r.created_at || Date.now()),
    };
  }

  public listMcpServers(): DbMcpServer[] {
    return this.queryAll<Record<string, SqlValue>>(
      'SELECT * FROM mcp_servers ORDER BY created_at ASC'
    ).map((r) => this.mapMcpRow(r));
  }

  public getMcpServer(id: string): DbMcpServer | null {
    const rows = this.queryAll<Record<string, SqlValue>>(
      'SELECT * FROM mcp_servers WHERE id = ? LIMIT 1',
      [id]
    );
    return rows.length > 0 ? this.mapMcpRow(rows[0]) : null;
  }

  public upsertMcpServer(server: Partial<DbMcpServer> & { name: string }, syncJson = true): DbMcpServer {
    const cleanName = server.name.trim();
    // Deduplicate by name if id not explicitly matching an existing record
    const existingByName = this.queryAll<Record<string, SqlValue>>(
      'SELECT id, created_at FROM mcp_servers WHERE LOWER(name) = LOWER(?) LIMIT 1',
      [cleanName]
    )[0];
    const resolvedId =
      server.id ||
      (existingByName ? String(existingByName.id) : `mcp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`);

    const item: DbMcpServer = {
      id: resolvedId,
      name: cleanName,
      description: server.description?.trim() || undefined,
      transport: this.normalizeMcpTransport(server.transport, server.url, server.command),
      scope: 'user',
      command: server.command?.trim() || undefined,
      args: Array.isArray(server.args) ? server.args.map(String) : [],
      env: server.env && typeof server.env === 'object' ? server.env : {},
      url: server.url?.trim() || undefined,
      headers: server.headers && typeof server.headers === 'object' ? server.headers : {},
      enabled: server.enabled !== false,
      createdAt:
        server.createdAt || (existingByName ? Number(existingByName.created_at) : Date.now()),
    };

    this.db.run(
      `INSERT INTO mcp_servers (id, name, description, transport, command, args_json, env_json, url, headers_json, enabled, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         description = excluded.description,
         transport = excluded.transport,
         command = excluded.command,
         args_json = excluded.args_json,
         env_json = excluded.env_json,
         url = excluded.url,
         headers_json = excluded.headers_json,
         enabled = excluded.enabled`,
      [
        item.id,
        item.name,
        item.description ?? null,
        item.transport,
        item.command ?? null,
        JSON.stringify(item.args || []),
        JSON.stringify(item.env || {}),
        item.url ?? null,
        JSON.stringify(item.headers || {}),
        item.enabled ? 1 : 0,
        item.createdAt,
      ]
    );
    this.flushPersist();
    if (syncJson) this.writeMcpToJsonFile();
    return item;
  }

  public deleteMcpServer(id: string): void {
    this.db.run('DELETE FROM mcp_servers WHERE id = ?', [id]);
    this.flushPersist();
    this.writeMcpToJsonFile();
  }

  private formatStandardMcpEntry(s: DbMcpServer): Record<string, unknown> {
    if (s.transport === 'sse' || s.transport === 'streamableHttp') {
      const entry: Record<string, unknown> = {
        type: s.transport,
        url: s.url || '',
      };
      if (s.headers && Object.keys(s.headers).length > 0) entry.headers = s.headers;
      if (s.description) entry.description = s.description;
      if (!s.enabled) entry.disabled = true;
      return entry;
    }
    const entry: Record<string, unknown> = {
      command: s.command || '',
      args: s.args || [],
    };
    if (s.env && Object.keys(s.env).length > 0) entry.env = s.env;
    if (s.description) entry.description = s.description;
    if (!s.enabled) entry.disabled = true;
    return entry;
  }

  public parseMcpJsonMap(
    parsed: unknown,
    scope: 'user' | 'project' = 'user'
  ): DbMcpServer[] {
    if (!parsed || typeof parsed !== 'object') return [];
    const obj = parsed as Record<string, unknown>;
    const rawMap =
      obj.mcpServers && typeof obj.mcpServers === 'object' && !Array.isArray(obj.mcpServers)
        ? (obj.mcpServers as Record<string, unknown>)
        : obj;

    const list: DbMcpServer[] = [];
    for (const [name, rawCfg] of Object.entries(rawMap)) {
      if (!rawCfg || typeof rawCfg !== 'object' || Array.isArray(rawCfg)) continue;
      const cfg = rawCfg as Record<string, unknown>;
      if (typeof cfg.command !== 'string' && typeof cfg.url !== 'string') continue;
      const transport = this.normalizeMcpTransport(
        cfg.type ?? cfg.transport,
        cfg.url,
        cfg.command
      );
      const isDisabled = cfg.disabled === true || cfg.enabled === false;
      const cleanId =
        typeof cfg.id === 'string' && cfg.id.trim()
          ? cfg.id.trim()
          : `mcp-${scope}-${name.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

      const envObj: Record<string, string> = {};
      if (cfg.env && typeof cfg.env === 'object') {
        for (const [ek, ev] of Object.entries(cfg.env as Record<string, unknown>)) {
          if (ev !== undefined && ev !== null) envObj[ek] = String(ev);
        }
      }
      const headersObj: Record<string, string> = {};
      if (cfg.headers && typeof cfg.headers === 'object') {
        for (const [hk, hv] of Object.entries(cfg.headers as Record<string, unknown>)) {
          if (hv !== undefined && hv !== null) headersObj[hk] = String(hv);
        }
      }

      list.push({
        id: cleanId,
        name: name.trim(),
        description: typeof cfg.description === 'string' ? cfg.description : undefined,
        transport,
        scope,
        command: typeof cfg.command === 'string' ? cfg.command : undefined,
        args: Array.isArray(cfg.args) ? cfg.args.map(String) : [],
        env: envObj,
        url: typeof cfg.url === 'string' ? cfg.url : undefined,
        headers: headersObj,
        timeout: typeof cfg.timeout === 'number' ? cfg.timeout : undefined,
        enabled: !isDisabled,
        createdAt: Date.now(),
      });
    }
    return list;
  }

  public writeMcpToJsonFile(): string {
    const servers = this.listMcpServers();
    const mcpServersObj: Record<string, Record<string, unknown>> = {};
    for (const s of servers) {
      mcpServersObj[s.name] = this.formatStandardMcpEntry(s);
    }
    fs.mkdirSync(path.dirname(this.mcpJsonPath), { recursive: true });
    fs.writeFileSync(
      this.mcpJsonPath,
      JSON.stringify({ mcpServers: mcpServersObj }, null, 2),
      'utf-8'
    );
    return this.mcpJsonPath;
  }

  public syncMcpFromJsonFile(): DbMcpServer[] {
    try {
      if (!fs.existsSync(this.mcpJsonPath)) {
        this.writeMcpToJsonFile();
        return this.listMcpServers();
      }
      const parsed = JSON.parse(fs.readFileSync(this.mcpJsonPath, 'utf-8'));
      const entries = this.parseMcpJsonMap(parsed, 'user');
      for (const item of entries) {
        this.upsertMcpServer(item, false);
      }
    } catch (err) {
      console.error('Failed to sync mcp.json:', err);
    }
    return this.listMcpServers();
  }

  public loadProjectMcpServers(workspaceDir?: string): DbMcpServer[] {
    const ws = workspaceDir?.trim() || '';
    if (!ws || !fs.existsSync(ws)) return [];
    const candidates = [
      path.join(ws, '.workbuddy', 'mcp.json'),
      path.join(ws, '.codebuddy', 'mcp.json'),
      path.join(ws, '.mcp.json'),
    ];
    const byName = new Map<string, DbMcpServer>();
    for (const fp of candidates) {
      if (!fs.existsSync(fp)) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(fp, 'utf-8'));
        for (const item of this.parseMcpJsonMap(parsed, 'project')) {
          byName.set(item.name.toLowerCase(), item);
        }
      } catch {
        // ignore invalid project mcp.json
      }
    }
    return Array.from(byName.values());
  }

  public upsertProjectMcpServer(
    workspaceDir: string,
    server: Partial<DbMcpServer> & { name: string }
  ): DbMcpServer {
    const ws = workspaceDir?.trim() || '';
    if (!ws || !fs.existsSync(ws)) {
      throw new Error('当前未绑定本地项目目录，无法保存项目级 (.workbuddy/mcp.json) MCP 配置');
    }
    const targetFile = path.join(ws, '.workbuddy', 'mcp.json');
    const existing = this.loadProjectMcpServers(ws);
    const cleanName = server.name.trim();
    const item: DbMcpServer = {
      id: server.id || `mcp-project-${cleanName.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
      name: cleanName,
      description: server.description?.trim() || undefined,
      transport: this.normalizeMcpTransport(server.transport, server.url, server.command),
      scope: 'project',
      command: server.command?.trim() || undefined,
      args: Array.isArray(server.args) ? server.args.map(String) : [],
      env: server.env && typeof server.env === 'object' ? server.env : {},
      url: server.url?.trim() || undefined,
      headers: server.headers && typeof server.headers === 'object' ? server.headers : {},
      enabled: server.enabled !== false,
      createdAt: Date.now(),
    };

    const nextList = existing.filter(
      (s) => s.id !== item.id && s.name.toLowerCase() !== item.name.toLowerCase()
    );
    nextList.push(item);

    const mcpServersObj: Record<string, Record<string, unknown>> = {};
    for (const s of nextList) {
      mcpServersObj[s.name] = this.formatStandardMcpEntry(s);
    }
    fs.mkdirSync(path.dirname(targetFile), { recursive: true });
    fs.writeFileSync(targetFile, JSON.stringify({ mcpServers: mcpServersObj }, null, 2), 'utf-8');
    return item;
  }

  public deleteProjectMcpServer(workspaceDir: string, idOrName: string): void {
    const ws = workspaceDir?.trim() || '';
    if (!ws || !fs.existsSync(ws)) return;
    const targetFile = path.join(ws, '.workbuddy', 'mcp.json');
    if (!fs.existsSync(targetFile)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(targetFile, 'utf-8'));
      const list = this.parseMcpJsonMap(parsed, 'project').filter(
        (s) => s.id !== idOrName && s.name.toLowerCase() !== idOrName.toLowerCase()
      );
      const mcpServersObj: Record<string, Record<string, unknown>> = {};
      for (const s of list) {
        mcpServersObj[s.name] = this.formatStandardMcpEntry(s);
      }
      fs.writeFileSync(targetFile, JSON.stringify({ mcpServers: mcpServersObj }, null, 2), 'utf-8');
    } catch {
      // ignore
    }
  }

  // ---- Skills (DB + built-in) ----
  public listDbSkills(): DbSkill[] {
    return this.queryAll<Record<string, SqlValue>>(
      'SELECT * FROM skills ORDER BY built_in DESC, created_at ASC'
    ).map((r) => ({
      id: String(r.id),
      command: String(r.command),
      label: String(r.label),
      description: String(r.description),
      systemPrompt: String(r.system_prompt),
      category: String(r.category || '通用'),
      enabled: Boolean(r.enabled),
      builtIn: Boolean(r.built_in),
      source: (String(r.source || 'custom') as DbSkill['source']),
      filePath: r.file_path ? String(r.file_path) : undefined,
      createdAt: Number(r.created_at || Date.now()),
    }));
  }

  public upsertSkill(data: {
    id?: string;
    command: string;
    label: string;
    description: string;
    systemPrompt: string;
    category?: string;
    enabled?: boolean;
  }): DbSkill {
    const rawCmd = data.command.trim().replace(/\s+/g, '-');
    const command = rawCmd.startsWith('/') ? rawCmd.toLowerCase() : `/${rawCmd.toLowerCase()}`;
    const existing = data.id
      ? this.queryAll<Record<string, SqlValue>>('SELECT * FROM skills WHERE id = ?', [data.id])[0]
      : this.queryAll<Record<string, SqlValue>>('SELECT * FROM skills WHERE command = ?', [command])[0];

    const id = existing ? String(existing.id) : data.id || `skill-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const builtIn = existing ? Boolean(existing.built_in) : false;
    const source: DbSkill['source'] = builtIn ? 'builtin' : 'custom';
    const createdAt = existing ? Number(existing.created_at) : Date.now();
    const enabled = data.enabled !== false;

    this.db.run(
      `INSERT INTO skills (id, command, label, description, system_prompt, category, enabled, built_in, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         command = excluded.command,
         label = excluded.label,
         description = excluded.description,
         system_prompt = excluded.system_prompt,
         category = excluded.category,
         enabled = excluded.enabled`,
      [
        id,
        command,
        data.label.trim(),
        data.description.trim() || '自定义技能指令',
        data.systemPrompt.trim(),
        (data.category || '自定义').trim(),
        enabled ? 1 : 0,
        builtIn ? 1 : 0,
        source,
        createdAt,
      ]
    );
    this.persist();
    return {
      id,
      command,
      label: data.label.trim(),
      description: data.description.trim() || '自定义技能指令',
      systemPrompt: data.systemPrompt.trim(),
      category: (data.category || '自定义').trim(),
      enabled,
      builtIn,
      source,
      createdAt,
    };
  }

  public toggleSkill(id: string, enabled: boolean): void {
    this.db.run('UPDATE skills SET enabled = ? WHERE id = ?', [enabled ? 1 : 0, id]);
    this.persist();
  }

  public deleteSkill(id: string, allowBuiltin = false): void {
    if (allowBuiltin) {
      this.db.run('DELETE FROM skills WHERE id = ?', [id]);
    } else {
      this.db.run('DELETE FROM skills WHERE id = ? AND built_in = 0', [id]);
    }
    this.persist();
  }

  // ---- Knowledge Base Documents & Chunks ----
  public listKnowledgeDocs(): DbKnowledgeDoc[] {
    return this.queryAll<Record<string, SqlValue>>(
      'SELECT * FROM kb_documents ORDER BY updated_at DESC'
    ).map((r) => ({
      id: String(r.id),
      title: String(r.title),
      filePath: r.file_path ? String(r.file_path) : undefined,
      sourceType: String(r.source_type || 'file') as DbKnowledgeDoc['sourceType'],
      charCount: Number(r.char_count || 0),
      chunkCount: Number(r.chunk_count || 0),
      contentHash: r.content_hash ? String(r.content_hash) : undefined,
      updatedAt: Number(r.updated_at || Date.now()),
      createdAt: Number(r.created_at || Date.now()),
    }));
  }

  public upsertKnowledgeDocWithChunks(params: {
    id?: string;
    title: string;
    filePath?: string;
    sourceType: 'file' | 'note' | 'workspace';
    charCount: number;
    contentHash: string;
    chunks: Array<{ content: string; tokensText: string }>;
  }): DbKnowledgeDoc {
    const now = Date.now();
    // Deduplicate by filePath if provided
    let existingId = params.id;
    if (!existingId && params.filePath) {
      const found = this.queryScalar<string>(
        'SELECT id FROM kb_documents WHERE file_path = ? LIMIT 1',
        [params.filePath]
      );
      if (found) existingId = found;
    }

    const id = existingId || `kbd-${now}-${crypto.randomBytes(3).toString('hex')}`;
    const existingCreated = existingId
      ? this.queryScalar<number>('SELECT created_at FROM kb_documents WHERE id = ?', [existingId])
      : null;
    const createdAt = existingCreated || now;

    this.db.run(
      `INSERT INTO kb_documents (id, title, file_path, source_type, char_count, chunk_count, content_hash, updated_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         file_path = excluded.file_path,
         source_type = excluded.source_type,
         char_count = excluded.char_count,
         chunk_count = excluded.chunk_count,
         content_hash = excluded.content_hash,
         updated_at = excluded.updated_at`,
      [
        id,
        params.title.trim(),
        params.filePath ?? null,
        params.sourceType,
        params.charCount,
        params.chunks.length,
        params.contentHash,
        now,
        createdAt,
      ]
    );

    this.db.run('DELETE FROM kb_chunks WHERE doc_id = ?', [id]);
    params.chunks.forEach((ch, idx) => {
      const cid = `${id}-c${idx}`;
      this.db.run(
        'INSERT INTO kb_chunks (id, doc_id, chunk_index, content, tokens_text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        [cid, id, idx, ch.content, ch.tokensText, now]
      );
    });
    this.persist();

    return {
      id,
      title: params.title.trim(),
      filePath: params.filePath,
      sourceType: params.sourceType,
      charCount: params.charCount,
      chunkCount: params.chunks.length,
      contentHash: params.contentHash,
      updatedAt: now,
      createdAt,
    };
  }

  public getAllKnowledgeChunks(): DbKnowledgeChunk[] {
    return this.queryAll<Record<string, SqlValue>>(
      `SELECT c.id, c.doc_id, c.chunk_index, c.content, c.tokens_text, d.title AS doc_title, d.file_path
       FROM kb_chunks c
       JOIN kb_documents d ON d.id = c.doc_id
       ORDER BY d.updated_at DESC, c.chunk_index ASC`
    ).map((r) => ({
      id: String(r.id),
      docId: String(r.doc_id),
      docTitle: String(r.doc_title),
      filePath: r.file_path ? String(r.file_path) : undefined,
      chunkIndex: Number(r.chunk_index || 0),
      content: String(r.content),
      tokensText: String(r.tokens_text || ''),
    }));
  }

  public deleteKnowledgeDoc(id: string): void {
    this.db.run('DELETE FROM kb_chunks WHERE doc_id = ?', [id]);
    this.db.run('DELETE FROM kb_documents WHERE id = ?', [id]);
    this.persist();
  }

  // ---- Groups (Project / Topic Spaces with up to 16 local folders + primary folder) ----
  private sanitizeGroupFolders(
    folders?: string[],
    primaryFolder?: string | null
  ): { folders: string[]; primaryFolder: string | null } {
    const seen = new Set<string>();
    const cleanFolders: string[] = [];
    for (const raw of Array.isArray(folders) ? folders : []) {
      if (typeof raw !== 'string') continue;
      const cleaned = raw.trim().replace(/[/\\]+$/, '') || raw.trim();
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      cleanFolders.push(cleaned);
      if (cleanFolders.length >= 16) break;
    }
    let resolvedPrimary: string | null = null;
    if (typeof primaryFolder === 'string' && primaryFolder.trim()) {
      const cleanedPrimary = primaryFolder.trim().replace(/[/\\]+$/, '') || primaryFolder.trim();
      const match = cleanFolders.find((f) => f.toLowerCase() === cleanedPrimary.toLowerCase());
      if (match) {
        resolvedPrimary = match;
      } else if (cleanFolders.length < 16) {
        cleanFolders.unshift(cleanedPrimary);
        resolvedPrimary = cleanedPrimary;
      }
    }
    if (!resolvedPrimary && cleanFolders.length > 0) {
      resolvedPrimary = cleanFolders[0];
    }
    return { folders: cleanFolders, primaryFolder: resolvedPrimary };
  }

  private mapGroupRow(r: Record<string, SqlValue>): DbGroup {
    const rawFolders = r.folders_json
      ? safeJsonParse<string[]>(String(r.folders_json), [])
      : [];
    const { folders, primaryFolder } = this.sanitizeGroupFolders(
      rawFolders,
      r.primary_folder ? String(r.primary_folder) : null
    );
    return {
      id: String(r.id),
      name: String(r.name),
      folders,
      primaryFolder,
      pinned: Boolean(r.pinned),
      sortOrder: Number(r.sort_order || 0),
      collapsed: Boolean(r.collapsed),
      createdAt: Number(r.created_at || Date.now()),
    };
  }

  public listGroups(): DbGroup[] {
    return this.queryAll<Record<string, SqlValue>>(
      'SELECT * FROM groups ORDER BY sort_order ASC, created_at ASC'
    ).map((r) => this.mapGroupRow(r));
  }

  public getGroup(id: string): DbGroup | null {
    const rows = this.queryAll<Record<string, SqlValue>>('SELECT * FROM groups WHERE id = ?', [id]);
    if (rows.length === 0) return null;
    return this.mapGroupRow(rows[0]);
  }

  public createGroup(
    name: string,
    opts?: {
      folders?: string[];
      primaryFolder?: string | null;
      pinned?: boolean;
    }
  ): DbGroup {
    const { folders, primaryFolder } = this.sanitizeGroupFolders(opts?.folders, opts?.primaryFolder);
    const maxSort = this.queryScalar<number>('SELECT COALESCE(MAX(sort_order), -1) FROM groups') ?? -1;
    const group: DbGroup = {
      id: `grp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: name.trim(),
      folders,
      primaryFolder,
      pinned: Boolean(opts?.pinned),
      sortOrder: maxSort + 1,
      collapsed: false,
      createdAt: Date.now(),
    };
    this.db.run(
      `INSERT INTO groups (id, name, folders_json, primary_folder, pinned, sort_order, collapsed, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
      [
        group.id,
        group.name,
        JSON.stringify(group.folders),
        group.primaryFolder,
        group.pinned ? 1 : 0,
        group.sortOrder,
        group.createdAt,
      ]
    );
    this.persist();
    return group;
  }

  public updateGroup(
    id: string,
    patch: {
      name?: string;
      folders?: string[];
      primaryFolder?: string | null;
      pinned?: boolean;
      sortOrder?: number;
      collapsed?: boolean;
    }
  ): DbGroup | null {
    const existing = this.getGroup(id);
    if (!existing) return null;

    if (patch.name !== undefined && patch.name.trim()) {
      this.db.run('UPDATE groups SET name = ? WHERE id = ?', [patch.name.trim(), id]);
    }
    if (patch.folders !== undefined || patch.primaryFolder !== undefined) {
      const nextFolders = patch.folders !== undefined ? patch.folders : existing.folders;
      const nextPrimary =
        patch.primaryFolder !== undefined ? patch.primaryFolder : existing.primaryFolder;
      const sanitized = this.sanitizeGroupFolders(nextFolders, nextPrimary);
      this.db.run('UPDATE groups SET folders_json = ?, primary_folder = ? WHERE id = ?', [
        JSON.stringify(sanitized.folders),
        sanitized.primaryFolder,
        id,
      ]);
    }
    if (patch.pinned !== undefined) {
      this.db.run('UPDATE groups SET pinned = ? WHERE id = ?', [patch.pinned ? 1 : 0, id]);
    }
    if (patch.sortOrder !== undefined && Number.isFinite(patch.sortOrder)) {
      this.db.run('UPDATE groups SET sort_order = ? WHERE id = ?', [Math.floor(patch.sortOrder), id]);
    }
    if (patch.collapsed !== undefined) {
      this.db.run('UPDATE groups SET collapsed = ? WHERE id = ?', [patch.collapsed ? 1 : 0, id]);
    }
    this.persist();
    return this.getGroup(id);
  }

  public reorderGroups(orderedIds: string[]): DbGroup[] {
    orderedIds.forEach((id, idx) => {
      this.db.run('UPDATE groups SET sort_order = ? WHERE id = ?', [idx, id]);
    });
    this.persist();
    return this.listGroups();
  }

  public deleteGroup(id: string): void {
    this.db.run('UPDATE tasks SET group_id = NULL WHERE group_id = ?', [id]);
    this.db.run('DELETE FROM groups WHERE id = ?', [id]);
    this.persist();
  }

  // ---- Tasks, Messages & Artifacts ----
  private loadMessagesForTask(taskId: string): DbMessage[] {
    return this.queryAll<Record<string, SqlValue>>(
      'SELECT * FROM messages WHERE task_id = ? ORDER BY created_at ASC',
      [taskId]
    ).map((r) => ({
      id: String(r.id),
      taskId: String(r.task_id),
      role: String(r.role) as 'user' | 'assistant',
      content: String(r.content || ''),
      thinking: r.thinking ? String(r.thinking) : undefined,
      thinkingExpanded: Boolean(r.thinking_expanded),
      statusText: r.status_text ? String(r.status_text) : undefined,
      durationSec: r.duration_sec !== null ? Number(r.duration_sec) : undefined,
      promptTokens: Number(r.prompt_tokens || 0),
      completionTokens: Number(r.completion_tokens || 0),
      totalTokens: Number(r.total_tokens || 0),
      finishReason: r.finish_reason ? String(r.finish_reason) : undefined,
      feedback: (r.feedback ? String(r.feedback) : null) as 'up' | 'down' | null,
      model: r.model ? String(r.model) : undefined,
      contextFiles: r.context_files_json ? safeJsonParse(String(r.context_files_json), undefined) : undefined,
      skillCommand: r.skill_command ? String(r.skill_command) : undefined,
      toolCalls: r.tool_calls_json ? safeJsonParse(String(r.tool_calls_json), undefined) : undefined,
      error: r.error ? String(r.error) : undefined,
      createdAt: Number(r.created_at || Date.now()),
    }));
  }

  private loadArtifactsForTask(taskId: string): DbArtifact[] {
    return this.queryAll<Record<string, SqlValue>>(
      'SELECT * FROM artifacts WHERE task_id = ? ORDER BY created_at ASC',
      [taskId]
    ).map((r) => {
      const fp = String(r.file_path || '');
      let code = '';
      try {
        if (fp && fs.existsSync(fp)) {
          code = fs.readFileSync(fp, 'utf-8');
        }
      } catch {
        code = '';
      }
      const rawLang = String(r.language || 'html');
      const language: DbArtifact['language'] =
        rawLang === 'svg' || rawLang === 'markdown' || rawLang === 'code' ? rawLang : 'html';
      return {
        id: String(r.id),
        taskId: String(r.task_id),
        messageId: r.message_id ? String(r.message_id) : undefined,
        title: String(r.title),
        language,
        filePath: fp,
        byteSize: Number(r.byte_size || Buffer.byteLength(code, 'utf-8')),
        code,
        createdAt: Number(r.created_at || Date.now()),
      };
    });
  }

  private mapTaskRow(r: Record<string, SqlValue>): DbTask {
    const id = String(r.id);
    const artifacts = this.loadArtifactsForTask(id);
    const messages = this.loadMessagesForTask(id).map((m) => {
      const linked = artifacts.filter((a) => a.messageId === m.id);
      return linked.length > 0 ? { ...m, deliveredArtifacts: linked } : m;
    });
    return {
      id,
      title: String(r.title),
      groupId: r.group_id ? String(r.group_id) : null,
      pinned: Boolean(r.pinned),
      archived: Boolean(r.archived),
      pinOrder: Number(r.pin_order || 0),
      status: String(r.status || 'done') as DbTask['status'],
      updatedAt: Number(r.updated_at || Date.now()),
      assistantId: r.assistant_id ? String(r.assistant_id) : undefined,
      assistantName: r.assistant_name ? String(r.assistant_name) : undefined,
      assistantSystemPrompt: r.assistant_system_prompt ? String(r.assistant_system_prompt) : undefined,
      plan: r.plan_json ? safeJsonParse<DbTaskPlan | null>(String(r.plan_json), null) : null,
      workspaceDir: typeof r.workspace_dir === 'string' ? r.workspace_dir : undefined,
      contextSummary: r.context_summary ? String(r.context_summary) : undefined,
      compactedBeforeTs: Number(r.compacted_before_ts || 0),
      compactedCount: Number(r.compacted_count || 0),
      messages,
      artifacts,
    };
  }

  public listTasks(): DbTask[] {
    const rows = this.queryAll<Record<string, SqlValue>>(
      'SELECT * FROM tasks ORDER BY pinned DESC, updated_at DESC'
    );
    return rows.map((r) => this.mapTaskRow(r));
  }

  public getTask(id: string): DbTask | null {
    const rows = this.queryAll<Record<string, SqlValue>>('SELECT * FROM tasks WHERE id = ?', [id]);
    if (rows.length === 0) return null;
    return this.mapTaskRow(rows[0]);
  }

  public createTask(
    title = '新对话任务',
    groupId: string | null = null,
    opts?: {
      assistantId?: string;
      assistantName?: string;
      assistantSystemPrompt?: string;
      workspaceDir?: string;
    }
  ): DbTask {
    const id = `task-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const now = Date.now();
    this.db.run(
      `INSERT INTO tasks (id, title, group_id, pinned, status, updated_at, assistant_id, assistant_name, assistant_system_prompt, workspace_dir)
       VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        title,
        groupId,
        'idle',
        now,
        opts?.assistantId ?? null,
        opts?.assistantName ?? null,
        opts?.assistantSystemPrompt ?? null,
        opts?.workspaceDir ?? null,
      ]
    );
    this.persist();
    return {
      id,
      title,
      groupId,
      pinned: false,
      archived: false,
      pinOrder: 0,
      status: 'idle',
      updatedAt: now,
      assistantId: opts?.assistantId,
      assistantName: opts?.assistantName,
      assistantSystemPrompt: opts?.assistantSystemPrompt,
      plan: null,
      workspaceDir: opts?.workspaceDir,
      messages: [],
      artifacts: [],
    };
  }

  public updateTask(
    id: string,
    patch: {
      title?: string;
      groupId?: string | null;
      pinned?: boolean;
      archived?: boolean;
      pinOrder?: number;
      status?: DbTask['status'];
      updatedAt?: number;
      assistantId?: string | null;
      assistantName?: string | null;
      assistantSystemPrompt?: string | null;
      plan?: DbTaskPlan | null;
      workspaceDir?: string | null;
      contextSummary?: string | null;
      compactedBeforeTs?: number;
      compactedCount?: number;
    }
  ): void {
    if (patch.title !== undefined) {
      this.db.run('UPDATE tasks SET title = ? WHERE id = ?', [patch.title, id]);
    }
    if (patch.groupId !== undefined) {
      this.db.run('UPDATE tasks SET group_id = ? WHERE id = ?', [patch.groupId, id]);
    }
    if (patch.pinned !== undefined) {
      this.db.run('UPDATE tasks SET pinned = ? WHERE id = ?', [patch.pinned ? 1 : 0, id]);
    }
    if (patch.archived !== undefined) {
      this.db.run('UPDATE tasks SET archived = ? WHERE id = ?', [patch.archived ? 1 : 0, id]);
    }
    if (patch.pinOrder !== undefined && Number.isFinite(patch.pinOrder)) {
      this.db.run('UPDATE tasks SET pin_order = ? WHERE id = ?', [Math.floor(patch.pinOrder), id]);
    }
    if (patch.status !== undefined) {
      this.db.run('UPDATE tasks SET status = ? WHERE id = ?', [patch.status, id]);
    }
    if (patch.updatedAt !== undefined) {
      this.db.run('UPDATE tasks SET updated_at = ? WHERE id = ?', [patch.updatedAt, id]);
    }
    if (patch.assistantId !== undefined) {
      this.db.run('UPDATE tasks SET assistant_id = ? WHERE id = ?', [patch.assistantId, id]);
    }
    if (patch.assistantName !== undefined) {
      this.db.run('UPDATE tasks SET assistant_name = ? WHERE id = ?', [patch.assistantName, id]);
    }
    if (patch.assistantSystemPrompt !== undefined) {
      this.db.run('UPDATE tasks SET assistant_system_prompt = ? WHERE id = ?', [
        patch.assistantSystemPrompt,
        id,
      ]);
    }
    if (patch.plan !== undefined) {
      this.db.run('UPDATE tasks SET plan_json = ? WHERE id = ?', [
        patch.plan ? JSON.stringify(patch.plan) : null,
        id,
      ]);
    }
    if (patch.workspaceDir !== undefined) {
      this.db.run('UPDATE tasks SET workspace_dir = ? WHERE id = ?', [patch.workspaceDir, id]);
    }
    if (patch.contextSummary !== undefined) {
      this.db.run('UPDATE tasks SET context_summary = ? WHERE id = ?', [patch.contextSummary, id]);
    }
    if (patch.compactedBeforeTs !== undefined) {
      this.db.run('UPDATE tasks SET compacted_before_ts = ? WHERE id = ?', [
        patch.compactedBeforeTs,
        id,
      ]);
    }
    if (patch.compactedCount !== undefined) {
      this.db.run('UPDATE tasks SET compacted_count = ? WHERE id = ?', [patch.compactedCount, id]);
    }
    this.persist();
  }

  public deleteTask(id: string): void {
    const arts = this.loadArtifactsForTask(id);
    for (const a of arts) {
      try {
        if (a.filePath && fs.existsSync(a.filePath)) fs.unlinkSync(a.filePath);
      } catch {
        // ignore
      }
    }
    this.db.run('DELETE FROM artifacts WHERE task_id = ?', [id]);
    this.db.run('DELETE FROM messages WHERE task_id = ?', [id]);
    this.db.run('DELETE FROM tasks WHERE id = ?', [id]);
    this.persist();
  }

  public searchTasks(query: string): Array<{ id: string; title: string; snippet: string; updatedAt: number }> {
    const rawQ = query.trim();
    if (!rawQ) return [];
    const q = `%${rawQ}%`;
    const rows = this.queryAll<Record<string, SqlValue>>(
      `SELECT DISTINCT t.id, t.title, t.updated_at,
         COALESCE(
           (SELECT m.content FROM messages m WHERE m.task_id = t.id AND m.content LIKE ? ORDER BY m.created_at DESC LIMIT 1),
           (SELECT m.thinking FROM messages m WHERE m.task_id = t.id AND m.thinking LIKE ? ORDER BY m.created_at DESC LIMIT 1),
           (SELECT m.content FROM messages m WHERE m.task_id = t.id ORDER BY m.created_at DESC LIMIT 1),
           ''
         ) AS snippet
       FROM tasks t
       LEFT JOIN messages m ON m.task_id = t.id
       WHERE t.title LIKE ? OR m.content LIKE ? OR m.thinking LIKE ? OR m.tool_calls_json LIKE ?
       ORDER BY t.updated_at DESC
       LIMIT 30`,
      [q, q, q, q, q, q]
    );
    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      snippet: String(r.snippet || '').replace(/\s+/g, ' ').slice(0, 140),
      updatedAt: Number(r.updated_at || 0),
    }));
  }

  public upsertMessage(msg: DbMessage): void {
    this.db.run(
      `INSERT INTO messages (
        id, task_id, role, content, thinking, thinking_expanded, status_text, duration_sec,
        prompt_tokens, completion_tokens, total_tokens, finish_reason, feedback, model,
        context_files_json, skill_command, tool_calls_json, error, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        content = excluded.content,
        thinking = excluded.thinking,
        thinking_expanded = excluded.thinking_expanded,
        status_text = excluded.status_text,
        duration_sec = excluded.duration_sec,
        prompt_tokens = excluded.prompt_tokens,
        completion_tokens = excluded.completion_tokens,
        total_tokens = excluded.total_tokens,
        finish_reason = excluded.finish_reason,
        feedback = excluded.feedback,
        model = excluded.model,
        tool_calls_json = excluded.tool_calls_json,
        error = excluded.error`,
      [
        msg.id,
        msg.taskId,
        msg.role,
        msg.content || '',
        msg.thinking ?? null,
        msg.thinkingExpanded === false ? 0 : 1,
        msg.statusText ?? null,
        msg.durationSec ?? null,
        msg.promptTokens || 0,
        msg.completionTokens || 0,
        msg.totalTokens || 0,
        msg.finishReason ?? null,
        msg.feedback ?? null,
        msg.model ?? null,
        msg.contextFiles ? JSON.stringify(msg.contextFiles) : null,
        msg.skillCommand ?? null,
        msg.toolCalls ? JSON.stringify(msg.toolCalls) : null,
        msg.error ?? null,
        msg.createdAt || Date.now(),
      ]
    );
    this.db.run('UPDATE tasks SET updated_at = ? WHERE id = ?', [Date.now(), msg.taskId]);
    this.persist();
  }

  public updateMessagePatch(
    messageId: string,
    patch: { thinkingExpanded?: boolean; feedback?: 'up' | 'down' | null }
  ): void {
    if (patch.thinkingExpanded !== undefined) {
      this.db.run('UPDATE messages SET thinking_expanded = ? WHERE id = ?', [
        patch.thinkingExpanded ? 1 : 0,
        messageId,
      ]);
    }
    if (patch.feedback !== undefined) {
      this.db.run('UPDATE messages SET feedback = ? WHERE id = ?', [patch.feedback, messageId]);
    }
    this.persist();
  }

  public deleteMessage(messageId: string): void {
    this.db.run('DELETE FROM messages WHERE id = ?', [messageId]);
    this.persist();
  }

  public truncateMessagesFrom(taskId: string, fromMessageId: string): void {
    const targetCreated = this.queryScalar<number>(
      'SELECT created_at FROM messages WHERE id = ? AND task_id = ?',
      [fromMessageId, taskId]
    );
    if (targetCreated !== null) {
      this.db.run('DELETE FROM messages WHERE task_id = ? AND created_at >= ?', [
        taskId,
        targetCreated,
      ]);
      const compactedBefore = this.queryScalar<number>(
        'SELECT compacted_before_ts FROM tasks WHERE id = ?',
        [taskId]
      );
      if (compactedBefore && targetCreated <= compactedBefore) {
        this.db.run(
          'UPDATE tasks SET context_summary = NULL, compacted_before_ts = 0, compacted_count = 0 WHERE id = ?',
          [taskId]
        );
      }
      this.persist();
    }
  }

  // ---- Real Disk Artifacts ----
  public saveArtifactToDisk(params: {
    taskId: string;
    messageId?: string;
    title: string;
    language: DbArtifact['language'];
    code: string;
  }): DbArtifact {
    const id = `art-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const safeTitle = params.title.replace(/[\\/:*?"<>|]/g, '_');
    const ext =
      params.language === 'svg'
        ? '.svg'
        : params.language === 'markdown'
        ? '.md'
        : params.language === 'code'
        ? '.txt'
        : '.html';
    const fileName = safeTitle.endsWith(ext) ? `${id}_${safeTitle}` : `${id}_${safeTitle}${ext}`;
    const filePath = path.join(this.artifactsDir, fileName);
    fs.mkdirSync(this.artifactsDir, { recursive: true });
    fs.writeFileSync(filePath, params.code, 'utf-8');
    const byteSize = Buffer.byteLength(params.code, 'utf-8');
    const createdAt = Date.now();

    this.db.run(
      'INSERT INTO artifacts (id, task_id, message_id, title, language, file_path, byte_size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [id, params.taskId, params.messageId ?? null, params.title, params.language, filePath, byteSize, createdAt]
    );
    this.persist();

    return {
      id,
      taskId: params.taskId,
      messageId: params.messageId,
      title: params.title,
      language: params.language,
      filePath,
      byteSize,
      code: params.code,
      createdAt,
    };
  }

  public getArtifact(id: string): DbArtifact | null {
    const rows = this.queryAll<Record<string, SqlValue>>('SELECT * FROM artifacts WHERE id = ?', [id]);
    if (rows.length === 0) return null;
    const r = rows[0];
    const fp = String(r.file_path || '');
    const code = fp && fs.existsSync(fp) ? fs.readFileSync(fp, 'utf-8') : '';
    const rawLang = String(r.language || 'html');
    const language: DbArtifact['language'] =
      rawLang === 'svg' || rawLang === 'markdown' || rawLang === 'code' ? rawLang : 'html';
    return {
      id: String(r.id),
      taskId: String(r.task_id),
      messageId: r.message_id ? String(r.message_id) : undefined,
      title: String(r.title),
      language,
      filePath: fp,
      byteSize: Number(r.byte_size || 0),
      code,
      createdAt: Number(r.created_at || Date.now()),
    };
  }

  // ---- Memories ----
  public listMemories(): DbMemory[] {
    return this.queryAll<Record<string, SqlValue>>(
      'SELECT * FROM memories ORDER BY created_at DESC'
    ).map((r) => ({
      id: String(r.id),
      content: String(r.content),
      category: String(r.category) as DbMemory['category'],
      enabled: Boolean(r.enabled),
      createdAt: Number(r.created_at || Date.now()),
    }));
  }

  public addMemory(content: string, category: DbMemory['category']): DbMemory {
    const cleaned = content.trim();
    const existing = this.queryAll<Record<string, SqlValue>>(
      'SELECT * FROM memories WHERE content = ? LIMIT 1',
      [cleaned]
    );
    if (existing.length > 0) {
      const r = existing[0];
      return {
        id: String(r.id),
        content: String(r.content),
        category: String(r.category) as DbMemory['category'],
        enabled: Boolean(r.enabled),
        createdAt: Number(r.created_at || Date.now()),
      };
    }
    const item: DbMemory = {
      id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      content: cleaned,
      category,
      enabled: true,
      createdAt: Date.now(),
    };
    this.db.run(
      'INSERT INTO memories (id, content, category, enabled, created_at) VALUES (?, ?, ?, 1, ?)',
      [item.id, item.content, item.category, item.createdAt]
    );
    this.persist();
    return item;
  }

  public toggleMemory(id: string, enabled: boolean): void {
    this.db.run('UPDATE memories SET enabled = ? WHERE id = ?', [enabled ? 1 : 0, id]);
    this.persist();
  }

  public deleteMemory(id: string): void {
    this.db.run('DELETE FROM memories WHERE id = ?', [id]);
    this.persist();
  }

  // ---- Assistants ----
  public listAssistants(): DbAssistant[] {
    return this.queryAll<Record<string, SqlValue>>(
      'SELECT * FROM assistants ORDER BY built_in DESC, created_at DESC'
    ).map((r) => ({
      id: String(r.id),
      name: String(r.name),
      tagline: String(r.tagline),
      systemPrompt: String(r.system_prompt),
      builtIn: Boolean(r.built_in),
      createdAt: Number(r.created_at || Date.now()),
    }));
  }

  public addAssistant(data: { name: string; tagline: string; systemPrompt: string }): DbAssistant {
    const item: DbAssistant = {
      id: `ast-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: data.name.trim(),
      tagline: data.tagline.trim() || '自定义专属助理',
      systemPrompt: data.systemPrompt.trim(),
      builtIn: false,
      createdAt: Date.now(),
    };
    this.db.run(
      'INSERT INTO assistants (id, name, tagline, system_prompt, built_in, created_at) VALUES (?, ?, ?, ?, 0, ?)',
      [item.id, item.name, item.tagline, item.systemPrompt, item.createdAt]
    );
    this.persist();
    return item;
  }

  public updateAssistant(
    id: string,
    patch: { name?: string; tagline?: string; systemPrompt?: string }
  ): DbAssistant | null {
    if (patch.name !== undefined) {
      this.db.run('UPDATE assistants SET name = ? WHERE id = ?', [patch.name.trim(), id]);
    }
    if (patch.tagline !== undefined) {
      this.db.run('UPDATE assistants SET tagline = ? WHERE id = ?', [patch.tagline.trim(), id]);
    }
    if (patch.systemPrompt !== undefined) {
      this.db.run('UPDATE assistants SET system_prompt = ? WHERE id = ?', [
        patch.systemPrompt.trim(),
        id,
      ]);
    }
    this.persist();
    return this.listAssistants().find((a) => a.id === id) || null;
  }

  public deleteAssistant(id: string): void {
    this.db.run('DELETE FROM assistants WHERE id = ? AND built_in = 0', [id]);
    this.persist();
  }

  // ---- Scheduled Jobs ----
  public listScheduledJobs(): DbScheduledJob[] {
    return this.queryAll<Record<string, SqlValue>>(
      'SELECT * FROM scheduled_jobs ORDER BY id DESC'
    ).map((r) => ({
      id: String(r.id),
      name: String(r.name),
      prompt: String(r.prompt),
      scheduleType:
        r.schedule_type === 'daily' || r.schedule_type === 'weekly'
          ? r.schedule_type
          : 'interval',
      intervalMinutes: Number(r.interval_minutes || 60),
      cronTime: r.cron_time ? String(r.cron_time) : undefined,
      weekday: r.weekday !== null && r.weekday !== undefined ? Number(r.weekday) : undefined,
      scheduleLabel: String(r.schedule_label),
      workspaceDir: r.workspace_dir ? String(r.workspace_dir) : undefined,
      permissionMode: String(r.permission_mode) === 'full' ? 'full' : 'readonly',
      modelRefId: r.model_ref_id ? String(r.model_ref_id) : undefined,
      enabled: Boolean(r.enabled),
      lastRunAt: r.last_run_at !== null && r.last_run_at !== undefined ? Number(r.last_run_at) : undefined,
      nextRunAt: r.next_run_at !== null && r.next_run_at !== undefined ? Number(r.next_run_at) : undefined,
      lastTaskId: r.last_task_id ? String(r.last_task_id) : undefined,
    }));
  }

  public addScheduledJob(data: {
    name: string;
    prompt: string;
    scheduleType?: 'interval' | 'daily' | 'weekly';
    intervalMinutes: number;
    cronTime?: string;
    weekday?: number;
    scheduleLabel: string;
    workspaceDir?: string;
    permissionMode?: 'readonly' | 'full';
    modelRefId?: string;
  }): DbScheduledJob {
    const now = Date.now();
    const scheduleType = data.scheduleType || 'interval';
    const nextRunAt = computeNextJobRunAt({
      scheduleType,
      intervalMinutes: data.intervalMinutes,
      cronTime: data.cronTime,
      weekday: data.weekday,
      fromTs: now,
    });
    const job: DbScheduledJob = {
      id: `job-${now}-${Math.random().toString(36).slice(2, 5)}`,
      name: data.name.trim(),
      prompt: data.prompt.trim(),
      scheduleType,
      intervalMinutes: data.intervalMinutes,
      cronTime: data.cronTime,
      weekday: data.weekday,
      scheduleLabel: data.scheduleLabel,
      workspaceDir: data.workspaceDir?.trim() || undefined,
      permissionMode: data.permissionMode === 'full' ? 'full' : 'readonly',
      modelRefId: data.modelRefId?.trim() || undefined,
      enabled: true,
      nextRunAt,
    };
    this.db.run(
      `INSERT INTO scheduled_jobs (
         id, name, prompt, schedule_type, interval_minutes, cron_time, weekday, schedule_label,
         workspace_dir, permission_mode, model_ref_id, enabled, next_run_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      [
        job.id,
        job.name,
        job.prompt,
        job.scheduleType,
        job.intervalMinutes,
        job.cronTime ?? null,
        job.weekday ?? null,
        job.scheduleLabel,
        job.workspaceDir ?? null,
        job.permissionMode,
        job.modelRefId ?? null,
        job.nextRunAt!,
      ]
    );
    this.persist();
    return job;
  }

  public updateScheduledJob(
    id: string,
    patch: {
      enabled?: boolean;
      lastRunAt?: number;
      nextRunAt?: number | null;
      lastTaskId?: string | null;
      permissionMode?: 'readonly' | 'full';
      workspaceDir?: string | null;
      modelRefId?: string | null;
    }
  ): void {
    if (patch.enabled !== undefined) {
      this.db.run('UPDATE scheduled_jobs SET enabled = ? WHERE id = ?', [patch.enabled ? 1 : 0, id]);
    }
    if (patch.lastRunAt !== undefined) {
      this.db.run('UPDATE scheduled_jobs SET last_run_at = ? WHERE id = ?', [patch.lastRunAt, id]);
    }
    if (patch.nextRunAt !== undefined) {
      this.db.run('UPDATE scheduled_jobs SET next_run_at = ? WHERE id = ?', [patch.nextRunAt, id]);
    }
    if (patch.lastTaskId !== undefined) {
      this.db.run('UPDATE scheduled_jobs SET last_task_id = ? WHERE id = ?', [patch.lastTaskId, id]);
    }
    if (patch.permissionMode !== undefined) {
      this.db.run('UPDATE scheduled_jobs SET permission_mode = ? WHERE id = ?', [
        patch.permissionMode,
        id,
      ]);
    }
    if (patch.workspaceDir !== undefined) {
      this.db.run('UPDATE scheduled_jobs SET workspace_dir = ? WHERE id = ?', [
        patch.workspaceDir,
        id,
      ]);
    }
    if (patch.modelRefId !== undefined) {
      this.db.run('UPDATE scheduled_jobs SET model_ref_id = ? WHERE id = ?', [
        patch.modelRefId,
        id,
      ]);
    }
    this.persist();
  }

  public deleteScheduledJob(id: string): void {
    this.db.run('DELETE FROM scheduled_jobs WHERE id = ?', [id]);
    this.persist();
  }

  // ---- Real Token Usage Tracking ----
  public recordUsage(entry: {
    taskId?: string;
    model: string;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  }): void {
    this.db.run(
      'INSERT INTO usage_logs (task_id, model, prompt_tokens, completion_tokens, total_tokens, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [
        entry.taskId ?? null,
        entry.model,
        entry.promptTokens,
        entry.completionTokens,
        entry.totalTokens,
        Date.now(),
      ]
    );
    this.persist();
  }

  public getUsageSummary(): UsageSummary {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const totals = this.queryAll<Record<string, SqlValue>>(
      `SELECT COUNT(*) AS reqs,
              COALESCE(SUM(prompt_tokens), 0) AS pt,
              COALESCE(SUM(completion_tokens), 0) AS ct,
              COALESCE(SUM(total_tokens), 0) AS tt
       FROM usage_logs`
    )[0];

    const todayTokens =
      this.queryScalar<number>(
        'SELECT COALESCE(SUM(total_tokens), 0) FROM usage_logs WHERE created_at >= ?',
        [startOfDay.getTime()]
      ) || 0;

    const byModel = this.queryAll<Record<string, SqlValue>>(
      `SELECT model,
              COUNT(*) AS reqs,
              COALESCE(SUM(prompt_tokens), 0) AS pt,
              COALESCE(SUM(completion_tokens), 0) AS ct,
              COALESCE(SUM(total_tokens), 0) AS tt
       FROM usage_logs
       GROUP BY model
       ORDER BY tt DESC`
    ).map((r) => ({
      model: String(r.model),
      requests: Number(r.reqs || 0),
      promptTokens: Number(r.pt || 0),
      completionTokens: Number(r.ct || 0),
      totalTokens: Number(r.tt || 0),
    }));

    return {
      totalRequests: Number(totals?.reqs || 0),
      totalPromptTokens: Number(totals?.pt || 0),
      totalCompletionTokens: Number(totals?.ct || 0),
      totalTokens: Number(totals?.tt || 0),
      todayTokens: Number(todayTokens),
      byModel,
    };
  }

  // ---- Full JSON Export & Import for Migration ----
  public exportFullSnapshot() {
    return {
      schemaVersion: 3,
      exportedAt: new Date().toISOString(),
      groups: this.listGroups(),
      tasks: this.listTasks(),
      models: this.listModels(),
      memories: this.listMemories(),
      assistants: this.listAssistants(),
      skills: this.listDbSkills(),
      mcpServers: this.listMcpServers(),
      scheduledJobs: this.listScheduledJobs(),
      settings: this.getAllSettings(),
    };
  }

  public importFullSnapshot(snapshot: Record<string, unknown>): {
    importedTasks: number;
    importedMemories: number;
    importedSkills: number;
    importedMcp: number;
    importedModels: number;
  } {
    let importedTasks = 0;
    let importedMemories = 0;
    let importedSkills = 0;
    let importedMcp = 0;
    let importedModels = 0;

    if (Array.isArray(snapshot.groups)) {
      for (const g of snapshot.groups as Array<Record<string, unknown>>) {
        if (!g?.id || !g?.name) continue;
        const san = this.sanitizeGroupFolders(
          Array.isArray(g.folders) ? (g.folders as string[]) : [],
          typeof g.primaryFolder === 'string' ? g.primaryFolder : null
        );
        this.db.run(
          `INSERT OR REPLACE INTO groups (id, name, folders_json, primary_folder, pinned, sort_order, collapsed, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            String(g.id),
            String(g.name),
            JSON.stringify(san.folders),
            san.primaryFolder,
            g.pinned ? 1 : 0,
            Number(g.sortOrder || 0),
            g.collapsed ? 1 : 0,
            Number(g.createdAt || Date.now()),
          ]
        );
      }
    }

    if (Array.isArray(snapshot.models)) {
      for (const m of snapshot.models as Array<Record<string, unknown>>) {
        if (!m?.id || !m?.baseUrl || !m?.modelId) continue;
        this.upsertModel(
          {
            id: String(m.id),
            modelId: String(m.modelId),
            displayName: String(m.displayName || m.modelId),
            vendorId: String(m.vendorId || 'custom'),
            vendorName: String(m.vendorName || '自定义'),
            baseUrl: String(m.baseUrl),
            apiKey: String(m.apiKey || ''),
            apiFormat: m.apiFormat === 'anthropic' ? 'anthropic' : 'openai',
            supportsThinking: m.supportsThinking !== false,
            supportsTools: m.supportsTools !== false,
            contextWindow: Number(m.contextWindow || 0) || undefined,
            maxOutputTokens: typeof m.maxOutputTokens === 'number' ? m.maxOutputTokens : undefined,
            source: (String(m.source || 'manual') as DbModelConfig['source']),
          },
          false
        );
        importedModels++;
      }
      if (importedModels > 0) this.writeModelsToJsonFile();
    }

    if (Array.isArray(snapshot.memories)) {
      for (const mem of snapshot.memories as Array<Record<string, unknown>>) {
        if (!mem?.content) continue;
        this.db.run(
          'INSERT OR REPLACE INTO memories (id, content, category, enabled, created_at) VALUES (?, ?, ?, ?, ?)',
          [
            String(mem.id || `mem-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`),
            String(mem.content),
            String(mem.category || '偏好'),
            mem.enabled === false ? 0 : 1,
            Number(mem.createdAt || Date.now()),
          ]
        );
        importedMemories++;
      }
    }

    if (Array.isArray(snapshot.assistants)) {
      for (const a of snapshot.assistants as Array<Record<string, unknown>>) {
        if (!a?.id || !a?.name || !a?.systemPrompt) continue;
        this.db.run(
          'INSERT OR REPLACE INTO assistants (id, name, tagline, system_prompt, built_in, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          [
            String(a.id),
            String(a.name),
            String(a.tagline || ''),
            String(a.systemPrompt),
            a.builtIn ? 1 : 0,
            Number(a.createdAt || Date.now()),
          ]
        );
      }
    }

    if (Array.isArray(snapshot.skills)) {
      for (const s of snapshot.skills as Array<Record<string, unknown>>) {
        if (!s?.command || !s?.label || !s?.systemPrompt) continue;
        if (s.builtIn) continue;
        this.upsertSkill({
          id: typeof s.id === 'string' ? s.id : undefined,
          command: String(s.command),
          label: String(s.label),
          description: String(s.description || ''),
          systemPrompt: String(s.systemPrompt),
          category: typeof s.category === 'string' ? s.category : '自定义',
          enabled: s.enabled !== false,
        });
        importedSkills++;
      }
    }

    if (Array.isArray(snapshot.mcpServers)) {
      for (const s of snapshot.mcpServers as Array<Record<string, unknown>>) {
        if (!s?.name) continue;
        this.upsertMcpServer(
          {
            id: typeof s.id === 'string' ? s.id : undefined,
            name: String(s.name),
            description: typeof s.description === 'string' ? s.description : undefined,
            transport: this.normalizeMcpTransport(s.transport ?? s.type, s.url, s.command),
            command: typeof s.command === 'string' ? s.command : undefined,
            args: Array.isArray(s.args) ? s.args.map(String) : [],
            env: s.env && typeof s.env === 'object' ? (s.env as Record<string, string>) : {},
            url: typeof s.url === 'string' ? s.url : undefined,
            headers:
              s.headers && typeof s.headers === 'object'
                ? (s.headers as Record<string, string>)
                : {},
            enabled: s.enabled !== false,
          },
          false
        );
        importedMcp++;
      }
      if (importedMcp > 0) this.writeMcpToJsonFile();
    }

    if (Array.isArray(snapshot.scheduledJobs)) {
      for (const j of snapshot.scheduledJobs as Array<Record<string, unknown>>) {
        if (!j?.id || !j?.name || !j?.prompt) continue;
        this.db.run(
          `INSERT OR REPLACE INTO scheduled_jobs (
             id, name, prompt, schedule_type, interval_minutes, cron_time, weekday, schedule_label,
             workspace_dir, permission_mode, model_ref_id, enabled, last_run_at, next_run_at, last_task_id
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            String(j.id),
            String(j.name),
            String(j.prompt),
            String(j.scheduleType || 'interval'),
            Number(j.intervalMinutes || 60),
            typeof j.cronTime === 'string' ? j.cronTime : null,
            typeof j.weekday === 'number' ? j.weekday : null,
            String(j.scheduleLabel || '每 60 分钟'),
            typeof j.workspaceDir === 'string' ? j.workspaceDir : null,
            j.permissionMode === 'full' ? 'full' : 'readonly',
            typeof j.modelRefId === 'string' ? j.modelRefId : null,
            j.enabled ? 1 : 0,
            typeof j.lastRunAt === 'number' ? j.lastRunAt : null,
            typeof j.nextRunAt === 'number' ? j.nextRunAt : null,
            typeof j.lastTaskId === 'string' ? j.lastTaskId : null,
          ]
        );
      }
    }

    if (Array.isArray(snapshot.tasks)) {
      for (const t of snapshot.tasks as Array<Record<string, unknown>>) {
        if (!t?.id || !t?.title) continue;
        this.db.run(
          `INSERT OR REPLACE INTO tasks (
             id, title, group_id, pinned, archived, pin_order, status, updated_at,
             assistant_id, assistant_name, assistant_system_prompt, plan_json, workspace_dir,
             context_summary, compacted_before_ts, compacted_count
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            String(t.id),
            String(t.title),
            typeof t.groupId === 'string' ? t.groupId : null,
            t.pinned ? 1 : 0,
            t.archived ? 1 : 0,
            Number(t.pinOrder || 0),
            String(t.status || 'done'),
            Number(t.updatedAt || Date.now()),
            typeof t.assistantId === 'string' ? t.assistantId : null,
            typeof t.assistantName === 'string' ? t.assistantName : null,
            typeof t.assistantSystemPrompt === 'string' ? t.assistantSystemPrompt : null,
            t.plan ? JSON.stringify(t.plan) : null,
            typeof t.workspaceDir === 'string' ? t.workspaceDir : null,
            typeof t.contextSummary === 'string' ? t.contextSummary : null,
            Number(t.compactedBeforeTs || 0),
            Number(t.compactedCount || 0),
          ]
        );
        if (Array.isArray(t.messages)) {
          for (const m of t.messages as Array<Record<string, unknown>>) {
            if (!m?.id || !m?.role) continue;
            this.db.run(
              `INSERT OR REPLACE INTO messages (
                 id, task_id, role, content, thinking, thinking_expanded, status_text, duration_sec,
                 prompt_tokens, completion_tokens, total_tokens, finish_reason, feedback, model,
                 context_files_json, skill_command, tool_calls_json, error, created_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                String(m.id),
                String(t.id),
                String(m.role),
                String(m.content || ''),
                typeof m.thinking === 'string' ? m.thinking : null,
                m.thinkingExpanded === false ? 0 : 1,
                null,
                typeof m.durationSec === 'number' ? m.durationSec : null,
                Number(m.promptTokens || 0),
                Number(m.completionTokens || 0),
                Number(m.totalTokens || 0),
                typeof m.finishReason === 'string' ? m.finishReason : null,
                typeof m.feedback === 'string' ? m.feedback : null,
                typeof m.model === 'string' ? m.model : null,
                m.contextFiles ? JSON.stringify(m.contextFiles) : null,
                typeof m.skillCommand === 'string' ? m.skillCommand : null,
                m.toolCalls ? JSON.stringify(m.toolCalls) : null,
                typeof m.error === 'string' ? m.error : null,
                Number(m.createdAt || Date.now()),
              ]
            );
          }
        }
        if (Array.isArray(t.artifacts)) {
          for (const a of t.artifacts as Array<Record<string, unknown>>) {
            if (!a?.title || typeof a.code !== 'string') continue;
            this.saveArtifactToDisk({
              taskId: String(t.id),
              messageId: typeof a.messageId === 'string' ? a.messageId : undefined,
              title: String(a.title),
              language:
                a.language === 'svg' || a.language === 'markdown' || a.language === 'code'
                  ? a.language
                  : 'html',
              code: a.code,
            });
          }
        }
        importedTasks++;
      }
    }

    if (snapshot.settings && typeof snapshot.settings === 'object') {
      for (const [k, v] of Object.entries(snapshot.settings as Record<string, unknown>)) {
        this.db.run(
          'INSERT INTO kv_settings (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json',
          [k, JSON.stringify(v)]
        );
      }
    }

    this.migrateLegacySettingsOnce();
    this.flushPersist();

    return {
      importedTasks,
      importedMemories,
      importedSkills,
      importedMcp,
      importedModels,
    };
  }

  public resetAllData(): void {
    const tables = [
      'groups',
      'tasks',
      'messages',
      'artifacts',
      'memories',
      'kb_documents',
      'kb_chunks',
      'scheduled_jobs',
      'usage_logs',
    ];
    for (const t of tables) {
      this.db.run(`DELETE FROM ${t}`);
    }
    this.flushPersist();
  }
}
