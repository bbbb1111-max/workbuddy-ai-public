import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Download,
  ExternalLink,
  FileCode2,
  FileUp,
  FolderOpen,
  Hammer,
  Loader2,
  Pencil,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  Sparkles,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ContextFile,
  MarketplaceSkillItem,
  McpScope,
  McpServerConfig,
  McpServerRuntimeStatus,
  McpTransport,
  SkillDefinition,
} from '../types';
import { bridge } from '../services/bridge';
import { DarkSelect } from './DarkSelect';

interface SkillsMcpViewProps {
  skills: SkillDefinition[];
  skillsDir?: string;
  marketplaceSkills: MarketplaceSkillItem[];
  mcpServers: McpServerConfig[];
  mcpStatuses: McpServerRuntimeStatus[];
  workspaceDir: string;
  auxiliaryModelId?: string;
  onSkillsUpdated: (skills: SkillDefinition[], marketplace?: MarketplaceSkillItem[]) => void;
  onMcpChanged: (servers: McpServerConfig[], statuses: McpServerRuntimeStatus[]) => void;
  onStartPrompt: (
    title: string,
    prompt: string,
    systemPrompt?: string,
    files?: ContextFile[],
    skillCmd?: string
  ) => void;
  onOpenAgentSettings: () => void;
  onShowToast: (msg: string) => void;
}

interface McpConnectorPreset {
  id: string;
  name: string;
  title: string;
  category: string;
  desc: string;
  transport: 'stdio' | 'sse' | 'streamableHttp';
  command?: string;
  args?: string[];
  envTemplate?: string;
  url?: string;
  headersTemplate?: string;
  needsInput?: 'none' | 'folder' | 'form';
}

const POPULAR_MCP_CONNECTORS: McpConnectorPreset[] = [
  {
    id: 'memory',
    name: 'memory',
    title: 'Memory 知识图谱记忆库',
    category: '官方核心',
    desc: '基于本地知识图谱持久化存储实体、人物关系与跨会话结构化事实，零配置即插即用。',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-memory'],
    needsInput: 'none',
  },
  {
    id: 'sequential-thinking',
    name: 'sequential-thinking',
    title: 'Sequential Thinking 结构化推演',
    category: '官方核心',
    desc: '赋予 Agent 动态分步反思、分支假设与回溯修正的结构化思考工具链。',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-sequential-thinking'],
    needsInput: 'none',
  },
  {
    id: 'filesystem-ext',
    name: 'filesystem-extra',
    title: 'Filesystem 外部目录桥接',
    category: '本地系统',
    desc: '按标准 MCP 协议将指定电脑目录（如资料盘、共享文档库）挂载给 Agent 读写。',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-filesystem'],
    needsInput: 'folder',
  },
  {
    id: 'playwright',
    name: 'playwright',
    title: 'Playwright 浏览器自动化',
    category: '网页与自动化',
    desc: '驱动真实 Chromium 浏览器完成网页点击、表单填写、DOM 抓取与端到端页面巡检。',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@playwright/mcp@latest'],
    needsInput: 'none',
  },
  {
    id: 'github',
    name: 'github',
    title: 'GitHub 仓库与 Issue/PR 协同',
    category: '研发协同',
    desc: '检索远端代码仓库、读取 PR Diff、管理 Issue 与提交评审记录（需配置 GitHub Token）。',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-github'],
    envTemplate: 'GITHUB_PERSONAL_ACCESS_TOKEN=ghp_填写你的Token',
    needsInput: 'form',
  },
  {
    id: 'tencent-lbs',
    name: 'lbs-map',
    title: '位置服务 / 地图路线规划 MCP',
    category: '办公生活',
    desc: '查询周边 POI 酒店餐饮、地理编码与驾车/公交路线规划（填入地图 API Key 或远程 SSE 地址）。',
    transport: 'sse',
    url: 'https://mcp.map.example.com/sse?key=YOUR_KEY',
    needsInput: 'form',
  },
];

const formatTransportBadge = (t: McpTransport) => {
  if (t === 'sse') return 'SSE';
  if (t === 'streamableHttp' || t === 'http') return 'Streamable HTTP';
  return 'STDIO';
};

export const SkillsMcpView: React.FC<SkillsMcpViewProps> = ({
  skills,
  skillsDir,
  marketplaceSkills,
  mcpServers,
  mcpStatuses,
  workspaceDir,
  auxiliaryModelId,
  onSkillsUpdated,
  onMcpChanged,
  onStartPrompt,
  onOpenAgentSettings,
  onShowToast,
}) => {
  const [subTab, setSubTab] = useState<'skills' | 'mcp'>('skills');

  // ---- Skills states ----
  const [skillSearch, setSkillSearch] = useState('');
  const [installedFilter, setInstalledFilter] = useState<'all' | 'enabled' | 'global' | 'workspace'>('all');
  const [marketCategory, setMarketCategory] = useState<string>('全部');
  const [installingSlug, setInstallingSlug] = useState<string | null>(null);
  const [previewMarketSkill, setPreviewMarketSkill] = useState<MarketplaceSkillItem | null>(null);

  // Skill Creator / Editor / Importer Modal state
  const [skillEditorOpen, setSkillEditorOpen] = useState(false);
  const [editorMode, setEditorMode] = useState<'form' | 'raw'>('form');
  const [editingOriginalSlug, setEditingOriginalSlug] = useState<string | null>(null);
  const [skName, setSkName] = useState('');
  const [skDisplayName, setSkDisplayName] = useState('');
  const [skDesc, setSkDesc] = useState('');
  const [skCategory, setSkCategory] = useState('职场办公');
  const [skTriggersText, setSkTriggersText] = useState('');
  const [skScope, setSkScope] = useState<'global' | 'workspace'>('global');
  const [skBody, setSkBody] = useState('');
  const [skRawMd, setSkRawMd] = useState('');
  const [savingSkill, setSavingSkill] = useState(false);
  const [pendingHighRiskWarning, setPendingHighRiskWarning] = useState<string[] | null>(null);

  // AI Skill Generator state
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiRequirement, setAiRequirement] = useState('');
  const [aiGenerating, setAiGenerating] = useState(false);

  // ---- MCP states ----
  const [mcpFormOpen, setMcpFormOpen] = useState(false);
  const [mcpJsonModalOpen, setMcpJsonModalOpen] = useState(false);
  const [mcpJsonDraft, setMcpJsonDraft] = useState('');
  const [mcpJsonScope, setMcpJsonScope] = useState<McpScope>('user');
  const [importingMcpJson, setImportingMcpJson] = useState(false);

  const [editingMcpId, setEditingMcpId] = useState<string | null>(null);
  const [mcpName, setMcpName] = useState('');
  const [mcpDesc, setMcpDesc] = useState('');
  const [mcpTransport, setMcpTransport] = useState<'stdio' | 'sse' | 'streamableHttp'>('stdio');
  const [mcpScope, setMcpScope] = useState<McpScope>('user');
  const [mcpCommand, setMcpCommand] = useState('npx');
  const [mcpArgsText, setMcpArgsText] = useState('');
  const [mcpEnvText, setMcpEnvText] = useState('');
  const [mcpUrl, setMcpUrl] = useState('');
  const [mcpHeadersText, setMcpHeadersText] = useState('');
  const [connectingMcpId, setConnectingMcpId] = useState<string | null>(null);
  const [expandedToolsServerId, setExpandedToolsServerId] = useState<string | null>(null);

  // Inline MCP tool tester
  const [testingToolKey, setTestingToolKey] = useState<string | null>(null);
  const [testArgsJson, setTestArgsJson] = useState('{}');
  const [testRunning, setTestRunning] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; output: string; durationMs: number } | null>(
    null
  );

  const enabledSkillsCount = useMemo(() => skills.filter((s) => s.enabled).length, [skills]);
  const connectedMcpCount = useMemo(
    () => mcpStatuses.filter((s) => s.enabled && s.connected).length,
    [mcpStatuses]
  );

  const installedSlugs = useMemo(
    () =>
      new Set(
        skills.map((s) =>
          (s.name || s.command.replace(/^\/+/, '')).toLowerCase()
        )
      ),
    [skills]
  );

  const computedMarketplace = useMemo(
    () =>
      marketplaceSkills.map((m) => ({
        ...m,
        installed: installedSlugs.has(m.slug.toLowerCase()),
      })),
    [marketplaceSkills, installedSlugs]
  );

  const filteredInstalledSkills = useMemo(() => {
    const q = skillSearch.trim().toLowerCase();
    return skills.filter((sk) => {
      if (installedFilter === 'enabled' && !sk.enabled) return false;
      if (installedFilter === 'global' && sk.source === 'workspace') return false;
      if (installedFilter === 'workspace' && sk.source !== 'workspace') return false;
      if (!q) return true;
      return (
        sk.label.toLowerCase().includes(q) ||
        (sk.name || sk.command).toLowerCase().includes(q) ||
        sk.description.toLowerCase().includes(q) ||
        (sk.triggers || []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [skills, installedFilter, skillSearch]);

  const marketCategories = useMemo(() => {
    const cats = new Set<string>(['全部']);
    for (const m of computedMarketplace) cats.add(m.category);
    return Array.from(cats);
  }, [computedMarketplace]);

  const filteredMarketplace = useMemo(() => {
    const q = skillSearch.trim().toLowerCase();
    return computedMarketplace.filter((m) => {
      if (marketCategory !== '全部' && m.category !== marketCategory) return false;
      if (!q) return true;
      return (
        m.displayName.toLowerCase().includes(q) ||
        m.slug.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.triggers.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [computedMarketplace, marketCategory, skillSearch]);

  // ---- Skill Handlers ----
  const openNewSkillEditor = () => {
    setEditingOriginalSlug(null);
    setEditorMode('form');
    setSkName('');
    setSkDisplayName('');
    setSkDesc('');
    setSkCategory('职场办公');
    setSkTriggersText('');
    setSkScope(workspaceDir ? 'global' : 'global');
    setSkBody(
      '## 角色与目标\n你是该领域的资深专家，按照标准流程高质量交付结果。\n\n## 标准作业流程 (SOP)\n1. 先核实上下文输入与约束条件\n2. 按步骤执行核心分析或处理\n3. 输出结构化、可直接使用的成果'
    );
    setSkRawMd('');
    setPendingHighRiskWarning(null);
    setSkillEditorOpen(true);
  };

  const openEditSkill = (sk: SkillDefinition) => {
    const slug = sk.name || sk.command.replace(/^\/+/, '');
    setEditingOriginalSlug(slug);
    setEditorMode('form');
    setSkName(slug);
    setSkDisplayName(sk.label);
    setSkDesc(sk.description);
    setSkCategory(sk.category || '自定义');
    setSkTriggersText((sk.triggers || []).join(', '));
    setSkScope(sk.source === 'workspace' ? 'workspace' : 'global');
    setSkBody(sk.systemPrompt);
    setSkRawMd(
      sk.rawMarkdown ||
        `---\nname: ${slug}\ndisplay_name: "${sk.label}"\ndescription: "${sk.description}"\ncategory: "${
          sk.category || '自定义'
        }"\n---\n\n${sk.systemPrompt}\n`
    );
    setPendingHighRiskWarning(null);
    setSkillEditorOpen(true);
  };

  const handleSaveSkillPackage = async (confirmHighRisk = false) => {
    if (editorMode === 'form') {
      if (!skDisplayName.trim() && !skName.trim()) {
        onShowToast('请填写技能名称或英文标识');
        return;
      }
      if (!skBody.trim()) {
        onShowToast('请填写 SKILL.md 的标准作业流程 (SOP) 正文');
        return;
      }
    } else if (!skRawMd.trim()) {
      onShowToast('SKILL.md 源码内容不能为空');
      return;
    }

    if (skScope === 'workspace' && !workspaceDir) {
      onShowToast('当前处于「无项目」模式，请先绑定项目目录或改存为「全局技能」');
      return;
    }

    setSavingSkill(true);
    try {
      const triggers = skTriggersText
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await bridge.saveSkill({
        name: skName.trim() || editingOriginalSlug || skDisplayName.trim(),
        displayName: skDisplayName.trim() || skName.trim(),
        description: skDesc.trim() || skDisplayName.trim(),
        category: skCategory.trim() || '自定义',
        triggers,
        body: skBody,
        rawMarkdown: editorMode === 'raw' ? skRawMd : undefined,
        scope: skScope,
        workspaceDir,
        confirmHighRisk,
      });

      if (res.requiresConfirmation && res.safety) {
        setPendingHighRiskWarning(res.safety.warnings);
        return;
      }
      if (!res.ok) {
        onShowToast(res.error || '保存技能失败');
        return;
      }

      if (res.skills) onSkillsUpdated(res.skills, res.marketplace);
      setSkillEditorOpen(false);
      setPendingHighRiskWarning(null);
      onShowToast(`已保存标准技能包 ${res.skill?.name || ''}/SKILL.md`);
    } catch (err: unknown) {
      onShowToast(err instanceof Error ? err.message : '保存技能包失败');
    } finally {
      setSavingSkill(false);
    }
  };

  const handleImportLocalSkillFile = async () => {
    const picked = await bridge.pickFiles();
    if (picked.length === 0) return;
    const file = picked[0];
    if (!file.content?.trim()) {
      onShowToast('所选文件内容为空');
      return;
    }
    const baseSlug = file.name.replace(/\.md$/i, '');
    setEditingOriginalSlug(null);
    setEditorMode('raw');
    setSkName(baseSlug.toLowerCase() === 'skill' ? '' : baseSlug);
    setSkDisplayName(baseSlug);
    setSkScope('global');
    setSkRawMd(file.content);
    setPendingHighRiskWarning(null);
    setSkillEditorOpen(true);
    onShowToast('已载入本地技能文件，核对安全与配置后点击保存即可完成安装');
  };

  const handleAiGenerateSkill = async () => {
    if (!aiRequirement.trim()) {
      onShowToast('请用一句话描述你想让 AI 掌握的技能或业务规范');
      return;
    }
    setAiGenerating(true);
    try {
      const res = await bridge.aiGenerateSkill(aiRequirement.trim(), auxiliaryModelId || 'auto');
      if (!res.ok || !res.draft) {
        onShowToast(res.error || 'AI 生成技能失败，请确认已配置可用模型');
        return;
      }
      setAiModalOpen(false);
      setAiRequirement('');
      setEditingOriginalSlug(null);
      setEditorMode('form');
      setSkName(res.draft.name);
      setSkDisplayName(res.draft.displayName);
      setSkDesc(res.draft.description);
      setSkCategory(res.draft.category || '自定义');
      setSkTriggersText((res.draft.triggers || []).join(', '));
      setSkBody(res.draft.body);
      setSkRawMd(res.draft.rawMarkdown);
      setPendingHighRiskWarning(null);
      setSkillEditorOpen(true);
      onShowToast('AI 已生成标准 SKILL.md 草案，确认后点击保存即可安装');
    } catch (err: unknown) {
      onShowToast(err instanceof Error ? err.message : 'AI 生成技能异常');
    } finally {
      setAiGenerating(false);
    }
  };

  const handleInstallFromMarketplace = async (item: MarketplaceSkillItem) => {
    setInstallingSlug(item.slug);
    try {
      const res = await bridge.installMarketplaceSkill(item.slug, 'global', workspaceDir);
      if (res.ok) {
        onSkillsUpdated(res.skills, res.marketplace);
        onShowToast(`已安装技能「${item.displayName}」到本地 skills/${item.slug}/SKILL.md`);
      }
    } catch (err: unknown) {
      onShowToast(err instanceof Error ? err.message : '安装技能失败');
    } finally {
      setInstallingSlug(null);
    }
  };

  // ---- MCP Handlers ----
  const parseKvLines = (raw: string): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const line of raw.split(/\r?\n/)) {
      const idx = line.indexOf('=');
      if (idx > 0) {
        const k = line.slice(0, idx).trim();
        const v = line.slice(idx + 1).trim();
        if (k) out[k] = v;
      }
    }
    return out;
  };

  const formatKvLines = (rec?: Record<string, string>) =>
    rec
      ? Object.entries(rec)
          .map(([k, v]) => `${k}=${v}`)
          .join('\n')
      : '';

  const resetMcpForm = () => {
    setMcpFormOpen(false);
    setEditingMcpId(null);
    setMcpName('');
    setMcpDesc('');
    setMcpTransport('stdio');
    setMcpScope('user');
    setMcpCommand('npx');
    setMcpArgsText('');
    setMcpEnvText('');
    setMcpUrl('');
    setMcpHeadersText('');
  };

  const handleSaveMcp = async () => {
    if (!mcpName.trim()) {
      onShowToast('请填写 MCP 连接器标识名称');
      return;
    }
    if (mcpTransport === 'stdio' && !mcpCommand.trim()) {
      onShowToast('Stdio 模式请填写启动命令（如 npx / node / uvx / python）');
      return;
    }
    if ((mcpTransport === 'sse' || mcpTransport === 'streamableHttp') && !mcpUrl.trim()) {
      onShowToast('远程模式请填写完整的 MCP 服务 Endpoint URL');
      return;
    }
    if (mcpScope === 'project' && !workspaceDir) {
      onShowToast('当前处于「无项目」模式，无法写入项目级 .workbuddy/mcp.json，请先选择项目或改选全局作用域');
      return;
    }

    const args = mcpArgsText
      .trim()
      .split(/\s+/)
      .filter(Boolean);

    try {
      const res = await bridge.saveMcpServer({
        id: editingMcpId || undefined,
        name: mcpName.trim(),
        description: mcpDesc.trim() || undefined,
        transport: mcpTransport,
        scope: mcpScope,
        command: mcpTransport === 'stdio' ? mcpCommand.trim() : undefined,
        args: mcpTransport === 'stdio' ? args : [],
        env: mcpTransport === 'stdio' ? parseKvLines(mcpEnvText) : {},
        url: mcpTransport !== 'stdio' ? mcpUrl.trim() : undefined,
        headers: mcpTransport !== 'stdio' ? parseKvLines(mcpHeadersText) : {},
        enabled: true,
        workspaceDir,
      });
      onMcpChanged(res.servers, res.statuses);
      onShowToast(
        `已保存 MCP 连接器「${res.server.name}」并同步至${
          mcpScope === 'project' ? '项目 .workbuddy/mcp.json' : '全局 mcp.json'
        }`
      );
      resetMcpForm();
    } catch (err: unknown) {
      onShowToast(err instanceof Error ? err.message : '保存 MCP 失败');
    }
  };

  const handleImportMcpJson = async () => {
    if (!mcpJsonDraft.trim()) {
      onShowToast('请粘贴包含 mcpServers 的标准 JSON 配置');
      return;
    }
    if (mcpJsonScope === 'project' && !workspaceDir) {
      onShowToast('当前未绑定项目目录，无法导入到项目级 .workbuddy/mcp.json');
      return;
    }
    setImportingMcpJson(true);
    try {
      const res = await bridge.importMcpJson(mcpJsonDraft, mcpJsonScope, workspaceDir);
      if (!res.ok) {
        onShowToast(res.error || '导入失败');
        return;
      }
      onMcpChanged(res.servers, res.statuses);
      setMcpJsonModalOpen(false);
      setMcpJsonDraft('');
      onShowToast(`成功从 JSON 导入 ${res.importedCount} 个 MCP 连接器`);
    } catch (err: unknown) {
      onShowToast(err instanceof Error ? err.message : 'JSON 解析或导入失败');
    } finally {
      setImportingMcpJson(false);
    }
  };

  const handleQuickAddPreset = async (preset: McpConnectorPreset) => {
    if (preset.needsInput === 'none') {
      try {
        const res = await bridge.saveMcpServer({
          name: preset.name,
          description: preset.title,
          transport: preset.transport,
          scope: 'user',
          command: preset.command,
          args: preset.args || [],
          enabled: true,
          workspaceDir,
        });
        onMcpChanged(res.servers, res.statuses);
        onShowToast(`已添加「${preset.title}」，点击连接即可握手拉取工具`);
      } catch (err: unknown) {
        onShowToast(err instanceof Error ? err.message : '添加失败');
      }
      return;
    }

    if (preset.needsInput === 'folder') {
      const folder = await bridge.pickFolder();
      if (!folder) return;
      try {
        const res = await bridge.saveMcpServer({
          name: preset.name,
          description: `${preset.title} (${folder})`,
          transport: 'stdio',
          scope: 'user',
          command: preset.command || 'npx',
          args: [...(preset.args || []), folder],
          enabled: true,
          workspaceDir,
        });
        onMcpChanged(res.servers, res.statuses);
        onShowToast(`已挂载目录并创建 MCP 连接器「${preset.name}」`);
      } catch (err: unknown) {
        onShowToast(err instanceof Error ? err.message : '添加失败');
      }
      return;
    }

    // Pre-fill visual form for presets requiring API key / endpoint customization
    setEditingMcpId(null);
    setMcpName(preset.name);
    setMcpDesc(preset.title);
    setMcpTransport(preset.transport);
    setMcpScope('user');
    setMcpCommand(preset.command || 'npx');
    setMcpArgsText((preset.args || []).join(' '));
    setMcpEnvText(preset.envTemplate || '');
    setMcpUrl(preset.url || '');
    setMcpHeadersText(preset.headersTemplate || '');
    setMcpFormOpen(true);
    onShowToast(`已预填「${preset.title}」配置，请填入您的密钥或地址后保存`);
  };

  const handleConnectMcp = async (id: string, name: string) => {
    setConnectingMcpId(id);
    try {
      const res = await bridge.connectMcpServer(id);
      onMcpChanged(mcpServers, res.statuses);
      if (res.ok) {
        setExpandedToolsServerId(id);
        onShowToast(`MCP「${name}」握手成功，发现 ${res.status.toolCount} 个工具`);
      } else {
        onShowToast(`MCP「${name}」连接失败：${res.status.lastError || '请检查命令或端点'}`);
      }
    } catch (err: unknown) {
      onShowToast(err instanceof Error ? err.message : '连接 MCP 失败');
    } finally {
      setConnectingMcpId(null);
    }
  };

  const handleRunToolTest = async (serverId: string, toolName: string) => {
    let parsedArgs: Record<string, unknown> = {};
    try {
      parsedArgs = testArgsJson.trim() ? JSON.parse(testArgsJson) : {};
    } catch {
      onShowToast('测试参数必须是合法的 JSON 对象，例如 {}');
      return;
    }
    setTestRunning(true);
    setTestResult(null);
    try {
      const res = await bridge.testMcpTool(serverId, toolName, parsedArgs);
      setTestResult({ ok: res.ok, output: res.output, durationMs: res.durationMs });
      onMcpChanged(mcpServers, res.statuses);
    } catch (err: unknown) {
      setTestResult({
        ok: false,
        output: err instanceof Error ? err.message : '调用异常',
        durationMs: 0,
      });
    } finally {
      setTestRunning(false);
    }
  };

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[var(--surface-canvas)] px-8 py-7">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Top Header & Primary Sub-Tabs (Skills vs MCP Connectors) */}
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-[19px] font-semibold text-[var(--text-primary)] tracking-tight">
              技能与 MCP 连接器
            </h1>
            <p className="text-[12.5px] text-[var(--text-muted)] mt-1 leading-relaxed">
              <strong className="text-[var(--text-secondary)] font-medium">技能 (SKILL.md)</strong>{' '}
              赋予 AI 领域方法论与 SOP（按意图渐进式自动加载）；
              <strong className="text-[var(--text-secondary)] font-medium">MCP 连接器</strong>{' '}
              赋予 AI 连接外部服务与本地系统的真实数据通道。
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setSubTab('skills')}
                className={`h-7 px-3 rounded-lg text-[12.5px] flex items-center gap-1.5 transition-colors ${
                  subTab === 'skills'
                    ? 'bg-[var(--surface-selected)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Hammer className="w-3.5 h-3.5" />
                <span>技能 Skills</span>
                <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                  {enabledSkillsCount}/{skills.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSubTab('mcp')}
                className={`h-7 px-3 rounded-lg text-[12.5px] flex items-center gap-1.5 transition-colors ${
                  subTab === 'mcp'
                    ? 'bg-[var(--surface-selected)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Plug className="w-3.5 h-3.5" />
                <span>MCP 连接器</span>
                <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                  {connectedMcpCount}/{mcpServers.length}
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenAgentSettings}
              title="配置内置文件/终端/联网等基础运行能力"
              className="h-9 px-2.5 rounded-xl bg-[var(--surface-card)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-hairline)] text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1 transition-colors"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">基础能力</span>
            </button>
          </div>
        </div>

        {/* ========================== SUB-TAB 1: SKILLS (SKILL.md) ========================== */}
        {subTab === 'skills' ? (
          <div className="space-y-7">
            {/* Search & Action Toolbar */}
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={skillSearch}
                  onChange={(e) => setSkillSearch(e.target.value)}
                  placeholder="搜索已安装技能、触发词或下方推荐技能市场..."
                  className="w-full h-9 pl-9 pr-8 rounded-xl bg-[var(--surface-card)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)]"
                />
                {skillSearch && (
                  <button
                    type="button"
                    onClick={() => setSkillSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                {skillsDir && (
                  <button
                    type="button"
                    onClick={() => bridge.openLocalPath(skillsDir)}
                    title={`打开全局技能目录：${skillsDir}`}
                    className="h-9 px-3 rounded-xl bg-[var(--surface-card)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1.5 transition-colors"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>技能目录</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleImportLocalSkillFile}
                  className="h-9 px-3 rounded-xl bg-[var(--surface-card)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-primary)] flex items-center gap-1.5 transition-colors active:scale-[0.97]"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  <span>导入技能</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAiModalOpen(true)}
                  className="h-9 px-3 rounded-xl bg-[var(--accent-mint-soft)] hover:brightness-110 border border-[var(--accent-mint)]/30 text-[12px] font-medium text-[var(--accent-mint)] flex items-center gap-1.5 transition-all active:scale-[0.97]"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>AI 创建技能</span>
                </button>
                <button
                  type="button"
                  onClick={openNewSkillEditor}
                  className="h-9 px-3.5 rounded-xl bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12px] font-semibold flex items-center gap-1.5 transition-colors active:scale-[0.97]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>新建 SKILL.md</span>
                </button>
              </div>
            </div>

            {/* Upper Section: Installed Skills */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                    已安装技能
                  </h2>
                  <span className="text-[11.5px] text-[var(--text-muted)]">
                    （已启用 {enabledSkillsCount} 项 · 元数据常驻内存，命中意图时由 Agent 自动调用 load_skill 加载正文）
                  </span>
                </div>

                <div className="flex items-center gap-1 text-[11.5px]">
                  {(
                    [
                      { id: 'all', label: `全部 (${skills.length})` },
                      { id: 'enabled', label: `已启用 (${enabledSkillsCount})` },
                      { id: 'global', label: '全局' },
                      { id: 'workspace', label: '当前项目' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setInstalledFilter(f.id)}
                      className={`h-6 px-2.5 rounded-md transition-colors ${
                        installedFilter === f.id
                          ? 'bg-[var(--surface-selected)] text-[var(--text-primary)] font-medium'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredInstalledSkills.length === 0 ? (
                <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] py-10 px-4 text-center">
                  <div className="text-[13px] text-[var(--text-secondary)]">
                    {skills.length === 0
                      ? '尚未安装任何技能包'
                      : '当前筛选条件下没有匹配的已安装技能'}
                  </div>
                  <div className="text-[12px] text-[var(--text-muted)] mt-1">
                    可从下方「推荐技能市场」一键安装，或点击右上角通过 AI 自然语言自动生成专属 SKILL.md。
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {filteredInstalledSkills.map((sk) => {
                    const slug = sk.name || sk.command.replace(/^\/+/, '');
                    const isProject = sk.source === 'workspace';
                    const resCount = sk.resourceFiles?.length || 0;

                    return (
                      <div
                        key={sk.id}
                        className={`group rounded-xl bg-[var(--surface-card)] border p-4 flex flex-col justify-between gap-3 transition-colors ${
                          sk.enabled
                            ? 'border-[var(--border-hairline)] hover:border-[var(--border-subtle)]'
                            : 'border-[var(--border-hairline)] opacity-65'
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[14px] font-semibold text-[var(--text-primary)] truncate">
                                  {sk.label}
                                </span>
                                <span
                                  className={`px-1.5 py-[1px] rounded text-[10px] font-medium ${
                                    isProject
                                      ? 'bg-[var(--accent-mint-soft)] text-[var(--accent-mint)]'
                                      : 'bg-white/[0.06] text-[var(--text-secondary)]'
                                  }`}
                                >
                                  {isProject ? '当前项目' : '全局'}
                                </span>
                                {sk.category && (
                                  <span className="px-1.5 py-[1px] rounded bg-white/[0.04] text-[10px] text-[var(--text-muted)]">
                                    {sk.category}
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 flex items-center gap-2 text-[11px] font-mono text-[var(--text-muted)]">
                                <span>{slug}/SKILL.md</span>
                                {resCount > 0 && (
                                  <span className="text-[var(--accent-mint)]">
                                    · 含 {resCount} 个资源文件
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Enable / Disable switch works for ALL skills! */}
                            <button
                              type="button"
                              role="switch"
                              aria-checked={sk.enabled}
                              title={
                                sk.enabled
                                  ? '已启用：元数据常驻，Agent 可按意图自动加载'
                                  : '已关闭：不占用上下文，也不会被自动触发'
                              }
                              onClick={async () => {
                                const res = await bridge.toggleSkill(sk.id, !sk.enabled, workspaceDir);
                                onSkillsUpdated(res.skills, res.marketplace);
                                onShowToast(
                                  !sk.enabled
                                    ? `已启用技能「${sk.label}」`
                                    : `已停用技能「${sk.label}」（不占用上下文）`
                                );
                              }}
                              className={`relative w-9 h-[20px] rounded-full transition-colors cursor-pointer shrink-0 mt-0.5 ${
                                sk.enabled ? 'bg-[var(--accent-mint)]' : 'bg-[#3a3a3f]'
                              }`}
                            >
                              <span
                                className={`block w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${
                                  sk.enabled ? 'translate-x-[18px]' : 'translate-x-[2px]'
                                }`}
                              />
                            </button>
                          </div>

                          <p className="text-[12px] text-[var(--text-secondary)] mt-2.5 leading-relaxed line-clamp-2">
                            {sk.description}
                          </p>

                          {sk.triggers && sk.triggers.length > 0 && (
                            <div className="mt-2.5 flex items-center gap-1 flex-wrap">
                              {sk.triggers.slice(0, 4).map((trig) => (
                                <span
                                  key={trig}
                                  className="px-1.5 py-[1px] rounded bg-[var(--surface-canvas)] border border-[var(--border-hairline)] text-[10.5px] text-[var(--text-muted)]"
                                >
                                  {trig}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="pt-2.5 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onStartPrompt(
                                `${sk.label}`,
                                `请按照「${sk.label}」技能的标准流程帮我处理接下来的任务。`,
                                sk.systemPrompt,
                                [],
                                sk.command
                              )
                            }
                            className="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] text-[11.5px] text-[var(--text-primary)] flex items-center gap-1 transition-colors"
                          >
                            <span>立即试用</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditSkill(sk)}
                              title="查看 / 编辑 SKILL.md"
                              className="h-7 px-2 rounded-md text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.06] flex items-center gap-1 transition-colors"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>编辑</span>
                            </button>
                            {sk.filePath && (
                              <button
                                type="button"
                                onClick={() => bridge.revealLocalPath(sk.filePath!)}
                                title={`在资源管理器中定位：${sk.filePath}`}
                                className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.06] transition-colors"
                              >
                                <FolderOpen className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await bridge.deleteSkill(sk.id, workspaceDir);
                                onSkillsUpdated(res.skills, res.marketplace);
                                onShowToast(`已卸载技能「${sk.label}」`);
                              }}
                              title="卸载该技能包"
                              className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--accent-danger)] hover:bg-red-500/10 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Lower Section: Recommended Skill Marketplace */}
            <section className="space-y-3 pt-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                    推荐技能市场
                  </h2>
                  <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                    精选官方标准 SKILL.md 流程包，一键安装到本地技能目录并支持按需二次定制。
                  </p>
                </div>

                <div className="flex items-center gap-1 flex-wrap">
                  {marketCategories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setMarketCategory(cat)}
                      className={`h-6 px-2.5 rounded-md text-[11.5px] transition-colors ${
                        marketCategory === cat
                          ? 'bg-[var(--surface-selected)] text-[var(--text-primary)] font-medium'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredMarketplace.map((item) => {
                  const busy = installingSlug === item.slug;
                  return (
                    <div
                      key={item.slug}
                      className="rounded-xl bg-[var(--surface-card)]/75 border border-[var(--border-hairline)] hover:border-[var(--border-subtle)] p-4 flex flex-col justify-between gap-3 transition-colors"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                                {item.displayName}
                              </span>
                              <span className="px-1.5 py-[1px] rounded bg-white/[0.05] text-[10px] text-[var(--text-muted)]">
                                {item.category}
                              </span>
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)] mt-0.5 font-mono">
                              {item.slug} · {item.author}
                            </div>
                          </div>

                          {item.installed ? (
                            <span className="h-7 px-2.5 rounded-lg bg-white/[0.04] text-[11.5px] text-[var(--text-muted)] inline-flex items-center gap-1 shrink-0">
                              <Check className="w-3 h-3 text-[var(--accent-mint)]" />
                              已安装
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleInstallFromMarketplace(item)}
                              className="h-7 px-3 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[11.5px] font-semibold inline-flex items-center gap-1 shrink-0 transition-colors active:scale-[0.96] disabled:opacity-50"
                            >
                              {busy ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Download className="w-3 h-3" />
                              )}
                              <span>安装</span>
                            </button>
                          )}
                        </div>

                        <p className="text-[12px] text-[var(--text-secondary)] mt-2.5 leading-relaxed line-clamp-2">
                          {item.description}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-1 flex-wrap min-w-0">
                          {item.triggers.slice(0, 3).map((trig) => (
                            <span
                              key={trig}
                              className="px-1.5 py-[1px] rounded bg-[var(--surface-canvas)] text-[10.5px] text-[var(--text-muted)]"
                            >
                              {trig}
                            </span>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => setPreviewMarketSkill(item)}
                          className="text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)] shrink-0"
                        >
                          预览 SOP →
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        ) : (
          /* ========================== SUB-TAB 2: MCP CONNECTORS ========================== */
          <div className="space-y-7">
            {/* MCP Toolbar */}
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="text-[12px] text-[var(--text-muted)]">
                支持 <code className="font-mono text-[var(--text-secondary)]">stdio</code>、
                <code className="font-mono text-[var(--text-secondary)]">sse</code>、
                <code className="font-mono text-[var(--text-secondary)]">streamableHttp</code> 三种标准传输协议；同时识别全局{' '}
                <code className="font-mono text-[var(--text-secondary)]">mcp.json</code> 与项目级{' '}
                <code className="font-mono text-[var(--text-secondary)]">.workbuddy/mcp.json</code>。
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={async () => {
                    const p = await bridge.revealMcpFile();
                    if (p) onShowToast(`已定位全局配置：${p}`);
                  }}
                  className="h-8 px-2.5 rounded-lg bg-[var(--surface-card)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1"
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  <span>mcp.json</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await bridge.reloadMcpFile();
                    onMcpChanged(res.servers, res.statuses);
                    onShowToast(`已热重载 ${res.servers.length} 个 MCP 连接器配置`);
                  }}
                  title="从磁盘 mcp.json 热重载"
                  className="w-8 h-8 rounded-lg bg-[var(--surface-card)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setMcpJsonModalOpen(true)}
                  className="h-8 px-3 rounded-lg bg-[var(--surface-card)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-primary)] flex items-center gap-1.5 active:scale-[0.97]"
                >
                  <Code2 className="w-3.5 h-3.5 text-[var(--accent-mint)]" />
                  <span>粘贴 JSON 导入</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetMcpForm();
                    setMcpFormOpen(true);
                  }}
                  className="h-8 px-3.5 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12px] font-semibold flex items-center gap-1.5 active:scale-[0.97]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>自定义连接器</span>
                </button>
              </div>
            </div>

            {/* Visual Add / Edit MCP Form */}
            {mcpFormOpen && (
              <div className="p-4 rounded-xl bg-[var(--surface-card)] border border-[var(--border-subtle)] space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                    {editingMcpId ? '编辑 MCP 连接器' : '添加自定义 MCP 连接器'}
                  </span>
                  <button
                    type="button"
                    onClick={resetMcpForm}
                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                  <input
                    value={mcpName}
                    onChange={(e) => setMcpName(e.target.value)}
                    placeholder="标识名，如 memory / github"
                    className="h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] font-mono text-[var(--text-primary)]"
                  />
                  <input
                    value={mcpDesc}
                    onChange={(e) => setMcpDesc(e.target.value)}
                    placeholder="显示说明（选填）"
                    className="h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)]"
                  />
                  <DarkSelect
                    size="sm"
                    value={mcpTransport}
                    onChange={(v) => setMcpTransport(v as 'stdio' | 'sse' | 'streamableHttp')}
                    buttonClassName="!h-9"
                    options={[
                      { value: 'stdio', label: 'STDIO 本地进程' },
                      { value: 'sse', label: 'SSE 远程事件流' },
                      { value: 'streamableHttp', label: 'Streamable HTTP' },
                    ]}
                  />
                  <DarkSelect
                    size="sm"
                    value={mcpScope}
                    onChange={(v) => setMcpScope(v as McpScope)}
                    buttonClassName="!h-9"
                    options={[
                      { value: 'user', label: '全局 (mcp.json)' },
                      {
                        value: 'project',
                        label: workspaceDir ? '当前项目 (.workbuddy)' : '项目级 (需先选项目)',
                      },
                    ]}
                  />
                </div>

                {mcpTransport === 'stdio' ? (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        value={mcpCommand}
                        onChange={(e) => setMcpCommand(e.target.value)}
                        placeholder="命令，如 npx / node / uvx / python"
                        className="h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] font-mono text-[var(--text-primary)]"
                      />
                      <input
                        value={mcpArgsText}
                        onChange={(e) => setMcpArgsText(e.target.value)}
                        placeholder="启动参数，如 -y @modelcontextprotocol/server-memory"
                        className="sm:col-span-2 h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] font-mono text-[var(--text-primary)]"
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={mcpEnvText}
                      onChange={(e) => setMcpEnvText(e.target.value)}
                      placeholder="环境变量（每行一个 KEY=VALUE，例如 GITHUB_PERSONAL_ACCESS_TOKEN=ghp_xxx，选填）"
                      className="w-full p-2.5 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12px] font-mono text-[var(--text-primary)] resize-none"
                    />
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <input
                      value={mcpUrl}
                      onChange={(e) => setMcpUrl(e.target.value)}
                      placeholder={
                        mcpTransport === 'sse'
                          ? '远程 SSE 地址，如 https://your-mcp.example.com/sse'
                          : 'Streamable HTTP 端点，如 https://your-mcp.example.com/mcp'
                      }
                      className="w-full h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] font-mono text-[var(--text-primary)]"
                    />
                    <textarea
                      rows={2}
                      value={mcpHeadersText}
                      onChange={(e) => setMcpHeadersText(e.target.value)}
                      placeholder="自定义鉴权请求头（每行一个 Header=Value，例如 Authorization=Bearer xxx，选填）"
                      className="w-full p-2.5 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12px] font-mono text-[var(--text-primary)] resize-none"
                    />
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={resetMcpForm}
                    className="h-8 px-3 rounded-lg text-[12px] text-[var(--text-secondary)] hover:bg-white/[0.06]"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveMcp}
                    className="h-8 px-4 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12px] font-semibold active:scale-[0.97]"
                  >
                    保存连接器
                  </button>
                </div>
              </div>
            )}

            {/* Upper Section: Configured MCP Servers */}
            <section className="space-y-2.5">
              <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                已配置连接器 ({mcpServers.length})
              </h2>

              <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)]">
                {mcpServers.length === 0 ? (
                  <div className="py-10 px-4 text-center">
                    <Plug className="w-5 h-5 mx-auto mb-2 text-[var(--text-muted)] opacity-70" />
                    <div className="text-[13px] text-[var(--text-secondary)]">
                      暂未配置外部 MCP 连接器
                    </div>
                    <div className="text-[12px] text-[var(--text-muted)] mt-1">
                      可从下方「精选连接器目录」一键接入，或点击右上角「粘贴 JSON 导入」直接复用现成的 mcpServers 配置。
                    </div>
                  </div>
                ) : (
                  mcpServers.map((srv) => {
                    const st = mcpStatuses.find((s) => s.id === srv.id);
                    const isConnecting = connectingMcpId === srv.id;
                    const toolsExpanded = expandedToolsServerId === srv.id;
                    const statusColor = !srv.enabled
                      ? 'bg-[#52525b]'
                      : st?.connected
                      ? 'bg-[#10b981]'
                      : st?.lastError
                      ? 'bg-[#ef4444]'
                      : 'bg-[#a1a1aa]';

                    return (
                      <div key={srv.id} className="p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`w-2 h-2 rounded-full shrink-0 ${statusColor}`} />
                              <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                                {srv.name}
                              </span>
                              <span className="px-1.5 py-[1px] rounded bg-white/[0.06] text-[10px] font-mono text-[var(--text-secondary)]">
                                {formatTransportBadge(srv.transport)}
                              </span>
                              <span
                                className={`px-1.5 py-[1px] rounded text-[10px] ${
                                  srv.scope === 'project'
                                    ? 'bg-[var(--accent-mint-soft)] text-[var(--accent-mint)]'
                                    : 'bg-white/[0.04] text-[var(--text-muted)]'
                                }`}
                              >
                                {srv.scope === 'project' ? '项目级' : '全局'}
                              </span>

                              {st?.connected ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedToolsServerId(toolsExpanded ? null : srv.id)
                                  }
                                  className="inline-flex items-center gap-1 text-[11.5px] text-[var(--accent-mint)] hover:underline"
                                >
                                  <span>已连接 · {st.toolCount} 个工具</span>
                                  {toolsExpanded ? (
                                    <ChevronDown className="w-3 h-3" />
                                  ) : (
                                    <ChevronRight className="w-3 h-3" />
                                  )}
                                </button>
                              ) : st?.lastError ? (
                                <span
                                  title={st.lastError}
                                  className="text-[11.5px] text-[var(--accent-danger)] truncate max-w-[260px]"
                                >
                                  连接异常：{st.lastError}
                                </span>
                              ) : (
                                <span className="text-[11.5px] text-[var(--text-muted)]">
                                  {srv.enabled ? '待连接（对话时自动握手，也可点右侧测试连接）' : '已停用'}
                                </span>
                              )}
                            </div>

                            {srv.description && (
                              <div className="text-[12px] text-[var(--text-secondary)] mt-1">
                                {srv.description}
                              </div>
                            )}

                            <div className="text-[11.5px] font-mono text-[var(--text-muted)] mt-1 truncate">
                              {srv.transport === 'stdio'
                                ? `${srv.command || ''} ${(srv.args || []).join(' ')}`
                                : srv.url}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={isConnecting || !srv.enabled}
                              onClick={() => handleConnectMcp(srv.id, srv.name)}
                              className="h-7 px-2.5 rounded-lg bg-[var(--surface-input)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[11.5px] text-[var(--text-primary)] flex items-center gap-1 disabled:opacity-45 transition-colors"
                            >
                              {isConnecting ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Play className="w-3 h-3" />
                              )}
                              <span>{st?.connected ? '重连' : '连接'}</span>
                            </button>

                            <button
                              type="button"
                              title="编辑配置"
                              onClick={() => {
                                setEditingMcpId(srv.id);
                                setMcpName(srv.name);
                                setMcpDesc(srv.description || '');
                                setMcpTransport(
                                  srv.transport === 'sse'
                                    ? 'sse'
                                    : srv.transport === 'streamableHttp' || srv.transport === 'http'
                                    ? 'streamableHttp'
                                    : 'stdio'
                                );
                                setMcpScope(srv.scope === 'project' ? 'project' : 'user');
                                setMcpCommand(srv.command || 'npx');
                                setMcpArgsText((srv.args || []).join(' '));
                                setMcpEnvText(formatKvLines(srv.env));
                                setMcpUrl(srv.url || '');
                                setMcpHeadersText(formatKvLines(srv.headers));
                                setMcpFormOpen(true);
                              }}
                              className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.06]"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              role="switch"
                              aria-checked={srv.enabled}
                              onClick={async () => {
                                const res = await bridge.saveMcpServer({
                                  ...srv,
                                  enabled: !srv.enabled,
                                  workspaceDir,
                                });
                                onMcpChanged(res.servers, res.statuses);
                              }}
                              className={`relative w-9 h-[20px] rounded-full transition-colors cursor-pointer ${
                                srv.enabled ? 'bg-[var(--accent-mint)]' : 'bg-[#3a3a3f]'
                              }`}
                            >
                              <span
                                className={`block w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${
                                  srv.enabled ? 'translate-x-[18px]' : 'translate-x-[2px]'
                                }`}
                              />
                            </button>

                            <button
                              type="button"
                              title="移除连接器"
                              onClick={async () => {
                                const res = await bridge.deleteMcpServer(srv.id, workspaceDir);
                                onMcpChanged(res.servers, res.statuses);
                                onShowToast(`已移除 MCP 连接器「${srv.name}」`);
                              }}
                              className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--accent-danger)] hover:bg-red-500/10"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Discovered Tools + Interactive Tool Runner */}
                        {st?.connected && st.tools.length > 0 && toolsExpanded && (
                          <div className="mt-2 pt-2.5 border-t border-[var(--border-hairline)] space-y-2">
                            <div className="text-[11.5px] text-[var(--text-muted)]">
                              已暴露给 Agent 的工具清单（点击任一工具可在线实测调用）：
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {st.tools.map((tool) => {
                                const tKey = `${srv.id}::${tool.name}`;
                                const isTestingThis = testingToolKey === tKey;
                                return (
                                  <div
                                    key={tool.name}
                                    className="p-2.5 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-hairline)] space-y-1.5"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-mono text-[12px] font-medium text-[var(--text-primary)] truncate">
                                        {tool.name}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (isTestingThis) {
                                            setTestingToolKey(null);
                                            setTestResult(null);
                                          } else {
                                            setTestingToolKey(tKey);
                                            setTestArgsJson('{}');
                                            setTestResult(null);
                                          }
                                        }}
                                        className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.11] text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
                                      >
                                        {isTestingThis ? '收起' : '调试'}
                                      </button>
                                    </div>
                                    {tool.description && (
                                      <p className="text-[11px] text-[var(--text-muted)] line-clamp-2 leading-snug">
                                        {tool.description}
                                      </p>
                                    )}

                                    {isTestingThis && (
                                      <div className="pt-1.5 space-y-1.5">
                                        <div className="flex items-center gap-1.5">
                                          <input
                                            value={testArgsJson}
                                            onChange={(e) => setTestArgsJson(e.target.value)}
                                            placeholder='JSON 参数，如 {"query": "hello"}'
                                            className="flex-1 h-7 px-2 rounded bg-[var(--surface-card)] border border-[var(--border-subtle)] text-[11.5px] font-mono text-[var(--text-primary)]"
                                          />
                                          <button
                                            type="button"
                                            disabled={testRunning}
                                            onClick={() => handleRunToolTest(srv.id, tool.name)}
                                            className="h-7 px-2.5 rounded bg-[#f4f4f5] hover:bg-white text-[#141416] text-[11px] font-semibold shrink-0"
                                          >
                                            {testRunning ? '调用中...' : '执行'}
                                          </button>
                                        </div>
                                        {testResult && (
                                          <pre
                                            className={`p-2 rounded text-[11px] font-mono whitespace-pre-wrap max-h-32 overflow-y-auto ${
                                              testResult.ok
                                                ? 'bg-[#10b981]/10 text-[var(--text-primary)] border border-[#10b981]/25'
                                                : 'bg-red-500/10 text-red-300 border border-red-500/25'
                                            }`}
                                          >
                                            {`[${testResult.ok ? '成功' : '错误'} · ${testResult.durationMs}ms]\n${testResult.output}`}
                                          </pre>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* Lower Section: Popular MCP Connectors Quick Directory */}
            <section className="space-y-3 pt-1">
              <div>
                <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                  精选 MCP 连接器快速接入
                </h2>
                <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                  遵循开放 MCP 标准生态的常用服务模板，点击即可一键添加或预填接入参数。
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {POPULAR_MCP_CONNECTORS.map((preset) => {
                  const alreadyAdded = mcpServers.some(
                    (s) => s.name.toLowerCase() === preset.name.toLowerCase()
                  );
                  return (
                    <div
                      key={preset.id}
                      className="rounded-xl bg-[var(--surface-card)]/75 border border-[var(--border-hairline)] hover:border-[var(--border-subtle)] p-4 flex flex-col justify-between gap-3 transition-colors"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                                {preset.title}
                              </span>
                              <span className="px-1.5 py-[1px] rounded bg-white/[0.05] text-[10px] text-[var(--text-muted)]">
                                {preset.category}
                              </span>
                            </div>
                            <div className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5">
                              {preset.transport === 'stdio'
                                ? `${preset.command} ${(preset.args || []).join(' ')}`
                                : `${formatTransportBadge(preset.transport)} 远程服务`}
                            </div>
                          </div>

                          {alreadyAdded ? (
                            <span className="h-7 px-2.5 rounded-lg bg-white/[0.04] text-[11.5px] text-[var(--text-muted)] inline-flex items-center gap-1 shrink-0">
                              <Check className="w-3 h-3 text-[var(--accent-mint)]" />
                              已配置
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleQuickAddPreset(preset)}
                              className="h-7 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-[11.5px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1 shrink-0 transition-colors active:scale-[0.96]"
                            >
                              <Plus className="w-3 h-3" />
                              <span>
                                {preset.needsInput === 'folder'
                                  ? '选目录接入'
                                  : preset.needsInput === 'form'
                                  ? '填写密钥接入'
                                  : '一键接入'}
                              </span>
                            </button>
                          )}
                        </div>

                        <p className="text-[12px] text-[var(--text-secondary)] mt-2 leading-relaxed">
                          {preset.desc}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </div>

      {/* ========================== MODAL 1: SKILL.md EDITOR / IMPORTER ========================== */}
      {skillEditorOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setSkillEditorOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-popover-in w-full max-w-[620px] rounded-2xl bg-[var(--surface-popover)] border border-[var(--border-subtle)] overflow-hidden flex flex-col max-h-[86vh]"
            style={{ boxShadow: 'var(--shadow-popover)' }}
          >
            <div className="px-5 py-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
              <div>
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  {editingOriginalSlug ? `编辑技能包 (${editingOriginalSlug}/SKILL.md)` : '新建 / 导入 SKILL.md 技能包'}
                </h3>
                <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                  标准目录结构落盘，支持可视化表单与原生 YAML + Markdown 源码双模式编辑。
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="flex p-0.5 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-hairline)] text-[11.5px]">
                  <button
                    type="button"
                    onClick={() => setEditorMode('form')}
                    className={`px-2.5 py-1 rounded-md ${
                      editorMode === 'form'
                        ? 'bg-[var(--surface-selected)] text-[var(--text-primary)] font-medium'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    可视化
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!skRawMd.trim()) {
                        setSkRawMd(
                          `---\nname: ${skName || 'custom-skill'}\ndisplay_name: "${skDisplayName}"\ndescription: "${skDesc}"\ncategory: "${skCategory}"\ntriggers: [${skTriggersText
                            .split(/[,，]/)
                            .map((s) => s.trim())
                            .filter(Boolean)
                            .map((s) => `"${s}"`)
                            .join(', ')}]\n---\n\n${skBody}\n`
                        );
                      }
                      setEditorMode('raw');
                    }}
                    className={`px-2.5 py-1 rounded-md ${
                      editorMode === 'raw'
                        ? 'bg-[var(--surface-selected)] text-[var(--text-primary)] font-medium'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    SKILL.md 源码
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setSkillEditorOpen(false)}
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 space-y-3.5 overflow-y-auto flex-1">
              {pendingHighRiskWarning && (
                <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2">
                  <div className="flex items-center gap-2 text-[12.5px] font-semibold text-amber-300">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>技能安全检测发现高风险指令，请确认来源可信：</span>
                  </div>
                  <ul className="list-disc pl-5 text-[12px] text-amber-200/90 space-y-0.5">
                    {pendingHighRiskWarning.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => handleSaveSkillPackage(true)}
                      className="h-7 px-3 rounded-lg bg-amber-500/25 hover:bg-amber-500/35 text-amber-200 text-[12px] font-medium"
                    >
                      确认来源可信，继续安装
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11.5px] text-[var(--text-secondary)] mb-1">
                    安装作用域
                  </label>
                  <DarkSelect
                    size="sm"
                    value={skScope}
                    onChange={(v) => setSkScope(v as 'global' | 'workspace')}
                    buttonClassName="!h-9"
                    options={[
                      { value: 'global', label: '全局生效 (~/.workbuddy-studio/skills)' },
                      {
                        value: 'workspace',
                        label: workspaceDir
                          ? '仅当前项目 (.workbuddy/skills)'
                          : '仅当前项目（需先绑定项目目录）',
                      },
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-[11.5px] text-[var(--text-secondary)] mb-1">
                    技能目录标识 (英文 slug)
                  </label>
                  <input
                    value={skName}
                    onChange={(e) => setSkName(e.target.value)}
                    placeholder="如 contract-review（留空自动生成）"
                    className="w-full h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] font-mono text-[var(--text-primary)]"
                  />
                </div>
              </div>

              {editorMode === 'form' ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11.5px] text-[var(--text-secondary)] mb-1">
                        显示名称 (display_name)
                      </label>
                      <input
                        value={skDisplayName}
                        onChange={(e) => setSkDisplayName(e.target.value)}
                        placeholder="如：采购合同风险初审助手"
                        className="w-full h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11.5px] text-[var(--text-secondary)] mb-1">
                        分类
                      </label>
                      <input
                        value={skCategory}
                        onChange={(e) => setSkCategory(e.target.value)}
                        placeholder="职场办公 / 研发工程"
                        className="w-full h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11.5px] text-[var(--text-secondary)] mb-1">
                      能力描述与自动触发条件 (description · 决定 Agent 何时自动加载该技能)
                    </label>
                    <input
                      value={skDesc}
                      onChange={(e) => setSkDesc(e.target.value)}
                      placeholder='例如：按法务清单审查合同付款、违约与知识产权条款。当用户提到"审合同"、"法务初审"时触发。'
                      className="w-full h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11.5px] text-[var(--text-secondary)] mb-1">
                      意图触发词 (逗号分隔，选填)
                    </label>
                    <input
                      value={skTriggersText}
                      onChange={(e) => setSkTriggersText(e.target.value)}
                      placeholder="例如：审合同, 合同风险, 条款核对"
                      className="w-full h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11.5px] text-[var(--text-secondary)] mb-1">
                      标准作业流程正文 (SOP Markdown · 命中意图时按需加载)
                    </label>
                    <textarea
                      rows={8}
                      value={skBody}
                      onChange={(e) => setSkBody(e.target.value)}
                      className="w-full p-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] font-mono text-[var(--text-primary)] leading-relaxed resize-none"
                    />
                  </div>
                </>
              ) : (
                <div>
                  <label className="block text-[11.5px] text-[var(--text-secondary)] mb-1">
                    完整 SKILL.md 源码（含 YAML Frontmatter）
                  </label>
                  <textarea
                    rows={15}
                    value={skRawMd}
                    onChange={(e) => setSkRawMd(e.target.value)}
                    placeholder={`---\nname: my-skill\ndisplay_name: "我的技能"\ndescription: "能力说明与触发条件"\n---\n\n## 标准作业流程\n...`}
                    className="w-full p-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12px] font-mono text-[var(--text-primary)] leading-relaxed resize-none"
                  />
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-[var(--border-hairline)] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSkillEditorOpen(false)}
                className="h-8 px-3.5 rounded-lg text-[12.5px] text-[var(--text-secondary)] hover:bg-white/[0.06]"
              >
                取消
              </button>
              <button
                type="button"
                disabled={savingSkill}
                onClick={() => handleSaveSkillPackage(false)}
                className="h-8 px-4 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12.5px] font-semibold active:scale-[0.97] disabled:opacity-50"
              >
                {savingSkill ? '落盘保存中...' : '保存并启用技能包'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================== MODAL 2: AI SKILL GENERATOR ========================== */}
      {aiModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => !aiGenerating && setAiModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-popover-in w-full max-w-[480px] rounded-2xl bg-[var(--surface-popover)] border border-[var(--border-subtle)] p-5 space-y-4"
            style={{ boxShadow: 'var(--shadow-popover)' }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--accent-mint)]" />
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  AI 自然语言创建技能
                </h3>
              </div>
              <button
                type="button"
                disabled={aiGenerating}
                onClick={() => setAiModalOpen(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-[12px] text-[var(--text-muted)] leading-relaxed">
              用大白话描述你的高频工作场景或评审标准，AI 将自动生成包含标准 YAML 触发器与分步 SOP 的{' '}
              <code className="font-mono">SKILL.md</code> 草案供你确认。
            </p>

            <textarea
              autoFocus
              rows={4}
              value={aiRequirement}
              onChange={(e) => setAiRequirement(e.target.value)}
              placeholder="例如：帮我做一个小红书与公众号双平台种草文案排版技能，要求先提炼3个吸睛标题，正文分段控制在3行以内，结尾附带合规话题标签..."
              className="w-full p-3 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)] placeholder-[var(--text-muted)] leading-relaxed resize-none focus:outline-none focus:border-[var(--border-strong)]"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={aiGenerating}
                onClick={() => setAiModalOpen(false)}
                className="h-8 px-3.5 rounded-lg text-[12.5px] text-[var(--text-secondary)] hover:bg-white/[0.06]"
              >
                取消
              </button>
              <button
                type="button"
                disabled={aiGenerating || !aiRequirement.trim()}
                onClick={handleAiGenerateSkill}
                className="h-8 px-4 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12.5px] font-semibold flex items-center gap-1.5 active:scale-[0.97] disabled:opacity-50"
              >
                {aiGenerating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>正在生成 SKILL.md...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>生成技能草案</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================== MODAL 3: MARKETPLACE SOP PREVIEW ========================== */}
      {previewMarketSkill && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setPreviewMarketSkill(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-popover-in w-full max-w-[540px] rounded-2xl bg-[var(--surface-popover)] border border-[var(--border-subtle)] overflow-hidden"
            style={{ boxShadow: 'var(--shadow-popover)' }}
          >
            <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between">
              <div>
                <div className="text-[15px] font-semibold text-[var(--text-primary)]">
                  {previewMarketSkill.displayName}
                </div>
                <div className="text-[11.5px] font-mono text-[var(--text-muted)] mt-0.5">
                  {previewMarketSkill.slug}/SKILL.md · {previewMarketSkill.category}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewMarketSkill(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 max-h-[65vh] overflow-y-auto">
              <div className="text-[12.5px] text-[var(--text-secondary)] leading-relaxed">
                {previewMarketSkill.description}
              </div>
              <pre className="p-3.5 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] text-[12px] font-mono text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                {previewMarketSkill.body}
              </pre>
            </div>
            <div className="px-5 py-3.5 border-t border-[var(--border-hairline)] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPreviewMarketSkill(null)}
                className="h-8 px-3.5 rounded-lg text-[12.5px] text-[var(--text-secondary)] hover:bg-white/[0.06]"
              >
                关闭
              </button>
              {!previewMarketSkill.installed && (
                <button
                  type="button"
                  onClick={() => {
                    const item = previewMarketSkill;
                    setPreviewMarketSkill(null);
                    handleInstallFromMarketplace(item);
                  }}
                  className="h-8 px-4 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12.5px] font-semibold"
                >
                  立即安装
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================== MODAL 4: PASTE STANDARD mcpServers JSON ========================== */}
      {mcpJsonModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setMcpJsonModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-popover-in w-full max-w-[540px] rounded-2xl bg-[var(--surface-popover)] border border-[var(--border-subtle)] p-5 space-y-3.5"
            style={{ boxShadow: 'var(--shadow-popover)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                粘贴标准 mcp.json 一键导入
              </h3>
              <button
                type="button"
                onClick={() => setMcpJsonModalOpen(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-[12px] text-[var(--text-muted)] leading-relaxed">
              兼容 WorkBuddy、Claude Desktop、Cursor 标准格式（支持{' '}
              <code className="font-mono">command/args/env</code>、<code className="font-mono">type: "sse" | "streamableHttp"</code> 与{' '}
              <code className="font-mono">disabled</code> 字段，自动合并绝不覆盖已有服务）。
            </p>

            <DarkSelect
              size="sm"
              value={mcpJsonScope}
              onChange={(v) => setMcpJsonScope(v as McpScope)}
              buttonClassName="!h-9"
              options={[
                { value: 'user', label: '导入到全局配置 (~/.workbuddy-studio/mcp.json)' },
                {
                  value: 'project',
                  label: workspaceDir
                    ? '导入到当前项目 (.workbuddy/mcp.json)'
                    : '导入到当前项目（需先在左下角选择项目目录）',
                },
              ]}
            />

            <textarea
              autoFocus
              rows={10}
              value={mcpJsonDraft}
              onChange={(e) => setMcpJsonDraft(e.target.value)}
              placeholder={`{\n  "mcpServers": {\n    "memory": {\n      "command": "npx",\n      "args": ["-y", "@modelcontextprotocol/server-memory"]\n    },\n    "remote-sse": {\n      "type": "sse",\n      "url": "https://example.com/sse"\n    }\n  }\n}`}
              className="w-full p-3 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12px] font-mono text-[var(--text-primary)] leading-relaxed resize-none focus:outline-none focus:border-[var(--border-strong)]"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMcpJsonModalOpen(false)}
                className="h-8 px-3.5 rounded-lg text-[12.5px] text-[var(--text-secondary)] hover:bg-white/[0.06]"
              >
                取消
              </button>
              <button
                type="button"
                disabled={importingMcpJson || !mcpJsonDraft.trim()}
                onClick={handleImportMcpJson}
                className="h-8 px-4 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12.5px] font-semibold active:scale-[0.97] disabled:opacity-50"
              >
                {importingMcpJson ? '导入中...' : '解析并合并导入'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
