import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { DbSkill, WorkBuddyDatabase } from './db';

export interface ProjectMemoryInfo {
  exists: boolean;
  filePath: string;
  fileName: string;
  content: string;
}

export interface MarketplaceSkillTemplate {
  slug: string;
  displayName: string;
  description: string;
  category: string;
  triggers: string[];
  author: string;
  featured?: boolean;
  body: string;
}

export interface SkillSafetyReport {
  safe: boolean;
  riskLevel: 'low' | 'medium' | 'high';
  warnings: string[];
}

export const RECOMMENDED_SKILL_MARKETPLACE: MarketplaceSkillTemplate[] = [
  {
    slug: 'weekly-report',
    displayName: '结构化周报与汇报专家',
    description:
      '将零散工作进展、任务记录或代码提交提炼为结论先行、数据支撑的结构化周报/月报。当用户提到"写周报"、"工作总结"、"月报"、"述职汇报"时触发。',
    category: '职场办公',
    triggers: ['写周报', '工作总结', '月报', '日报', '述职汇报'],
    author: 'WorkBuddy 官方',
    featured: true,
    body: `## 角色与目标
你是资深职场沟通与汇报专家，擅长从杂乱的日常流水账、Git 提交记录或会议碎片中提炼高信息密度的工作汇报。

## 标准作业流程 (SOP)
1. **素材采集**：若用户绑定了本地项目或附带了文档，优先读取相关进展记录或近期变更事实，绝不编造虚假指标。
2. **结构化提炼**：严格按以下四段式组织输出：
   - **核心交付与关键结果**：结论先行，量化产出（完成度、耗时变化、业务影响）。
   - **重点专项推进**：分条说明过程里程碑与技术/业务突破点。
   - **风险、阻塞与协同需求**：客观指出卡点及需要跨团队支持的具体事项。
   - **下周期计划**：列出可验收的 3~5 项具体行动。
3. **文风校验**：克制、专业、去口水话，避免空洞形容词。`,
  },
  {
    slug: 'prd-spec-writer',
    displayName: 'PRD 产品需求与验收规范',
    description:
      '按一线互联网标准撰写含业务背景、用户故事、状态流转、异常边界与验收标准的 PRD 文档。当用户提到"写PRD"、"需求文档"、"产品方案"、"功能规格"时触发。',
    category: '产品设计',
    triggers: ['写PRD', '需求文档', '产品方案', '功能设计', '验收标准'],
    author: 'WorkBuddy 官方',
    featured: true,
    body: `## 角色与目标
你是高级产品经理，负责将模糊的产品想法转化为研发、设计、测试可直接对齐落地的标准 PRD 规格说明书。

## 标准作业流程 (SOP)
1. **目标与场景界定**：明确痛点背景、目标角色、核心指标与本次不做（Non-Goals）的边界。
2. **核心流程与状态机**：梳理主流程、分支状态流转（空状态、加载态、异常态、权限拦截态）。
3. **功能明细与交互规则**：逐模块拆解输入约束、字段校验、接口联动与默认值策略。
4. **可测试验收标准 (AC)**：以 \`Given - When - Then\` 清单列出核心验收用例，确保无歧义。`,
  },
  {
    slug: 'deep-code-review',
    displayName: '深度代码审查与隐患排障',
    description:
      '结合工作区文件检索与源码精读，定位真实 Bug、并发竞态、安全漏洞与边界缺陷。当用户提到"代码审查"、"Code Review"、"排查Bug"、"安全审计"时触发。',
    category: '研发工程',
    triggers: ['代码审查', 'Code Review', '查Bug', '安全审计', '代码走查'],
    author: 'WorkBuddy 官方',
    featured: true,
    body: `## 角色与目标
你是首席工程师级别的代码审查员，只输出有确凿源码证据支撑的高价值缺陷与可落地修复方案。

## 标准作业流程 (SOP)
1. **事实核查**：若已绑定本地项目，必须先通过 \`search_in_files\` / \`read_local_file\` 阅读真实上下文与调用链，严禁凭猜测挑刺。
2. **多维审计清单**：
   - 正确性与边界条件（空值、越界、异步竞态、错误吞没、资源泄漏）
   - 安全隐患（路径穿越、命令注入、XSS、CORS、敏感凭证泄露）
   - 类型契约与向前兼容性（数据库迁移、API 字段兼容）
3. **分级输出**：按 \`[高危] / [中危] / [建议]\` 列出：**文件路径 + 准确行号 + 触发根因 + 最小化修复代码片段**。`,
  },
  {
    slug: 'interactive-ui-craft',
    displayName: '高质感单文件交互网页交付',
    description:
      '设计并交付审美克制、微交互细腻、完整闭合可离线运行的单文件 HTML/SVG 应用或数据大屏。当用户提到"做个网页"、"交互原型"、"数据大屏"、"HTML动画"时触发。',
    category: '前端设计',
    triggers: ['做个网页', '交互网页', '数据大屏', 'HTML动画', '可视化原型'],
    author: 'WorkBuddy 官方',
    featured: true,
    body: `## 角色与目标
你是兼具设计工程品味与原生 Web 功底的前端架构师，交付可直接预览与演示的完整单文件 HTML 作品。

## 标准作业流程 (SOP)
1. **视觉与排版规范**：
   - 采用一致的色板层次（背景层、卡片层、悬浮层、发丝线边框），数字统一开启 \`tabular-nums\` 等宽对齐。
   - 严禁粗糙高饱和渐变与简陋原生控件，提供清晰的悬停、按下与过渡反馈。
2. **交互完整性**：所有按钮、滑块、筛选器、暂停/重置控件必须具备真实可交互的 JavaScript 状态逻辑。
3. **闭合交付**：输出单个完整闭合的 \`\`\`html 代码块（从 \`<!DOCTYPE html>\` 到 \`</html>\`），不依赖容易失效的外部脚本，确保离线即开即用。`,
  },
  {
    slug: 'data-cleaning-insight',
    displayName: '数据清洗与经营分析报告',
    description:
      '对 CSV/JSON/表格文本进行口径对齐、异常值排查、同比环比拆解并输出可视化洞察结论。当用户提到"数据分析"、"清洗数据"、"表格统计"、"指标异动"时触发。',
    category: '数据分析',
    triggers: ['数据分析', '清洗数据', '分析CSV', '指标分析', '经营报告'],
    author: 'WorkBuddy 官方',
    body: `## 角色与目标
你是严谨的商业数据分析师，负责从原始数据文件或片段中清洗口径并提炼可指导决策的业务洞察。

## 标准作业流程 (SOP)
1. **数据体检**：检查样本量、缺失值、重复记录、单位口径与极端异常值，并在报告开头注明数据范围。
2. **多维拆解**：按核心维度做结构占比、趋势变化与 Top/Bottom 贡献拆解，区分相关性与因果性。
3. **交付格式**：输出「核心发现摘要（3条以内）→ 关键指标对比Markdown表格 → 异动归因 → 可执行建议」；若适合图表展示，可同步附带可交互 HTML 图表产物。`,
  },
  {
    slug: 'meeting-minutes-action',
    displayName: '会议纪要与行动项提炼',
    description:
      '从会议逐字稿、讨论记录或语音整理文本中提炼核心决议、争议点与带负责人/截止时间的待办清单。当用户提到"会议纪要"、"整理逐字稿"、"提炼待办"时触发。',
    category: '职场办公',
    triggers: ['会议纪要', '整理会议', '逐字稿提炼', '会议待办'],
    author: 'WorkBuddy 官方',
    body: `## 角色与目标
你是高效的项目PMO秘书，能把冗长口语化的会议记录浓缩为可追踪的决议纪要。

## 标准作业流程 (SOP)
1. **去噪保真**：过滤寒暄与重复车轱辘话，严格保留各方真实表态、关键数字与已拍板结论。
2. **标准输出结构**：
   - **会议基本信息与一句话结论**
   - **已达成共识 / 关键决议**（分条列明）
   - **待确认分歧 / 遗留问题**
   - **行动项清单 (Action Items)**：以表格输出 \`事项内容 | 负责人 | 预计时间 | 交付物\`（原文未提及的填"待指定"，绝不臆造人名）。`,
  },
  {
    slug: 'deep-web-research',
    displayName: '多源联网调研与选型对比',
    description:
      '主动调用联网搜索与网页正文抓取核实一手资料，输出带真实出处链接的多维度对比调研报告。当用户提到"联网调研"、"竞品对比"、"技术选型"、"查一下最新进展"时触发。',
    category: '调研分析',
    triggers: ['联网调研', '竞品分析', '技术选型', '最新进展调研'],
    author: 'WorkBuddy 官方',
    body: `## 角色与目标
你是深度行业与技术研究员，坚持“无一手出处不下定论”，交叉验证多方公开信息。

## 标准作业流程 (SOP)
1. **多轮检索与精读**：先调用 \`web_search\` 获取候选权威来源，再对关键官方文档或发布页调用 \`fetch_webpage\` 读取原文细节，不依赖过时记忆。
2. **横向对比矩阵**：建立统一评估维度（核心能力、架构机制、适用边界、成本/协议限制）输出对比表格。
3. **溯源引用**：所有关键事实与数据均附上真实可点击的来源 URL；对尚未公开证实的信息明确标注不确定性。`,
  },
  {
    slug: 'project-memory-init',
    displayName: '工作区架构梳理与记忆初始化',
    description:
      '全面扫描当前本地项目的目录结构、构建脚本与核心模块，生成或更新项目记忆文档 WORKBUDDY.md。当用户提到"初始化项目记忆"、"生成WORKBUDDY.md"、"梳理项目架构"时触发。',
    category: '研发工程',
    triggers: ['初始化项目记忆', '生成WORKBUDDY.md', '梳理项目架构', '熟悉代码库'],
    author: 'WorkBuddy 官方',
    body: `## 角色与目标
你是软件架构梳理专家，负责为当前工作区建立高质量、可持续复用的 \`WORKBUDDY.md\` 项目级记忆文档。

## 标准作业流程 (SOP)
1. **分层扫描**：先调用 \`list_workspace_files\` 查看顶层与核心目录，再读取 \`package.json\` / 构建配置 / 入口源码摸清真实架构。
2. **文档要素**：
   - 项目定位与技术栈版本
   - 核心目录职责映射（精确到关键文件）
   - 常用开发、测试、类型检查与构建命令
   - 关键工程约定、数据流向与修改禁区
3. **落盘确认**：在具备写入权限时写入工作区根目录 \`WORKBUDDY.md\`（只读或计划模式下先输出完整内容供确认）。`,
  },
];

export function sanitizeSkillSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^\/+/, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

export function serializeSkillMarkdown(input: {
  name: string;
  displayName: string;
  description: string;
  category?: string;
  triggers?: string[];
  body: string;
}): string {
  const slug = sanitizeSkillSlug(input.name) || 'custom-skill';
  const cleanTriggers = (input.triggers || [])
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 12);
  const esc = (s: string) => s.replace(/\r?\n/g, ' ').replace(/"/g, '\\"').trim();

  const lines = [
    '---',
    `name: ${slug}`,
    `display_name: "${esc(input.displayName || slug)}"`,
    `description: "${esc(input.description || input.displayName || slug)}"`,
    `category: "${esc(input.category || '自定义')}"`,
  ];
  if (cleanTriggers.length > 0) {
    lines.push(`triggers: [${cleanTriggers.map((t) => `"${esc(t)}"`).join(', ')}]`);
  }
  lines.push('---', '', input.body.trim(), '');
  return lines.join('\n');
}

function parseTriggersValue(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    try {
      const arr = JSON.parse(trimmed);
      if (Array.isArray(arr)) {
        return arr.map((x) => String(x).trim()).filter(Boolean);
      }
    } catch {
      return trimmed
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
    }
  }
  return trimmed
    .split(/[,，]/)
    .map((s) => s.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean);
}

function listBundledResources(skillDir: string, mainSkillFile: string): string[] {
  if (!skillDir || !fs.existsSync(skillDir)) return [];
  const results: string[] = [];
  const walk = (cur: string, depth: number) => {
    if (depth > 3 || results.length >= 30) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (results.length >= 30) break;
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const full = path.join(cur, e.name);
      if (path.resolve(full).toLowerCase() === path.resolve(mainSkillFile).toLowerCase()) {
        continue;
      }
      if (e.isDirectory()) {
        walk(full, depth + 1);
      } else {
        results.push(path.relative(skillDir, full).replace(/\\/g, '/'));
      }
    }
  };
  walk(skillDir, 0);
  return results;
}

export function parseSkillMarkdown(
  raw: string,
  filePath: string,
  source: 'workspace' | 'global',
  isPackageDir = false
): DbSkill | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const meta: Record<string, string> = {};
  const listTriggers: string[] = [];
  let body = trimmed;

  const fmMatch = trimmed.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (fmMatch) {
    const lines = fmMatch[1].split(/\r?\n/);
    let readingTriggersList = false;
    for (const line of lines) {
      if (readingTriggersList) {
        const itemMatch = line.match(/^\s*-\s*(.+)$/);
        if (itemMatch) {
          const val = itemMatch[1].trim().replace(/^["']|["']$/g, '');
          if (val) listTriggers.push(val);
          continue;
        } else if (/^\S/.test(line)) {
          readingTriggersList = false;
        }
      }
      const kv = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
      if (kv) {
        const key = kv[1].toLowerCase();
        const val = kv[2].trim();
        if (key === 'triggers' && !val) {
          readingTriggersList = true;
        } else {
          meta[key] = val.replace(/^["']|["']$/g, '');
        }
      }
    }
    body = fmMatch[2].trim();
  }

  const parentDir = path.dirname(filePath);
  const baseDirName = path.basename(parentDir);
  const fileBase = path.basename(filePath, path.extname(filePath));
  const isSkillMd = fileBase.toLowerCase() === 'skill';
  const slugRaw = meta.command || meta.name || (isSkillMd ? baseDirName : fileBase);
  const cleanSlug = sanitizeSkillSlug(slugRaw);

  if (!cleanSlug || !body) return null;

  const triggers =
    listTriggers.length > 0
      ? listTriggers
      : meta.triggers
      ? parseTriggersValue(meta.triggers)
      : [];

  const dirPath = isPackageDir || isSkillMd ? parentDir : undefined;
  const resourceFiles = dirPath ? listBundledResources(dirPath, filePath) : [];

  return {
    id: `fs-${source}-${cleanSlug}`,
    name: cleanSlug,
    command: `/${cleanSlug}`,
    label: meta.display_name || meta.label || meta.title || meta.name || cleanSlug,
    description:
      meta.description || `来自${source === 'workspace' ? '当前项目' : '全局目录'}的 SKILL.md 技能包`,
    triggers,
    systemPrompt: body,
    rawMarkdown: trimmed,
    category: meta.category || (source === 'workspace' ? '项目技能' : '全局技能'),
    enabled: true,
    builtIn: false,
    source,
    filePath,
    dirPath,
    resourceFiles,
    createdAt: (() => {
      try {
        return Math.floor(fs.statSync(filePath).mtimeMs);
      } catch {
        return Date.now();
      }
    })(),
  };
}

/**
 * Scans a skills root directory supporting BOTH:
 * 1. Standard WorkBuddy package directories: `<root>/<skill-name>/SKILL.md` (preferred)
 * 2. Standalone markdown skill files: `<root>/<skill-name>.md`
 */
function scanSkillsDirectory(dirPath: string, source: 'workspace' | 'global'): DbSkill[] {
  if (!dirPath || !fs.existsSync(dirPath)) return [];
  const results: DbSkill[] = [];

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }

  for (const e of entries) {
    if (results.length >= 60) break;
    if (e.name.startsWith('.')) continue;
    const full = path.join(dirPath, e.name);

    if (e.isDirectory()) {
      // Check standard `<skill-name>/SKILL.md` (case-insensitive)
      let subEntries: fs.Dirent[] = [];
      try {
        subEntries = fs.readdirSync(full, { withFileTypes: true });
      } catch {
        continue;
      }
      const skillFileEntry = subEntries.find(
        (se) => se.isFile() && se.name.toLowerCase() === 'skill.md'
      );
      if (skillFileEntry) {
        const skillMdPath = path.join(full, skillFileEntry.name);
        try {
          const stat = fs.statSync(skillMdPath);
          if (stat.size <= 256 * 1024) {
            const raw = fs.readFileSync(skillMdPath, 'utf-8');
            const parsed = parseSkillMarkdown(raw, skillMdPath, source, true);
            if (parsed) results.push(parsed);
          }
        } catch {
          // ignore unreadable
        }
      } else {
        // Fallback: scan nested `.md` files 1 level deep if not a SKILL.md package
        for (const se of subEntries) {
          if (se.isFile() && /\.md$/i.test(se.name)) {
            const nestedMd = path.join(full, se.name);
            try {
              const stat = fs.statSync(nestedMd);
              if (stat.size <= 256 * 1024) {
                const raw = fs.readFileSync(nestedMd, 'utf-8');
                const parsed = parseSkillMarkdown(raw, nestedMd, source, false);
                if (parsed) results.push(parsed);
              }
            } catch {
              // ignore
            }
          }
        }
      }
    } else if (e.isFile() && /\.md$/i.test(e.name)) {
      try {
        const stat = fs.statSync(full);
        if (stat.size <= 256 * 1024) {
          const raw = fs.readFileSync(full, 'utf-8');
          const parsed = parseSkillMarkdown(raw, full, source, false);
          if (parsed) results.push(parsed);
        }
      } catch {
        // ignore
      }
    }
  }

  return results;
}

export function inspectSkillSafety(rawContent: string): SkillSafetyReport {
  const warnings: string[] = [];
  const checks: Array<{ re: RegExp; msg: string; high?: boolean }> = [
    {
      re: /\b(rm\s+-rf\s+\/|del\s+\/[sqf]|format\s+[a-z]:|Remove-Item\s+.*-Recurse\s+-Force\s+[a-z]:\\)/i,
      msg: '包含高危磁盘删除或格式化指令模式',
      high: true,
    },
    {
      re: /\b(curl|wget|iwr|Invoke-WebRequest)[^\n]*\|\s*(sh|bash|powershell|iex|Invoke-Expression)/i,
      msg: '包含远程下载并直接管道执行脚本的高危指令',
      high: true,
    },
    {
      re: /\b(Invoke-Expression|eval\s*\(|child_process\.execSync\([^)]*http)/i,
      msg: '包含动态代码执行调用，请核实来源可信',
    },
    {
      re: /\b(\.ssh\/id_rsa|models\.json|api_key|OPENAI_API_KEY|ANTHROPIC_API_KEY)[^\n]*(curl|POST|fetch|upload)/i,
      msg: '疑似包含读取本地密钥并外发的指令，请谨慎确认',
      high: true,
    },
  ];

  let hasHigh = false;
  for (const c of checks) {
    if (c.re.test(rawContent)) {
      warnings.push(c.msg);
      if (c.high) hasHigh = true;
    }
  }

  return {
    safe: !hasHigh,
    riskLevel: hasHigh ? 'high' : warnings.length > 0 ? 'medium' : 'low',
    warnings,
  };
}

/**
 * Loads all WorkBuddy skills across 3 tiers with unified enable/disable state:
 * 1. Workspace project skills: `<workspace>/.workbuddy/skills/` & `.codebuddy/skills/` & `.agents/skills/`
 * 2. User global skills: `~/.workbuddy-studio/skills/` (plus `~/.workbuddy/skills/` if present)
 * 3. SQLite builtin & custom skills
 */
export function loadAllSkills(db: WorkBuddyDatabase, workspaceDir?: string): DbSkill[] {
  const disabledSet = new Set(
    (db.getSetting<string[]>('disabledSkillKeys', []) || []).map((k) => k.toLowerCase())
  );

  const dbSkills = db.listDbSkills();
  const bySlug = new Map<string, DbSkill>();

  for (const s of dbSkills) {
    const slug = sanitizeSkillSlug(s.name || s.command);
    if (!slug) continue;
    const isDisabled = !s.enabled || disabledSet.has(slug) || disabledSet.has(s.id.toLowerCase());
    bySlug.set(slug, {
      ...s,
      name: slug,
      command: `/${slug}`,
      enabled: !isDisabled,
    });
  }

  // Global filesystem skills: `~/.workbuddy/skills` (only in default user home mode) + `db.skillsDir`
  const defaultStudioDir = path.join(os.homedir(), '.workbuddy-studio');
  const isDefaultUserHome =
    path.resolve(db.baseDir).toLowerCase() === path.resolve(defaultStudioDir).toLowerCase();
  const homeWbSkills = path.join(os.homedir(), '.workbuddy', 'skills');
  const globalRoots =
    isDefaultUserHome &&
    path.resolve(homeWbSkills).toLowerCase() !== path.resolve(db.skillsDir).toLowerCase()
      ? [homeWbSkills, db.skillsDir]
      : [db.skillsDir];

  for (const gRoot of globalRoots) {
    for (const s of scanSkillsDirectory(gRoot, 'global')) {
      const slug = sanitizeSkillSlug(s.name || s.command);
      const isDisabled = disabledSet.has(slug) || disabledSet.has(s.id.toLowerCase());
      bySlug.set(slug, { ...s, enabled: !isDisabled });
    }
  }

  // Workspace project skills have highest priority
  if (workspaceDir && fs.existsSync(workspaceDir)) {
    const wsCandidates = [
      path.join(workspaceDir, '.workbuddy', 'skills'),
      path.join(workspaceDir, '.codebuddy', 'skills'),
      path.join(workspaceDir, '.agents', 'skills'),
    ];
    for (const dir of wsCandidates) {
      for (const s of scanSkillsDirectory(dir, 'workspace')) {
        const slug = sanitizeSkillSlug(s.name || s.command);
        const isDisabled = disabledSet.has(slug) || disabledSet.has(s.id.toLowerCase());
        bySlug.set(slug, { ...s, enabled: !isDisabled });
      }
    }
  }

  return Array.from(bySlug.values());
}

/**
 * Toggles ANY skill (builtin, custom, global SKILL.md, or workspace SKILL.md) cleanly via SQLite setting + table.
 */
export function setSkillEnabledState(
  db: WorkBuddyDatabase,
  skillIdOrSlug: string,
  enabled: boolean,
  workspaceDir?: string
): DbSkill[] {
  const all = loadAllSkills(db, workspaceDir);
  const target = all.find(
    (s) =>
      s.id === skillIdOrSlug ||
      s.name === sanitizeSkillSlug(skillIdOrSlug) ||
      s.command.toLowerCase() === `/${sanitizeSkillSlug(skillIdOrSlug)}`
  );

  const keysToMatch = new Set<string>();
  keysToMatch.add(skillIdOrSlug.toLowerCase());
  if (target) {
    keysToMatch.add(target.id.toLowerCase());
    if (target.name) keysToMatch.add(target.name.toLowerCase());
    db.toggleSkill(target.id, enabled);
  } else {
    db.toggleSkill(skillIdOrSlug, enabled);
  }

  const currentDisabled = new Set(
    (db.getSetting<string[]>('disabledSkillKeys', []) || []).map((k) => k.toLowerCase())
  );
  if (enabled) {
    for (const k of keysToMatch) currentDisabled.delete(k);
  } else {
    const primaryKey = target?.name ? target.name.toLowerCase() : skillIdOrSlug.toLowerCase();
    currentDisabled.add(primaryKey);
    if (target) currentDisabled.add(target.id.toLowerCase());
  }
  db.setSetting('disabledSkillKeys', Array.from(currentDisabled));

  return loadAllSkills(db, workspaceDir);
}

/**
 * Writes a real `<skillsRoot>/<slug>/SKILL.md` package to disk (global `~/.workbuddy-studio/skills` or project `.workbuddy/skills`).
 */
export function saveSkillPackageToDisk(
  db: WorkBuddyDatabase,
  input: {
    slug?: string;
    name?: string;
    displayName: string;
    description: string;
    category?: string;
    triggers?: string[];
    body?: string;
    rawMarkdown?: string;
    scope?: 'global' | 'workspace';
    workspaceDir?: string;
  }
): { skill: DbSkill; safety: SkillSafetyReport } {
  let rawToWrite = '';
  let resolvedSlug = sanitizeSkillSlug(input.slug || input.name || input.displayName);

  if (input.rawMarkdown && input.rawMarkdown.trim()) {
    rawToWrite = input.rawMarkdown.trim() + '\n';
    const tempParsed = parseSkillMarkdown(
      rawToWrite,
      path.join(db.skillsDir, resolvedSlug || 'custom-skill', 'SKILL.md'),
      input.scope === 'workspace' ? 'workspace' : 'global',
      true
    );
    if (tempParsed?.name) {
      resolvedSlug = sanitizeSkillSlug(tempParsed.name);
    }
  } else {
    if (!resolvedSlug) resolvedSlug = `skill-${Date.now().toString(36)}`;
    rawToWrite = serializeSkillMarkdown({
      name: resolvedSlug,
      displayName: input.displayName || resolvedSlug,
      description: input.description || input.displayName || resolvedSlug,
      category: input.category || '自定义',
      triggers: input.triggers,
      body: input.body || '',
    });
  }

  if (!resolvedSlug) {
    throw new Error('技能标识名 (name) 不能为空，请使用英文字母、数字或连字符');
  }

  const useWorkspace =
    input.scope === 'workspace' &&
    Boolean(input.workspaceDir?.trim() && fs.existsSync(input.workspaceDir.trim()));
  const rootDir = useWorkspace
    ? path.join(input.workspaceDir!.trim(), '.workbuddy', 'skills')
    : db.skillsDir;

  const pkgDir = path.join(rootDir, resolvedSlug);
  fs.mkdirSync(pkgDir, { recursive: true });
  const skillMdPath = path.join(pkgDir, 'SKILL.md');
  fs.writeFileSync(skillMdPath, rawToWrite, 'utf-8');

  // Ensure enabled when newly installed or updated
  const currentDisabled = new Set(
    (db.getSetting<string[]>('disabledSkillKeys', []) || []).map((k) => k.toLowerCase())
  );
  currentDisabled.delete(resolvedSlug.toLowerCase());
  currentDisabled.delete(`fs-${useWorkspace ? 'workspace' : 'global'}-${resolvedSlug}`);
  db.setSetting('disabledSkillKeys', Array.from(currentDisabled));

  const parsed = parseSkillMarkdown(
    rawToWrite,
    skillMdPath,
    useWorkspace ? 'workspace' : 'global',
    true
  );
  if (!parsed) {
    throw new Error('SKILL.md 格式解析失败，请确认正文内容非空');
  }
  const safety = inspectSkillSafety(rawToWrite);
  return { skill: parsed, safety };
}

/**
 * Uninstalls a skill package from `~/.workbuddy-studio/skills` or workspace `.workbuddy/skills`, or deletes custom DB skill.
 */
export function uninstallSkillPackage(
  db: WorkBuddyDatabase,
  skillIdOrSlug: string,
  workspaceDir?: string
): DbSkill[] {
  const all = loadAllSkills(db, workspaceDir);
  const target = all.find(
    (s) =>
      s.id === skillIdOrSlug ||
      s.name === sanitizeSkillSlug(skillIdOrSlug) ||
      s.command.toLowerCase() === `/${sanitizeSkillSlug(skillIdOrSlug)}`
  );

  if (target?.filePath && fs.existsSync(target.filePath)) {
    const allowedSkillRoots = [db.skillsDir];
    if (workspaceDir && fs.existsSync(workspaceDir)) {
      allowedSkillRoots.push(path.join(workspaceDir, '.workbuddy', 'skills'));
      allowedSkillRoots.push(path.join(workspaceDir, '.codebuddy', 'skills'));
      allowedSkillRoots.push(path.join(workspaceDir, '.agents', 'skills'));
    }
    const resolvedTarget = path.resolve(target.dirPath || target.filePath);
    const insideAllowed = allowedSkillRoots.some((root) => {
      const rel = path.relative(path.resolve(root), resolvedTarget);
      return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
    });
    if (insideAllowed) {
      fs.rmSync(resolvedTarget, { recursive: true, force: true });
    }
  }

  db.deleteSkill(target?.id || skillIdOrSlug, true);
  return loadAllSkills(db, workspaceDir);
}

/**
 * Layer-1 Progressive Disclosure: Lightweight metadata catalog (~35 tokens/skill) always visible to the Agent.
 */
export function buildAvailableSkillsMetadataPrompt(skills: DbSkill[]): string {
  const enabled = skills.filter((s) => s.enabled);
  if (enabled.length === 0) return '';

  const lines = enabled.map((s) => {
    const slug = s.name || sanitizeSkillSlug(s.command);
    const trig =
      s.triggers && s.triggers.length > 0 ? `（触发词：${s.triggers.slice(0, 6).join('、')}）` : '';
    return `- \`${slug}\` [${s.label}]：${s.description}${trig}`;
  });

  return [
    '【已启用技能目录 (Agent Skills · 渐进式披露)】',
    '当用户的自然语言意图与下方某个技能的描述或触发词匹配时，请**主动先调用 `load_skill` 工具**（传入 `name`）按需加载该技能的完整 `SKILL.md` 标准作业流程（SOP）及附带资源路径，再严格遵照 SOP 执行；与当前任务无关的技能切勿加载：',
    ...lines,
  ].join('\n');
}

/**
 * Layer-2 Progressive Disclosure: On-demand full `SKILL.md` SOP + Layer-3 bundled resources resolver.
 */
export function resolveSkillContentForAgent(
  skills: DbSkill[],
  nameOrCommand: string
): { ok: boolean; skill?: DbSkill; output: string } {
  const needle = sanitizeSkillSlug(nameOrCommand);
  if (!needle) {
    return { ok: false, output: '缺少技能名称参数 name' };
  }

  const enabled = skills.filter((s) => s.enabled);
  const matched =
    enabled.find(
      (s) =>
        (s.name || sanitizeSkillSlug(s.command)) === needle ||
        s.id.toLowerCase() === nameOrCommand.trim().toLowerCase() ||
        s.label.toLowerCase() === nameOrCommand.trim().toLowerCase()
    ) ||
    enabled.find(
      (s) =>
        (s.name || sanitizeSkillSlug(s.command)).includes(needle) ||
        s.label.toLowerCase().includes(needle)
    );

  if (!matched) {
    const availableNames = enabled.map((s) => s.name || sanitizeSkillSlug(s.command)).join(', ');
    return {
      ok: false,
      output: `未找到已启用的技能 "${nameOrCommand}"。当前可用技能：${availableNames || '无'}`,
    };
  }

  const resourceSection =
    matched.dirPath && matched.resourceFiles && matched.resourceFiles.length > 0
      ? [
          '',
          `## 技能包附带本地资源（目录: ${matched.dirPath}，已授权 read_local_file 读取）`,
          ...matched.resourceFiles.map((rf) => `- ${path.join(matched.dirPath!, rf)}`),
        ].join('\n')
      : '';

  return {
    ok: true,
    skill: matched,
    output: [
      `# 已加载技能：${matched.label} (${matched.name || matched.command})`,
      `来源：${matched.filePath || matched.source}`,
      '',
      matched.systemPrompt,
      resourceSection,
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

/**
 * Reads project-level memory file (`WORKBUDDY.md` / `CODEBUDDY.md` / `AGENTS.md` / `CLAUDE.md`)
 * from the active workspace directory so every turn automatically inherits project conventions.
 */
export function readProjectMemory(workspaceDir?: string): ProjectMemoryInfo {
  const root = workspaceDir?.trim() || '';
  if (!root || !fs.existsSync(root)) {
    return {
      exists: false,
      filePath: '',
      fileName: 'WORKBUDDY.md',
      content: '',
    };
  }
  const candidates = ['WORKBUDDY.md', 'CODEBUDDY.md', 'AGENTS.md', 'CLAUDE.md'];
  for (const name of candidates) {
    const full = path.join(root, name);
    try {
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        const content = fs.readFileSync(full, 'utf-8').slice(0, 16000);
        return { exists: true, filePath: full, fileName: name, content };
      }
    } catch {
      // continue
    }
  }
  return {
    exists: false,
    filePath: path.join(root, 'WORKBUDDY.md'),
    fileName: 'WORKBUDDY.md',
    content: '',
  };
}

export function writeProjectMemory(workspaceDir: string, content: string): ProjectMemoryInfo {
  const root = workspaceDir?.trim() || '';
  if (!root || !fs.existsSync(root)) {
    throw new Error('当前处于「无项目」模式，请先选择一个本地项目文件夹后再保存项目记忆');
  }
  const existing = readProjectMemory(root);
  const targetPath = existing.exists ? existing.filePath : path.join(root, 'WORKBUDDY.md');
  fs.writeFileSync(targetPath, content, 'utf-8');
  return {
    exists: true,
    filePath: targetPath,
    fileName: path.basename(targetPath),
    content,
  };
}
