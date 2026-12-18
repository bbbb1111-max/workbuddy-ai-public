import React, { useEffect, useState } from 'react';
import {
  Bot,
  Clock,
  BookOpen,
  ArrowUpRight,
  FolderOpen,
  FileCode2,
  Terminal,
  Globe,
  Play,
  Plus,
  Trash2,
  FileText,
  Search,
  RefreshCw,
  Plug,
  Hammer,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Pencil,
  Database,
  FilePlus2,
  FolderSync,
  ExternalLink,
  ShieldCheck,
  ShieldAlert,
} from 'lucide-react';
import type {
  AssistantPersona,
  ContextFile,
  CustomModelEntry,
  KnowledgeDocument,
  KnowledgeSearchHit,
  McpServerConfig,
  McpServerRuntimeStatus,
  NavTab,
  ScheduledJob,
  SkillDefinition,
} from '../types';
import { bridge } from '../services/bridge';
import { SKILL_CONNECTORS } from '../data/defaults';
import { DarkSelect } from './DarkSelect';

interface SecondaryViewsProps {
  tab: Exclude<NavTab, 'chat'>;
  activeConnectors: string[];
  models: CustomModelEntry[];
  assistants: AssistantPersona[];
  skills: SkillDefinition[];
  mcpServers: McpServerConfig[];
  mcpStatuses: McpServerRuntimeStatus[];
  knowledgeDocs: KnowledgeDocument[];
  scheduledJobs: ScheduledJob[];
  workspaceDir: string;
  onToggleConnector: (id: string) => void;
  onStartPrompt: (
    title: string,
    prompt: string,
    systemPrompt?: string,
    files?: ContextFile[],
    skillCmd?: string
  ) => void;
  onStartAssistantChat: (assistant: AssistantPersona) => void;
  onAddAssistant: (persona: Omit<AssistantPersona, 'id'>) => void;
  onUpdateAssistant: (
    id: string,
    patch: { name: string; tagline: string; systemPrompt: string }
  ) => void;
  onDeleteAssistant: (id: string) => void;
  onSkillsChanged: (skills: SkillDefinition[]) => void;
  onMcpChanged: (servers: McpServerConfig[], statuses: McpServerRuntimeStatus[]) => void;
  onKnowledgeDocsChanged: (docs: KnowledgeDocument[]) => void;
  onToggleJob: (id: string) => void;
  onAddJob: (job: {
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
  }) => void;
  onDeleteJob: (id: string) => void;
  onRunJobNow: (job: ScheduledJob) => void;
  onOpenTaskById: (taskId: string) => void;
  onChangeWorkspaceDir: (dir: string) => void;
  onOpenModelSettings: () => void;
  onShowToast: (msg: string) => void;
}

const CONNECTOR_ICONS: Record<string, React.ReactNode> = {
  filesystem: <FolderOpen className="w-4 h-4 text-[var(--text-secondary)]" />,
  terminal: <Terminal className="w-4 h-4 text-[var(--text-secondary)]" />,
  web: <Globe className="w-4 h-4 text-[var(--text-secondary)]" />,
  knowledge: <Database className="w-4 h-4 text-[var(--text-secondary)]" />,
  'artifact-preview': <FileCode2 className="w-4 h-4 text-[var(--text-secondary)]" />,
};

const DISCOVER_TEMPLATES = [
  {
    title: '初始化项目记忆 (WORKBUDDY.md)',
    tag: '项目记忆',
    skillCmd: '/init',
    prompt:
      '请扫描当前工作区目录结构、依赖配置和核心代码模块，整理生成一份清晰实用的项目记忆文件 WORKBUDDY.md。',
  },
  {
    title: '制作鹈鹕骑自行车动画网页',
    tag: '交互产物',
    skillCmd: '/html',
    prompt:
      '请帮我制作一个鹈鹕骑自行车的动画网页，提供暂停/开始按钮，以及可调节动画速度的滑块。使用原生 HTML、CSS 和 SVG 实现，提供完整闭合可离线运行的源码。',
  },
  {
    title: '深度排查当前工作区代码隐患',
    tag: '本地 Agent',
    skillCmd: '/review',
    prompt:
      '请先制定排查计划，再使用工作区目录扫描、全文检索与读文件工具检查当前项目的核心源码，按严重程度给出确凿问题与修复建议。',
  },
  {
    title: '联网调研行业最新方案对比',
    tag: '联网调研',
    skillCmd: '/research',
    prompt:
      '请使用联网搜索与网页抓取工具，调研 2026 年主流开源桌面 AI Agent 框架的核心特性、协议生态（MCP/Skills）与架构优劣，输出带参考链接的结构化对比报告。',
  },
  {
    title: '设计深色实时运营数据大屏',
    tag: '数据可视化',
    skillCmd: '/html',
    prompt:
      '帮我设计一个深色科技风的实时业务监控数据大屏 HTML 页面，包含核心 KPI 卡片、动态趋势折线图与异常告警列表，支持点击刷新采样数据。',
  },
  {
    title: '基于本地知识库整理专题简报',
    tag: '知识库 RAG',
    skillCmd: '/kb',
    prompt:
      '请先检索我本地知识库中已索引的文档，归纳其中的核心结论与关键约定，整理成一份可直接分享的中文专题简报。',
  },
];

const WEEKDAY_OPTIONS = [
  { value: '1', label: '每周一' },
  { value: '2', label: '每周二' },
  { value: '3', label: '每周三' },
  { value: '4', label: '每周四' },
  { value: '5', label: '每周五' },
  { value: '6', label: '每周六' },
  { value: '0', label: '每周日' },
];

export const SecondaryViews: React.FC<SecondaryViewsProps> = ({
  tab,
  activeConnectors,
  models,
  assistants,
  skills,
  mcpServers,
  mcpStatuses,
  knowledgeDocs,
  scheduledJobs,
  workspaceDir,
  onToggleConnector,
  onStartPrompt,
  onStartAssistantChat,
  onAddAssistant,
  onUpdateAssistant,
  onDeleteAssistant,
  onSkillsChanged,
  onMcpChanged,
  onKnowledgeDocsChanged,
  onToggleJob,
  onAddJob,
  onDeleteJob,
  onRunJobNow,
  onOpenTaskById,
  onChangeWorkspaceDir,
  onOpenModelSettings,
  onShowToast,
}) => {
  // ---- Skills & MCP tab states ----
  const [skillsSubTab, setSkillsSubTab] = useState<'connectors' | 'skills'>('connectors');

  // MCP add/edit form
  const [creatingMcp, setCreatingMcp] = useState(false);
  const [editingMcpId, setEditingMcpId] = useState<string | null>(null);
  const [mcpName, setMcpName] = useState('');
  const [mcpDesc, setMcpDesc] = useState('');
  const [mcpTransport, setMcpTransport] = useState<'stdio' | 'http'>('stdio');
  const [mcpCommand, setMcpCommand] = useState('npx');
  const [mcpArgsText, setMcpArgsText] = useState('');
  const [mcpEnvText, setMcpEnvText] = useState('');
  const [mcpUrl, setMcpUrl] = useState('');
  const [connectingMcpId, setConnectingMcpId] = useState<string | null>(null);

  // Skill add/edit form
  const [creatingSkill, setCreatingSkill] = useState(false);
  const [editingSkillId, setEditingSkillId] = useState<string | null>(null);
  const [skillCmd, setSkillCmd] = useState('');
  const [skillLabel, setSkillLabel] = useState('');
  const [skillDesc, setSkillDesc] = useState('');
  const [skillCat, setSkillCat] = useState('自定义');
  const [skillPrompt, setSkillPrompt] = useState('');

  // ---- Assistant form ----
  const [creatingAst, setCreatingAst] = useState(false);
  const [editingAstId, setEditingAstId] = useState<string | null>(null);
  const [astName, setAstName] = useState('');
  const [astTagline, setAstTagline] = useState('');
  const [astPrompt, setAstPrompt] = useState('');

  // ---- Scheduled Job form ----
  const [creatingJob, setCreatingJob] = useState(false);
  const [jobName, setJobName] = useState('');
  const [jobPrompt, setJobPrompt] = useState('');
  const [jobScheduleType, setJobScheduleType] = useState<'interval' | 'daily' | 'weekly'>('daily');
  const [jobInterval, setJobInterval] = useState(60);
  const [jobCronTime, setJobCronTime] = useState('09:00');
  const [jobWeekday, setJobWeekday] = useState(1);
  const [jobPermission, setJobPermission] = useState<'readonly' | 'full'>('readonly');
  const [jobWorkspace, setJobWorkspace] = useState(workspaceDir || '');
  const [jobModelRef, setJobModelRef] = useState('');

  // ---- Knowledge Base (RAG) states ----
  const [kbQuery, setKbQuery] = useState('');
  const [kbHits, setKbHits] = useState<KnowledgeSearchHit[] | null>(null);
  const [kbSearching, setKbSearching] = useState(false);
  const [kbIndexing, setKbIndexing] = useState(false);
  const [creatingNote, setCreatingNote] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');

  useEffect(() => {
    setJobWorkspace(workspaceDir || '');
  }, [workspaceDir]);

  // Debounced real BM25 knowledge search
  useEffect(() => {
    if (tab !== 'knowledge') return;
    const q = kbQuery.trim();
    if (!q) {
      setKbHits(null);
      setKbSearching(false);
      return;
    }
    let cancelled = false;
    setKbSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await bridge.searchKnowledge(q, 8);
        if (!cancelled) setKbHits(res.hits || []);
      } catch {
        if (!cancelled) setKbHits([]);
      } finally {
        if (!cancelled) setKbSearching(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [kbQuery, tab]);

  // ========================== TAB 1: SKILLS & MCP PLUGINS ==========================
  if (tab === 'skills') {
    const resetMcpForm = () => {
      setCreatingMcp(false);
      setEditingMcpId(null);
      setMcpName('');
      setMcpDesc('');
      setMcpTransport('stdio');
      setMcpCommand('npx');
      setMcpArgsText('');
      setMcpEnvText('');
      setMcpUrl('');
    };

    const handleSaveMcp = async () => {
      if (!mcpName.trim()) {
        onShowToast('请填写 MCP 服务名称');
        return;
      }
      if (mcpTransport === 'stdio' && !mcpCommand.trim()) {
        onShowToast('Stdio 模式请填写启动命令，例如 npx 或 node');
        return;
      }
      if (mcpTransport === 'http' && !mcpUrl.trim()) {
        onShowToast('HTTP 模式请填写 MCP Server URL');
        return;
      }
      const env: Record<string, string> = {};
      for (const line of mcpEnvText.split(/\r?\n/)) {
        const idx = line.indexOf('=');
        if (idx > 0) {
          const k = line.slice(0, idx).trim();
          const v = line.slice(idx + 1).trim();
          if (k) env[k] = v;
        }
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
          command: mcpTransport === 'stdio' ? mcpCommand.trim() : undefined,
          args: mcpTransport === 'stdio' ? args : [],
          env: mcpTransport === 'stdio' ? env : {},
          url: mcpTransport === 'http' ? mcpUrl.trim() : undefined,
          enabled: true,
        });
        onMcpChanged(res.servers, res.statuses);
        onShowToast(`已保存 MCP 服务「${res.server.name}」并同步至 mcp.json`);
        resetMcpForm();
      } catch (err: unknown) {
        onShowToast(err instanceof Error ? err.message : '保存 MCP 失败');
      }
    };

    const handleConnectMcp = async (id: string, name: string) => {
      setConnectingMcpId(id);
      try {
        const res = await bridge.connectMcpServer(id);
        onMcpChanged(mcpServers, res.statuses);
        if (res.ok) {
          onShowToast(`MCP「${name}」连接成功，发现 ${res.status.toolCount} 个可用工具`);
        } else {
          onShowToast(`MCP「${name}」连接失败：${res.status.lastError || '未知错误'}`);
        }
      } catch (err: unknown) {
        onShowToast(err instanceof Error ? err.message : '连接 MCP 失败');
      } finally {
        setConnectingMcpId(null);
      }
    };

    const handleToggleMcpEnabled = async (srv: McpServerConfig) => {
      try {
        const res = await bridge.saveMcpServer({ ...srv, enabled: !srv.enabled });
        onMcpChanged(res.servers, res.statuses);
        onShowToast(srv.enabled ? `已停用 MCP「${srv.name}」` : `已启用 MCP「${srv.name}」`);
      } catch (err: unknown) {
        onShowToast(err instanceof Error ? err.message : '更新 MCP 状态失败');
      }
    };

    const handleDeleteMcp = async (srv: McpServerConfig) => {
      try {
        const res = await bridge.deleteMcpServer(srv.id);
        onMcpChanged(res.servers, res.statuses);
        onShowToast(`已移除 MCP「${srv.name}」`);
      } catch (err: unknown) {
        onShowToast(err instanceof Error ? err.message : '删除 MCP 失败');
      }
    };

    const resetSkillForm = () => {
      setCreatingSkill(false);
      setEditingSkillId(null);
      setSkillCmd('');
      setSkillLabel('');
      setSkillDesc('');
      setSkillCat('自定义');
      setSkillPrompt('');
    };

    const handleSaveSkill = async () => {
      if (!skillCmd.trim() || !skillLabel.trim() || !skillPrompt.trim()) {
        onShowToast('请填写技能命令（如 /sql）、名称与指令正文');
        return;
      }
      try {
        const res = await bridge.saveSkill({
          id: editingSkillId || undefined,
          command: skillCmd.trim(),
          label: skillLabel.trim(),
          description: skillDesc.trim() || skillLabel.trim(),
          category: skillCat.trim() || '自定义',
          systemPrompt: skillPrompt.trim(),
          enabled: true,
        });
        onSkillsChanged(res.skills);
        onShowToast(`已保存技能 ${res.skill.command}`);
        resetSkillForm();
      } catch (err: unknown) {
        onShowToast(err instanceof Error ? err.message : '保存技能失败');
      }
    };

    return (
      <div className="flex-1 h-full overflow-y-auto bg-[var(--surface-canvas)] px-8 py-8">
        <div className="max-w-3xl mx-auto space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-[18px] font-semibold text-[var(--text-primary)]">
                插件、MCP 与 Skills 技能中心
              </h1>
              <p className="text-[13px] text-[var(--text-muted)] mt-1">
                精确管控 Agent 内置能力、外部 MCP Server 协议工具，以及三层可复用 Skills 技能包。
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] shrink-0">
              <button
                type="button"
                onClick={() => setSkillsSubTab('connectors')}
                className={`h-7 px-3 rounded-lg text-[12px] flex items-center gap-1.5 transition-colors ${
                  skillsSubTab === 'connectors'
                    ? 'bg-[var(--surface-selected)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Plug className="w-3.5 h-3.5" />
                <span>能力与 MCP ({mcpServers.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setSkillsSubTab('skills')}
                className={`h-7 px-3 rounded-lg text-[12px] flex items-center gap-1.5 transition-colors ${
                  skillsSubTab === 'skills'
                    ? 'bg-[var(--surface-selected)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Hammer className="w-3.5 h-3.5" />
                <span>Skills 技能包 ({skills.length})</span>
              </button>
            </div>
          </div>

          {skillsSubTab === 'connectors' ? (
            <>
              {/* Built-in exact capability switches */}
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    内置 Agent 能力开关（后端逐项精确隔离）
                  </span>
                  <button
                    type="button"
                    onClick={onOpenModelSettings}
                    className="text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                  >
                    模型网关设置 →
                  </button>
                </div>
                <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)]">
                  {SKILL_CONNECTORS.map((item) => {
                    const enabled = activeConnectors.includes(item.id);
                    return (
                      <div key={item.id} className="px-4 py-3.5 flex items-center justify-between gap-4">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-[var(--surface-input)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0 mt-0.5">
                            {CONNECTOR_ICONS[item.id]}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[13.5px] font-medium text-[var(--text-primary)]">
                                {item.name}
                              </span>
                              {item.tools.length > 0 && (
                                <span className="px-1.5 py-[1px] rounded bg-white/[0.05] text-[10.5px] font-mono text-[var(--text-muted)]">
                                  {item.tools.length} 个工具
                                </span>
                              )}
                            </div>
                            <p className="text-[12px] text-[var(--text-muted)] mt-1 leading-relaxed">
                              {item.desc}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={enabled}
                          onClick={() => onToggleConnector(item.id)}
                          className={`relative w-10 h-[22px] rounded-full transition-colors duration-200 shrink-0 cursor-pointer active:scale-[0.96] ${
                            enabled ? 'bg-[var(--accent-mint)]' : 'bg-[#3a3a3f]'
                          }`}
                        >
                          <span
                            className={`block w-[18px] h-[18px] rounded-full bg-white shadow-sm transition-transform duration-200 ${
                              enabled ? 'translate-x-[20px]' : 'translate-x-[2px]'
                            }`}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Real MCP Servers */}
              <div>
                <div className="flex items-center justify-between mb-2.5 gap-3">
                  <div>
                    <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                      MCP (Model Context Protocol) 外部服务器
                    </div>
                    <div className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                      支持 Stdio 本地进程与 HTTP MCP Server，同步写入 mcp.json，启用后工具实时注入大模型。
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        const p = await bridge.revealMcpFile();
                        if (p) onShowToast(`已定位：${p}`);
                      }}
                      className="h-8 px-2.5 rounded-lg bg-[var(--surface-card)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      mcp.json
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await bridge.reloadMcpFile();
                        onMcpChanged(res.servers, res.statuses);
                        onShowToast(`已从 mcp.json 热重载 ${res.servers.length} 个 MCP 配置`);
                      }}
                      title="从 mcp.json 热重载"
                      className="w-8 h-8 rounded-lg bg-[var(--surface-card)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        resetMcpForm();
                        setCreatingMcp(true);
                      }}
                      className="h-8 px-3 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12px] font-semibold flex items-center gap-1 active:scale-[0.96]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>添加 MCP</span>
                    </button>
                  </div>
                </div>

                {creatingMcp && (
                  <div className="mb-4 p-4 rounded-xl bg-[var(--surface-card)] border border-[var(--border-subtle)] space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        value={mcpName}
                        onChange={(e) => setMcpName(e.target.value)}
                        placeholder="服务名称，如 sqlite / github"
                        className="h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)]"
                      />
                      <input
                        value={mcpDesc}
                        onChange={(e) => setMcpDesc(e.target.value)}
                        placeholder="用途简介（选填）"
                        className="h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)]"
                      />
                      <DarkSelect
                        size="sm"
                        value={mcpTransport}
                        onChange={(v) => setMcpTransport(v as 'stdio' | 'http')}
                        buttonClassName="!h-9"
                        options={[
                          { value: 'stdio', label: 'Stdio 本地命令行' },
                          { value: 'http', label: 'HTTP / SSE 远端' },
                        ]}
                      />
                    </div>

                    {mcpTransport === 'stdio' ? (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <input
                            value={mcpCommand}
                            onChange={(e) => setMcpCommand(e.target.value)}
                            placeholder="启动命令，如 npx / node / uvx"
                            className="h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] font-mono text-[var(--text-primary)]"
                          />
                          <input
                            value={mcpArgsText}
                            onChange={(e) => setMcpArgsText(e.target.value)}
                            placeholder="空格分隔参数，如 -y @modelcontextprotocol/server-memory"
                            className="sm:col-span-2 h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] font-mono text-[var(--text-primary)]"
                          />
                        </div>
                        <textarea
                          rows={2}
                          value={mcpEnvText}
                          onChange={(e) => setMcpEnvText(e.target.value)}
                          placeholder="环境变量（每行一个 KEY=VALUE，选填）"
                          className="w-full p-2.5 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12px] font-mono text-[var(--text-primary)] resize-none"
                        />
                      </div>
                    ) : (
                      <input
                        value={mcpUrl}
                        onChange={(e) => setMcpUrl(e.target.value)}
                        placeholder="MCP HTTP 端点 URL，如 http://127.0.0.1:3000/mcp"
                        className="w-full h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] font-mono text-[var(--text-primary)]"
                      />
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
                        className="h-8 px-4 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12px] font-semibold active:scale-[0.96]"
                      >
                        保存 MCP
                      </button>
                    </div>
                  </div>
                )}

                <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)]">
                  {mcpServers.length === 0 ? (
                    <div className="py-10 text-center text-[12.5px] text-[var(--text-muted)] space-y-1">
                      <Plug className="w-5 h-5 mx-auto mb-1.5 opacity-60" />
                      <div>尚未接入外部 MCP 服务器</div>
                      <div className="text-[11.5px] opacity-80">
                        点击右上角「添加 MCP」或编辑 mcp.json，即可扩展数据库、GitHub、Notion 等标准 MCP 工具。
                      </div>
                    </div>
                  ) : (
                    mcpServers.map((srv) => {
                      const st = mcpStatuses.find((s) => s.id === srv.id);
                      const isConnecting = connectingMcpId === srv.id;
                      return (
                        <div key={srv.id} className="px-4 py-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[13.5px] font-medium text-[var(--text-primary)]">
                                  {srv.name}
                                </span>
                                <span className="px-1.5 py-[1px] rounded bg-white/[0.06] text-[10.5px] font-mono text-[var(--text-secondary)] uppercase">
                                  {srv.transport}
                                </span>
                                {st?.connected ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-mint)]">
                                    <CheckCircle2 className="w-3 h-3" />
                                    已连接 · {st.toolCount} 个工具
                                  </span>
                                ) : st?.lastError ? (
                                  <span
                                    title={st.lastError}
                                    className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-danger)] truncate max-w-[240px]"
                                  >
                                    <AlertCircle className="w-3 h-3 shrink-0" />
                                    {st.lastError}
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-[var(--text-muted)]">
                                    未连接（对话时自动按需握手或手动测试）
                                  </span>
                                )}
                              </div>
                              <div className="text-[11.5px] font-mono text-[var(--text-muted)] mt-1 truncate">
                                {srv.transport === 'http'
                                  ? srv.url
                                  : `${srv.command || ''} ${(srv.args || []).join(' ')}`}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleConnectMcp(srv.id, srv.name)}
                                disabled={isConnecting}
                                className="h-7 px-2.5 rounded-lg bg-[var(--surface-input)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[11.5px] text-[var(--text-primary)] flex items-center gap-1"
                              >
                                {isConnecting && <Loader2 className="w-3 h-3 animate-spin" />}
                                <span>测试/拉取工具</span>
                              </button>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={srv.enabled}
                                onClick={() => handleToggleMcpEnabled(srv)}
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
                                onClick={() => handleDeleteMcp(srv)}
                                title="删除 MCP"
                                className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--accent-danger)]"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {st?.connected && st.tools.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {st.tools.map((t) => (
                                <span
                                  key={t.name}
                                  title={t.description}
                                  className="px-2 py-0.5 rounded-md bg-[var(--surface-canvas)] border border-[var(--border-hairline)] text-[11px] font-mono text-[var(--text-secondary)]"
                                >
                                  {t.name}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </>
          ) : (
            /* Skills Package Manager */
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-[12px] text-[var(--text-muted)]">
                  自动加载内置技能、自定义技能，以及工作区 <code className="font-mono">.workbuddy/skills/*.md</code> 与全局目录技能文件；在输入框键入 <code className="font-mono">/</code> 随时调用。
                </p>
                <button
                  type="button"
                  onClick={() => {
                    resetSkillForm();
                    setCreatingSkill(true);
                  }}
                  className="h-8 px-3.5 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12px] font-semibold flex items-center gap-1 shrink-0 active:scale-[0.96]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>创建技能</span>
                </button>
              </div>

              {creatingSkill && (
                <div className="p-4 rounded-xl bg-[var(--surface-card)] border border-[var(--border-subtle)] space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      value={skillCmd}
                      onChange={(e) => setSkillCmd(e.target.value)}
                      placeholder="斜杠命令，如 /sql"
                      className="h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] font-mono text-[var(--text-primary)]"
                    />
                    <input
                      value={skillLabel}
                      onChange={(e) => setSkillLabel(e.target.value)}
                      placeholder="技能名称，如 SQL 对账优化"
                      className="h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)]"
                    />
                    <input
                      value={skillCat}
                      onChange={(e) => setSkillCat(e.target.value)}
                      placeholder="分类，如 工程 / 办公"
                      className="h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)]"
                    />
                  </div>
                  <input
                    value={skillDesc}
                    onChange={(e) => setSkillDesc(e.target.value)}
                    placeholder="一句话描述该技能的适用场景"
                    className="w-full h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)]"
                  />
                  <textarea
                    rows={4}
                    value={skillPrompt}
                    onChange={(e) => setSkillPrompt(e.target.value)}
                    placeholder="填写该技能的详细工作流指令（System Instructions）..."
                    className="w-full p-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)] resize-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={resetSkillForm}
                      className="h-8 px-3 rounded-lg text-[12px] text-[var(--text-secondary)] hover:bg-white/[0.06]"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveSkill}
                      className="h-8 px-4 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12px] font-semibold"
                    >
                      {editingSkillId ? '更新技能' : '保存技能'}
                    </button>
                  </div>
                </div>
              )}

              <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)]">
                {skills.map((sk) => {
                  const isFsSkill = sk.source === 'workspace' || sk.source === 'global';
                  return (
                    <div
                      key={sk.id}
                      className="group px-4 py-3.5 flex items-start justify-between gap-4"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded bg-[var(--surface-input)] font-mono text-[12px] text-[var(--text-primary)]">
                            {sk.command}
                          </span>
                          <span className="text-[13.5px] font-medium text-[var(--text-primary)]">
                            {sk.label}
                          </span>
                          <span className="px-1.5 py-[1px] rounded bg-white/[0.05] text-[10.5px] text-[var(--text-muted)]">
                            {sk.source === 'workspace'
                              ? '工作区文件'
                              : sk.source === 'global'
                              ? '全局目录'
                              : sk.builtIn
                              ? '内置'
                              : '自定义'}
                          </span>
                        </div>
                        <p className="text-[12px] text-[var(--text-muted)] mt-1 leading-relaxed">
                          {sk.description}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            onStartPrompt(
                              `${sk.command} · ${sk.label}`,
                              `请使用 ${sk.command}（${sk.label}）帮我处理当前工作区任务。`,
                              sk.systemPrompt,
                              [],
                              sk.command
                            )
                          }
                          className="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] text-[11.5px] text-[var(--text-primary)] flex items-center gap-1"
                        >
                          <span>调用</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                        {!isFsSkill && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingSkillId(sk.id);
                                setSkillCmd(sk.command);
                                setSkillLabel(sk.label);
                                setSkillDesc(sk.description);
                                setSkillCat(sk.category || '自定义');
                                setSkillPrompt(sk.systemPrompt);
                                setCreatingSkill(true);
                              }}
                              title="编辑技能"
                              className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={sk.enabled}
                              onClick={async () => {
                                const res = await bridge.toggleSkill(sk.id, !sk.enabled);
                                onSkillsChanged(res.skills);
                              }}
                              className={`relative w-9 h-[20px] rounded-full transition-colors cursor-pointer ${
                                sk.enabled ? 'bg-[var(--accent-mint)]' : 'bg-[#3a3a3f]'
                              }`}
                            >
                              <span
                                className={`block w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${
                                  sk.enabled ? 'translate-x-[18px]' : 'translate-x-[2px]'
                                }`}
                              />
                            </button>
                            {!sk.builtIn && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await bridge.deleteSkill(sk.id);
                                  onSkillsChanged(res.skills);
                                  onShowToast(`已删除技能 ${sk.command}`);
                                }}
                                title="删除自定义技能"
                                className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--accent-danger)]"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ========================== TAB 2: ASSISTANTS ==========================
  if (tab === 'assistant') {
    const resetAstForm = () => {
      setCreatingAst(false);
      setEditingAstId(null);
      setAstName('');
      setAstTagline('');
      setAstPrompt('');
    };

    const handleSubmitAst = () => {
      if (!astName.trim() || !astPrompt.trim()) {
        onShowToast('请填写助理名称与专属系统提示词');
        return;
      }
      if (editingAstId) {
        onUpdateAssistant(editingAstId, {
          name: astName.trim(),
          tagline: astTagline.trim() || '专属领域助理',
          systemPrompt: astPrompt.trim(),
        });
      } else {
        onAddAssistant({
          name: astName.trim(),
          tagline: astTagline.trim() || '自定义专属领域助理',
          systemPrompt: astPrompt.trim(),
        });
      }
      resetAstForm();
    };

    return (
      <div className="flex-1 h-full overflow-y-auto bg-[var(--surface-canvas)] px-8 py-8">
        <div className="max-w-3xl mx-auto">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h1 className="text-[18px] font-semibold text-[var(--text-primary)]">专属助理</h1>
              <p className="text-[13px] text-[var(--text-muted)] mt-1">
                开启对话后，助理的系统提示词会持久化绑定到整个任务会话，多轮连续对话始终生效。
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                resetAstForm();
                setCreatingAst(true);
              }}
              className="h-8 px-3.5 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12.5px] font-semibold flex items-center gap-1.5 transition-colors active:scale-[0.96]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>创建助理</span>
            </button>
          </div>

          {creatingAst && (
            <div className="mb-5 p-4 rounded-xl bg-[var(--surface-card)] border border-[var(--border-subtle)] space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  value={astName}
                  onChange={(e) => setAstName(e.target.value)}
                  placeholder="助理名称，如 SQL 性能调优专家"
                  className="h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)] placeholder-[var(--text-muted)]"
                />
                <input
                  value={astTagline}
                  onChange={(e) => setAstTagline(e.target.value)}
                  placeholder="一句话擅长方向"
                  className="h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)] placeholder-[var(--text-muted)]"
                />
              </div>
              <textarea
                rows={4}
                value={astPrompt}
                onChange={(e) => setAstPrompt(e.target.value)}
                placeholder="输入该助理的专属系统提示词（System Prompt）..."
                className="w-full p-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)] placeholder-[var(--text-muted)] resize-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={resetAstForm}
                  className="h-8 px-3 rounded-lg text-[12.5px] text-[var(--text-secondary)] hover:bg-white/[0.06]"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleSubmitAst}
                  className="h-8 px-4 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12.5px] font-semibold active:scale-[0.96]"
                >
                  {editingAstId ? '更新助理' : '保存助理'}
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {assistants.map((ast) => (
              <div
                key={ast.id}
                className="group p-4 rounded-xl bg-[var(--surface-card)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-hairline)] flex flex-col justify-between gap-4 transition-colors"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-[var(--surface-input)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0">
                        <Bot className="w-4 h-4 text-[var(--accent-mint)]" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                          {ast.name}
                        </div>
                        <div className="text-[11.5px] text-[var(--text-muted)] mt-0.5 truncate">
                          {ast.tagline}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingAstId(ast.id);
                          setAstName(ast.name);
                          setAstTagline(ast.tagline);
                          setAstPrompt(ast.systemPrompt);
                          setCreatingAst(true);
                        }}
                        title="编辑助理"
                        className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {!ast.builtIn && (
                        <button
                          type="button"
                          onClick={() => onDeleteAssistant(ast.id)}
                          title="删除助理"
                          className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--accent-danger)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-[12px] text-[var(--text-secondary)] mt-3 line-clamp-2 leading-relaxed">
                    {ast.systemPrompt}
                  </p>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => onStartAssistantChat(ast)}
                    className="h-7 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-[12px] text-[var(--text-primary)] flex items-center gap-1 transition-colors active:scale-[0.96]"
                  >
                    <span>使用此助理新建会话</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ========================== TAB 3: SCHEDULED JOBS ==========================
  if (tab === 'schedule') {
    const intervalLabels: Record<number, string> = {
      15: '每 15 分钟',
      60: '每 60 分钟',
      360: '每 6 小时',
      1440: '每 24 小时',
    };

    const handleCreateJob = () => {
      if (!jobName.trim() || !jobPrompt.trim()) {
        onShowToast('请填写任务名称与执行指令');
        return;
      }
      const weekdayName =
        WEEKDAY_OPTIONS.find((w) => Number(w.value) === jobWeekday)?.label || '每周一';
      const scheduleLabel =
        jobScheduleType === 'daily'
          ? `每天 ${jobCronTime}`
          : jobScheduleType === 'weekly'
          ? `${weekdayName} ${jobCronTime}`
          : intervalLabels[jobInterval] || `每 ${jobInterval} 分钟`;

      onAddJob({
        name: jobName.trim(),
        prompt: jobPrompt.trim(),
        scheduleType: jobScheduleType,
        intervalMinutes: jobInterval,
        cronTime: jobScheduleType === 'interval' ? undefined : jobCronTime,
        weekday: jobScheduleType === 'weekly' ? jobWeekday : undefined,
        scheduleLabel,
        workspaceDir: jobWorkspace.trim() || undefined,
        permissionMode: jobPermission,
        modelRefId: jobModelRef || undefined,
      });
      setJobName('');
      setJobPrompt('');
      setCreatingJob(false);
    };

    return (
      <div className="flex-1 h-full overflow-y-auto bg-[var(--surface-canvas)] px-8 py-8">
        <div className="max-w-3xl mx-auto">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h1 className="text-[18px] font-semibold text-[var(--text-primary)]">定时任务自动化</h1>
              <p className="text-[13px] text-[var(--text-muted)] mt-1">
                由本地后端守护线程按周期或定点触发，支持独立工作区与后台权限策略（绝不阻塞挂起）。
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreatingJob((v) => !v)}
              className="h-8 px-3.5 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12.5px] font-semibold flex items-center gap-1.5 transition-colors active:scale-[0.96]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>新建定时任务</span>
            </button>
          </div>

          {creatingJob && (
            <div className="mb-5 p-4 rounded-xl bg-[var(--surface-card)] border border-[var(--border-subtle)] space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  value={jobName}
                  onChange={(e) => setJobName(e.target.value)}
                  placeholder="任务名称，如 每日行业简报"
                  className="sm:col-span-2 h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)] placeholder-[var(--text-muted)]"
                />
                <DarkSelect
                  size="sm"
                  value={jobScheduleType}
                  onChange={(v) => setJobScheduleType(v as 'interval' | 'daily' | 'weekly')}
                  buttonClassName="!h-9"
                  options={[
                    { value: 'daily', label: '每天定点' },
                    { value: 'weekly', label: '每周定点' },
                    { value: 'interval', label: '固定间隔' },
                  ]}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {jobScheduleType === 'interval' ? (
                  <DarkSelect
                    size="sm"
                    value={String(jobInterval)}
                    onChange={(v) => setJobInterval(Number(v))}
                    buttonClassName="!h-9"
                    options={[
                      { value: '15', label: '每 15 分钟' },
                      { value: '60', label: '每 60 分钟' },
                      { value: '360', label: '每 6 小时' },
                      { value: '1440', label: '每 24 小时' },
                    ]}
                  />
                ) : (
                  <div className="flex gap-2">
                    {jobScheduleType === 'weekly' && (
                      <DarkSelect
                        size="sm"
                        value={String(jobWeekday)}
                        onChange={(v) => setJobWeekday(Number(v))}
                        className="w-[100px] shrink-0"
                        buttonClassName="!h-9"
                        options={WEEKDAY_OPTIONS}
                      />
                    )}
                    <input
                      type="time"
                      value={jobCronTime}
                      onChange={(e) => setJobCronTime(e.target.value)}
                      className="flex-1 h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] font-mono text-[var(--text-primary)]"
                    />
                  </div>
                )}

                <DarkSelect
                  size="sm"
                  value={jobPermission}
                  onChange={(v) => setJobPermission(v as 'readonly' | 'full')}
                  buttonClassName="!h-9"
                  options={[
                    { value: 'readonly', label: '后台只读调研（推荐）' },
                    { value: 'full', label: '允许后台自动写盘/命令' },
                  ]}
                />

                <DarkSelect
                  size="sm"
                  value={jobModelRef}
                  onChange={setJobModelRef}
                  buttonClassName="!h-9"
                  options={[
                    { value: '', label: '跟随当前主模型' },
                    ...models.map((m) => ({
                      value: `custom:${m.id}`,
                      label: `${m.displayName} · ${m.vendorName}`,
                    })),
                  ]}
                />
              </div>

              <div className="flex items-center gap-2">
                <input
                  value={jobWorkspace}
                  onChange={(e) => setJobWorkspace(e.target.value)}
                  placeholder="任务执行工作区目录（留空则使用全局工作区）"
                  className="flex-1 h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12px] font-mono text-[var(--text-primary)]"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const dir = await bridge.pickFolder();
                    if (dir) setJobWorkspace(dir);
                  }}
                  className="h-9 px-3 rounded-lg bg-[var(--surface-input)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-secondary)] shrink-0"
                >
                  选目录
                </button>
              </div>

              <textarea
                rows={3}
                value={jobPrompt}
                onChange={(e) => setJobPrompt(e.target.value)}
                placeholder="每次触发时自动发送给 Agent 的任务指令..."
                className="w-full p-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)] placeholder-[var(--text-muted)] resize-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreatingJob(false)}
                  className="h-8 px-3 rounded-lg text-[12.5px] text-[var(--text-secondary)] hover:bg-white/[0.06]"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleCreateJob}
                  className="h-8 px-4 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12.5px] font-semibold active:scale-[0.96]"
                >
                  创建任务
                </button>
              </div>
            </div>
          )}

          <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)]">
            {scheduledJobs.length === 0 ? (
              <div className="py-12 text-center text-[13px] text-[var(--text-muted)]">
                <Clock className="w-5 h-5 mx-auto mb-2 opacity-60" />
                <div>尚未创建定时任务</div>
                <div className="text-[12px] opacity-80 mt-1">
                  例如：每天 09:00 自动联网整理行业动态简报，或每周五巡检代码仓库状态。
                </div>
              </div>
            ) : (
              scheduledJobs.map((job) => (
                <div
                  key={job.id}
                  className="group px-4 py-4 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Clock className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                      <span className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
                        {job.name}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[var(--surface-input)] text-[11px] text-[var(--text-secondary)] shrink-0">
                        {job.scheduleLabel}
                      </span>
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/[0.04] text-[10.5px] text-[var(--text-muted)]">
                        {job.permissionMode === 'full' ? (
                          <>
                            <ShieldAlert className="w-3 h-3 text-amber-400" />
                            全权
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="w-3 h-3 text-[var(--accent-mint)]" />
                            只读
                          </>
                        )}
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--text-muted)] mt-1.5 line-clamp-1">
                      {job.prompt}
                    </p>
                    <div className="flex items-center gap-3 text-[11px] text-[var(--text-muted)] mt-1.5 tabular-nums flex-wrap">
                      {job.nextRunAt && job.enabled && (
                        <span>下次：{new Date(job.nextRunAt).toLocaleString('zh-CN')}</span>
                      )}
                      {job.lastRunAt && (
                        <span>上次：{new Date(job.lastRunAt).toLocaleString('zh-CN')}</span>
                      )}
                      {job.lastTaskId && (
                        <button
                          type="button"
                          onClick={() => onOpenTaskById(job.lastTaskId!)}
                          className="text-[var(--accent-mint)] hover:underline inline-flex items-center gap-0.5"
                        >
                          <span>查看上次结果</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onRunJobNow(job)}
                      title="立即运行一次"
                      className="h-7 px-2.5 rounded-lg bg-[var(--surface-input)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[11.5px] text-[var(--text-primary)] flex items-center gap-1 transition-colors active:scale-[0.96]"
                    >
                      <Play className="w-3 h-3" />
                      <span>立即运行</span>
                    </button>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={job.enabled}
                      onClick={() => onToggleJob(job.id)}
                      className={`relative w-10 h-[22px] rounded-full transition-colors duration-200 cursor-pointer active:scale-[0.96] ${
                        job.enabled ? 'bg-[var(--accent-mint)]' : 'bg-[#3a3a3f]'
                      }`}
                    >
                      <span
                        className={`block w-[18px] h-[18px] rounded-full bg-white shadow-sm transition-transform duration-200 ${
                          job.enabled ? 'translate-x-[20px]' : 'translate-x-[2px]'
                        }`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteJob(job.id)}
                      title="删除定时任务"
                      className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--text-muted)] opacity-0 group-hover:opacity-100 hover:text-[var(--accent-danger)] transition-opacity"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  // ========================== TAB 4: LOCAL KNOWLEDGE BASE (RAG) ==========================
  if (tab === 'knowledge') {
    const handleIndexWorkspace = async () => {
      let targetDir = workspaceDir;
      if (!targetDir) {
        const picked = await bridge.pickFolder();
        if (!picked) {
          onShowToast('当前为「无项目」模式，请先选择需要索引的本地项目目录');
          return;
        }
        onChangeWorkspaceDir(picked);
        targetDir = picked;
      }
      setKbIndexing(true);
      try {
        const res = await bridge.indexKnowledgeFolder(targetDir);
        onKnowledgeDocsChanged(res.docs);
        onShowToast(
          `工作区索引完成：新增/更新 ${res.indexed} 份，未变化跳过 ${res.skipped} 份（共 ${res.totalDocs} 份文档）`
        );
      } catch (err: unknown) {
        onShowToast(err instanceof Error ? err.message : '索引工作区失败');
      } finally {
        setKbIndexing(false);
      }
    };

    const handleImportFiles = async () => {
      const picked = await bridge.pickFiles();
      if (picked.length === 0) return;
      setKbIndexing(true);
      let okCount = 0;
      let latestDocs = knowledgeDocs;
      try {
        for (const f of picked) {
          const res = await bridge.indexKnowledgeFile({
            filePath: f.path,
            title: f.name,
            content: f.content,
          });
          if (res.ok) okCount++;
          if (res.docs) latestDocs = res.docs;
        }
        onKnowledgeDocsChanged(latestDocs);
        onShowToast(`已导入并分块索引 ${okCount} 份文档到知识库`);
      } catch (err: unknown) {
        onShowToast(err instanceof Error ? err.message : '导入文档失败');
      } finally {
        setKbIndexing(false);
      }
    };

    const handleSaveNote = async () => {
      if (!noteTitle.trim() || !noteContent.trim()) {
        onShowToast('请填写笔记标题和内容');
        return;
      }
      try {
        const res = await bridge.indexKnowledgeNote(noteTitle.trim(), noteContent.trim());
        onKnowledgeDocsChanged(res.docs);
        setNoteTitle('');
        setNoteContent('');
        setCreatingNote(false);
        onShowToast(`知识笔记「${res.doc.title}」已切分为 ${res.doc.chunkCount} 个检索块`);
      } catch (err: unknown) {
        onShowToast(err instanceof Error ? err.message : '保存知识笔记失败');
      }
    };

    const totalChunks = knowledgeDocs.reduce((s, d) => s + d.chunkCount, 0);

    return (
      <div className="flex-1 h-full overflow-y-auto bg-[var(--surface-canvas)] px-8 py-8">
        <div className="max-w-3xl mx-auto space-y-5">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="min-w-0">
              <h1 className="text-[18px] font-semibold text-[var(--text-primary)]">
                本地知识库 (RAG 分块索引)
              </h1>
              <p className="text-[12.5px] text-[var(--text-muted)] mt-1">
                已索引 <span className="text-[var(--text-primary)] font-mono">{knowledgeDocs.length}</span> 份文档 /{' '}
                <span className="text-[var(--text-primary)] font-mono">{totalChunks}</span> 个检索切片；Agent 对话时可通过{' '}
                <code className="font-mono">search_knowledge_base</code> 与 <code className="font-mono">/kb</code> 自动召回。
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={handleImportFiles}
                disabled={kbIndexing}
                className="h-8 px-3 rounded-lg bg-[var(--surface-card)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-primary)] flex items-center gap-1.5 active:scale-[0.96]"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>导入文件</span>
              </button>
              <button
                type="button"
                onClick={() => setCreatingNote((v) => !v)}
                className="h-8 px-3 rounded-lg bg-[var(--surface-card)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-primary)] flex items-center gap-1.5 active:scale-[0.96]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>新建笔记</span>
              </button>
              <button
                type="button"
                onClick={handleIndexWorkspace}
                disabled={kbIndexing}
                className="h-8 px-3.5 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12px] font-semibold flex items-center gap-1.5 active:scale-[0.96] disabled:opacity-50"
              >
                <FolderSync className={`w-3.5 h-3.5 ${kbIndexing ? 'animate-spin' : ''}`} />
                <span>{kbIndexing ? '索引中...' : '索引当前工作区'}</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[12px]">
            <span className="text-[var(--text-muted)] truncate font-mono">
              当前工作区：{workspaceDir || '无项目（未绑定本地目录）'}
            </span>
            <button
              type="button"
              onClick={async () => {
                const dir = await bridge.pickFolder();
                if (dir) {
                  onChangeWorkspaceDir(dir);
                  onShowToast('已切换工作区目录，可点击右上角「索引当前工作区」入库');
                }
              }}
              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0 ml-3"
            >
              切换目录
            </button>
          </div>

          {creatingNote && (
            <div className="p-4 rounded-xl bg-[var(--surface-card)] border border-[var(--border-subtle)] space-y-3">
              <input
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="知识文档标题，如《研发发布规范》"
                className="w-full h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)]"
              />
              <textarea
                rows={5}
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                placeholder="粘贴或输入 Markdown / 纯文本规范资料，保存后自动切片建立 BM25 索引..."
                className="w-full p-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)] resize-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreatingNote(false)}
                  className="h-8 px-3 rounded-lg text-[12px] text-[var(--text-secondary)] hover:bg-white/[0.06]"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleSaveNote}
                  className="h-8 px-4 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12px] font-semibold"
                >
                  保存并建立索引
                </button>
              </div>
            </div>
          )}

          {/* Real BM25 Semantic/Keyword Chunk Search */}
          <div className="relative">
            {kbSearching ? (
              <Loader2 className="w-3.5 h-3.5 text-[var(--accent-mint)] animate-spin absolute left-3.5 top-1/2 -translate-y-1/2" />
            ) : (
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            )}
            <input
              value={kbQuery}
              onChange={(e) => setKbQuery(e.target.value)}
              placeholder="输入问题或关键词，实时按 BM25 相关度检索知识库切片..."
              className="w-full h-10 pl-10 pr-28 rounded-xl bg-[var(--surface-card)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)] placeholder-[var(--text-muted)]"
            />
            {kbQuery.trim() && (
              <button
                type="button"
                onClick={() =>
                  onStartPrompt(
                    `知识库问答：${kbQuery.trim().slice(0, 14)}`,
                    kbQuery.trim(),
                    undefined,
                    [],
                    '/kb'
                  )
                }
                className="absolute right-1.5 top-1/2 -translate-y-1/2 h-7 px-2.5 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[11.5px] font-semibold"
              >
                用 /kb 提问 →
              </button>
            )}
          </div>

          {/* Search Hits Preview */}
          {kbHits !== null && (
            <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--accent-mint)]/30 overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] flex items-center justify-between text-[12px]">
                <span className="text-[var(--accent-mint)] font-medium">
                  检索命中 {kbHits.length} 个相关知识切片
                </span>
                <button
                  type="button"
                  onClick={() => setKbQuery('')}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  清除搜索
                </button>
              </div>
              {kbHits.length === 0 ? (
                <div className="py-8 text-center text-[12.5px] text-[var(--text-muted)]">
                  未在已索引文档中命中相关片段，请先导入文件或索引当前工作区。
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)]">
                  {kbHits.map((hit) => (
                    <div key={hit.chunkId} className="px-4 py-3 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[12px]">
                        <span className="font-medium text-[var(--text-primary)] truncate">
                          {hit.docTitle}
                          <span className="text-[var(--text-muted)] font-normal ml-1.5">
                            #片段 {hit.chunkIndex + 1}
                          </span>
                        </span>
                        <span className="px-1.5 py-[1px] rounded bg-[var(--accent-mint-soft)] text-[10.5px] font-mono text-[var(--accent-mint)] shrink-0 tabular-nums">
                          相关度 {hit.score.toFixed(2)}
                        </span>
                      </div>
                      <p className="text-[12px] text-[var(--text-secondary)] whitespace-pre-wrap line-clamp-4 leading-relaxed">
                        {hit.snippet}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Indexed Documents List */}
          <div>
            <div className="text-[12px] font-medium text-[var(--text-muted)] mb-2">
              已入库文档清单 ({knowledgeDocs.length})
            </div>
            <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)]">
              {knowledgeDocs.length === 0 ? (
                <div className="py-12 text-center text-[13px] text-[var(--text-muted)] space-y-1">
                  <BookOpen className="w-5 h-5 mx-auto mb-2 opacity-60" />
                  <div>知识库暂无索引文档</div>
                  <div className="text-[12px] opacity-80">
                    点击右上角「索引当前工作区」「导入文件」或「新建笔记」，即可建立本地离线可检索知识库。
                  </div>
                </div>
              ) : (
                knowledgeDocs.map((doc) => (
                  <div
                    key={doc.id}
                    className="group px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.025]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <FileText className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] text-[var(--text-primary)] truncate">
                          {doc.title}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] mt-0.5 flex items-center gap-2 tabular-nums">
                          <span>
                            {doc.sourceType === 'note'
                              ? '知识笔记'
                              : doc.sourceType === 'workspace'
                              ? '工作区索引'
                              : '导入文件'}
                          </span>
                          <span>·</span>
                          <span>{doc.chunkCount} 切片</span>
                          <span>·</span>
                          <span>{(doc.charCount / 1000).toFixed(1)}k 字</span>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await bridge.deleteKnowledgeDoc(doc.id);
                        onKnowledgeDocsChanged(res.docs);
                        onShowToast(`已从知识库移除「${doc.title}」`);
                      }}
                      title="移出知识库"
                      className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--text-muted)] opacity-0 group-hover:opacity-100 hover:text-[var(--accent-danger)] transition-opacity"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ========================== TAB 5: DISCOVER TEMPLATES ==========================
  return (
    <div className="flex-1 h-full overflow-y-auto bg-[var(--surface-canvas)] px-8 py-8">
      <div className="max-w-3xl mx-auto">
        <h1 className="text-[18px] font-semibold text-[var(--text-primary)]">发现 · 场景任务模板</h1>
        <p className="text-[13px] text-[var(--text-muted)] mt-1 mb-6">
          一键触发 WorkBuddy 核心能力：项目记忆初始化、本地工程审查、联网调研、知识库问答与单文件可视化交付。
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {DISCOVER_TEMPLATES.map((tpl) => (
            <button
              key={tpl.title}
              type="button"
              onClick={() => onStartPrompt(tpl.title, tpl.prompt, undefined, [], tpl.skillCmd)}
              className="group text-left p-4 rounded-xl bg-[var(--surface-card)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-hairline)] transition-colors active:scale-[0.985]"
            >
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded bg-[var(--surface-input)] text-[11px] text-[var(--text-secondary)]">
                    {tpl.tag}
                  </span>
                  {tpl.skillCmd && (
                    <span className="px-1.5 py-0.5 rounded bg-[var(--accent-mint-soft)] font-mono text-[10.5px] text-[var(--accent-mint)]">
                      {tpl.skillCmd}
                    </span>
                  )}
                </div>
                <ArrowUpRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--text-primary)] transition-colors" />
              </div>
              <div className="text-[14px] font-medium text-[var(--text-primary)]">{tpl.title}</div>
              <p className="text-[12px] text-[var(--text-muted)] mt-1.5 line-clamp-2 leading-relaxed">
                {tpl.prompt}
              </p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
