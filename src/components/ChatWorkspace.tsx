import React, { useEffect, useRef, useState } from 'react';
import {
  Search,
  Share2,
  PanelRight,
  Check,
  Sparkles,
  Code2,
  BarChart3,
  Globe,
  X,
  ArrowDown,
  Radar,
  Plus,
  KeyRound,
  Minimize2,
  ChevronDown,
  ChevronRight,
  RotateCcw,
  Bot,
  ListTodo,
  CheckCircle2,
  Circle,
  Loader2,
  XCircle,
  Play,
  Download,
  Folder,
} from 'lucide-react';
import type {
  AgentMode,
  ArtifactItem,
  ContextFile,
  CustomModelEntry,
  McpServerRuntimeStatus,
  MemoryItem,
  PermissionMode,
  SkillCommand,
  SkillDefinition,
  TaskGroup,
  TaskItem,
  ThinkingIntensity,
  UserPreferences,
} from '../types';
import { MessageItem } from './MessageItem';
import { Composer } from './Composer';
import { t } from '../utils/i18n';

interface ChatWorkspaceProps {
  task: TaskItem;
  activeGroup?: TaskGroup | null;
  groups?: TaskGroup[];
  onOpenEditGroup?: (group: TaskGroup) => void;
  memories: MemoryItem[];
  skills: SkillDefinition[];
  mcpStatuses: McpServerRuntimeStatus[];
  isStreaming: boolean;
  artifactOpen: boolean;
  onToggleArtifactPanel: () => void;
  models: CustomModelEntry[];
  selectedModel: string;
  onSelectModel: (modelId: string) => void;
  onDetectLocalModels: () => void;
  onCompactContext: () => Promise<void>;
  onClearContextSummary: () => Promise<void>;
  onApproveAndExecutePlan: () => void;
  onExportPlanMarkdown: () => void;
  onClearTaskAssistant: () => void;
  permissionMode: PermissionMode;
  onChangePermission: (mode: PermissionMode) => void;
  preferences: UserPreferences;
  onChangeThinkingIntensity: (val: ThinkingIntensity) => void;
  onUpdateModelContextWindow: (model: CustomModelEntry, contextWindow: number) => Promise<void>;
  activeConnectors: string[];
  workspaceDir: string;
  recentProjects: string[];
  onChangeWorkspaceDir: (dir: string) => void;
  onRemoveRecentProject: (dir: string) => void;
  agentMode: AgentMode;
  onChangeAgentMode: (mode: AgentMode) => void;
  onToggleConnector: (id: string) => void;
  onSend: (payload: {
    text: string;
    contextFiles: ContextFile[];
    skill?: SkillCommand;
  }) => void;
  onEnhancePrompt: (rawText: string) => Promise<string>;
  onStop: () => void;
  onToggleThinking: (messageId: string) => void;
  onPreviewCode: (code: string, language: 'html' | 'svg') => void;
  onOpenArtifact: (artifact: ArtifactItem) => void;
  onApproveTool: (callId: string, approved: boolean) => void;
  onSaveAsMemory: (messageText: string) => void;
  onEditUserMessage: (messageId: string, newText: string) => void;
  onDeleteMessage: (messageId: string) => void;
  onOpenLink: (url: string) => void;
  onFeedback: (messageId: string, value: 'up' | 'down') => void;
  onRegenerate: (messageId: string) => void;
  onContinue: () => void;
  onOpenModelSettings: () => void;
  onOpenSkills: () => void;
  onRenameTask: (newTitle: string) => void;
  onShowToast: (msg: string) => void;
  externalFileToAttach: ContextFile | null;
  onConsumeExternalFile: () => void;
}

const QUICK_STARTERS = [
  {
    icon: <Sparkles className="w-4 h-4 text-[var(--text-secondary)]" />,
    title: '制作鹈鹕骑自行车动画网页',
    prompt:
      '请帮我制作一个鹈鹕骑自行车的动画网页，提供暂停/开始按钮，以及可调节动画速度的滑块。使用原生 HTML、CSS 和 SVG 实现，不依赖外部库，提供完整闭合可离线运行的 HTML 源码。',
  },
  {
    icon: <Code2 className="w-4 h-4 text-[var(--text-secondary)]" />,
    title: '扫描工作区并生成项目记忆',
    prompt:
      '请扫描当前工作区目录结构与核心配置，帮我梳理架构并生成项目记忆文档 WORKBUDDY.md。',
  },
  {
    icon: <Globe className="w-4 h-4 text-[var(--text-secondary)]" />,
    title: '联网调研并输出结构化对比',
    prompt:
      '请使用联网搜索与网页抓取工具，调研最新 MCP 协议生态与主流客户端支持情况，输出带出处链接的对比报告。',
  },
  {
    icon: <BarChart3 className="w-4 h-4 text-[var(--text-secondary)]" />,
    title: '设计深色实时数据大屏',
    prompt: '请帮我设计一个深色科技风的实时运营数据大屏，支持刷新采样，用单文件 HTML 实现。',
  },
];

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  task,
  activeGroup = null,
  groups = [],
  onOpenEditGroup,
  memories,
  skills,
  mcpStatuses,
  isStreaming,
  artifactOpen,
  onToggleArtifactPanel,
  models,
  selectedModel,
  onSelectModel,
  onDetectLocalModels,
  onCompactContext,
  onClearContextSummary,
  onApproveAndExecutePlan,
  onExportPlanMarkdown,
  onClearTaskAssistant,
  permissionMode,
  onChangePermission,
  preferences,
  onChangeThinkingIntensity,
  onUpdateModelContextWindow,
  activeConnectors,
  workspaceDir,
  recentProjects,
  onChangeWorkspaceDir,
  onRemoveRecentProject,
  agentMode,
  onChangeAgentMode,
  onToggleConnector,
  onSend,
  onEnhancePrompt,
  onStop,
  onToggleThinking,
  onPreviewCode,
  onOpenArtifact,
  onApproveTool,
  onSaveAsMemory,
  onEditUserMessage,
  onDeleteMessage,
  onOpenLink,
  onFeedback,
  onRegenerate,
  onContinue,
  onOpenModelSettings,
  onOpenSkills,
  onRenameTask,
  onShowToast,
  externalFileToAttach,
  onConsumeExternalFile,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [inChatSearch, setInChatSearch] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [copiedShare, setCopiedShare] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(task.title);
  const [isNearBottom, setIsNearBottom] = useState(true);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [planExpanded, setPlanExpanded] = useState(true);

  useEffect(() => {
    setTitleDraft(task.title);
    setEditingTitle(false);
    setIsNearBottom(true);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [task.id, task.title]);

  useEffect(() => {
    if (!preferences.autoScrollOnStream || !isNearBottom) return;
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [
    task.messages.length,
    task.messages[task.messages.length - 1]?.content,
    task.messages[task.messages.length - 1]?.thinking,
    preferences.autoScrollOnStream,
    isNearBottom,
  ]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    setIsNearBottom(distance < 110);
  };

  const scrollToBottom = () => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: 'smooth',
    });
    setIsNearBottom(true);
  };

  const handleShareExport = () => {
    const md = task.messages
      .map((m) => `## ${m.role === 'user' ? '用户' : 'WorkBuddy'}\n\n${m.content}`)
      .join('\n\n---\n\n');
    navigator.clipboard.writeText(`# ${task.title}\n\n${md}`).catch(() => {});
    setCopiedShare(true);
    onShowToast('完整对话已复制为 Markdown');
    setTimeout(() => setCopiedShare(false), 1800);
  };

  const commitTitle = () => {
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== task.title) {
      onRenameTask(trimmed);
    } else {
      setTitleDraft(task.title);
    }
    setEditingTitle(false);
  };

  const visibleMessages = searchTerm.trim()
    ? task.messages.filter(
        (m) =>
          m.content.toLowerCase().includes(searchTerm.toLowerCase()) ||
          (m.thinking || '').toLowerCase().includes(searchTerm.toLowerCase())
      )
    : task.messages;

  const activePlan = task.plan && task.plan.steps.length > 0 ? task.plan : null;
  const planDoneCount = activePlan
    ? activePlan.steps.filter((s) => s.status === 'completed').length
    : 0;

  return (
    <main className="flex-1 min-w-0 h-full bg-[var(--surface-canvas)] flex flex-col relative">
      {/* Top Task Bar */}
      <div className="h-12 shrink-0 px-6 border-b border-[var(--border-hairline)] flex items-center justify-between gap-4">
        <div className="min-w-0 flex-1 flex items-center gap-2.5">
          {editingTitle ? (
            <input
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitTitle();
                if (e.key === 'Escape') {
                  setTitleDraft(task.title);
                  setEditingTitle(false);
                }
              }}
              className="bg-[var(--surface-input)] border border-[var(--border-strong)] rounded-lg px-2.5 py-1 text-[15px] font-semibold text-[var(--text-primary)] w-full max-w-md"
            />
          ) : (
            <h1
              onDoubleClick={() => setEditingTitle(true)}
              title="双击可重命名任务"
              className="text-[15.5px] font-semibold text-[var(--text-primary)] truncate cursor-text tracking-tight"
            >
              {task.title}
            </h1>
          )}

          {activeGroup && (
            <button
              type="button"
              onClick={() => onOpenEditGroup?.(activeGroup)}
              title={
                activeGroup.folders.length > 0
                  ? `所属分组：${activeGroup.name}（关联 ${activeGroup.folders.length} 个本地目录，点击管理）`
                  : `所属分组：${activeGroup.name}（点击编辑分组或关联本地目录）`
              }
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/[0.05] hover:bg-white/[0.09] border border-[var(--border-hairline)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0 transition-colors"
            >
              <Folder className="w-3 h-3 text-[var(--text-muted)]" />
              <span className="max-w-[110px] truncate">{activeGroup.name}</span>
              {activeGroup.folders.length > 1 && (
                <span className="text-[10px] font-mono text-[var(--text-muted)]">
                  {activeGroup.folders.length}目录
                </span>
              )}
            </button>
          )}

          {task.assistantName && (
            <span
              title={task.assistantSystemPrompt || '当前会话已持久绑定专属助理人设'}
              className="inline-flex items-center gap-1.5 pl-2 pr-1.5 py-0.5 rounded-full bg-[var(--accent-mint-soft)] border border-[var(--accent-mint)]/25 text-[11px] text-[var(--accent-mint)] shrink-0"
            >
              <Bot className="w-3 h-3" />
              <span className="max-w-[120px] truncate">{task.assistantName}</span>
              <button
                type="button"
                onClick={onClearTaskAssistant}
                title="解除此会话的专属助理绑定"
                className="p-0.5 rounded-full hover:bg-white/10"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 text-[var(--text-secondary)] shrink-0">
          {inChatSearch && (
            <div className="flex items-center gap-1.5 bg-[var(--surface-input)] border border-[var(--border-subtle)] rounded-lg px-2.5 py-1 mr-1">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <input
                autoFocus
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="筛选本对话内容..."
                className="bg-transparent text-[12px] text-[var(--text-primary)] placeholder-[var(--text-muted)] w-36 focus:outline-none"
              />
              {searchTerm.trim() && (
                <span className="text-[10.5px] font-mono text-[var(--text-muted)] tabular-nums">
                  {visibleMessages.length}/{task.messages.length}
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setInChatSearch(false);
                }}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setInChatSearch((v) => !v)}
            title="搜索当前对话"
            className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors active:scale-[0.95] ${
              inChatSearch
                ? 'bg-[var(--surface-selected)] text-[var(--text-primary)]'
                : 'hover:bg-white/[0.06] hover:text-[var(--text-primary)]'
            }`}
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleShareExport}
            title="复制对话为 Markdown"
            className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-white/[0.06] hover:text-[var(--text-primary)] transition-colors active:scale-[0.95]"
          >
            {copiedShare ? (
              <Check className="w-4 h-4 text-[var(--accent-mint)]" />
            ) : (
              <Share2 className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleArtifactPanel}
            title={artifactOpen ? '收起右侧产物预览' : '打开右侧产物预览'}
            className={`relative w-8 h-8 rounded-lg flex items-center justify-center transition-colors active:scale-[0.95] ${
              artifactOpen
                ? 'bg-[var(--surface-selected)] text-[var(--text-primary)]'
                : 'hover:bg-white/[0.06] hover:text-[var(--text-primary)]'
            }`}
          >
            <PanelRight className="w-4 h-4" />
            {task.artifacts.length > 0 && !artifactOpen && (
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[var(--accent-mint)]" />
            )}
          </button>
        </div>
      </div>

      {/* Persistent Task Plan / Todo Checklist Banner (Plan Mode approval + Goal Mode live progress) */}
      {activePlan && (
        <div className="shrink-0 px-6 pt-3 pb-1 bg-[var(--surface-canvas)]">
          <div className="max-w-[780px] mx-auto rounded-xl bg-[var(--surface-card)] border border-[var(--border-subtle)] overflow-hidden">
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setPlanExpanded((v) => !v)}
                className="flex items-center gap-2 min-w-0 flex-1 text-left"
              >
                {planExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--accent-mint)] shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[var(--accent-mint)] shrink-0" />
                )}
                <ListTodo className="w-3.5 h-3.5 text-[var(--accent-mint)] shrink-0" />
                <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                  {activePlan.goal}
                </span>
                <span className="px-1.5 py-[1px] rounded bg-white/[0.06] text-[10.5px] font-mono text-[var(--text-secondary)] shrink-0 tabular-nums">
                  {planDoneCount}/{activePlan.steps.length}
                </span>
                <span
                  className={`px-1.5 py-[1px] rounded text-[10.5px] shrink-0 ${
                    activePlan.status === 'draft'
                      ? 'bg-amber-500/15 text-amber-300'
                      : activePlan.status === 'completed'
                      ? 'bg-[var(--accent-mint-soft)] text-[var(--accent-mint)]'
                      : 'bg-white/[0.06] text-[var(--text-secondary)]'
                  }`}
                >
                  {activePlan.status === 'draft'
                    ? '待确认计划'
                    : activePlan.status === 'approved'
                    ? '已批准'
                    : activePlan.status === 'completed'
                    ? '已完成'
                    : '执行中'}
                </span>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onExportPlanMarkdown}
                  title="导出计划为 Markdown 文件"
                  className="h-7 px-2 rounded-lg text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06] flex items-center gap-1"
                >
                  <Download className="w-3 h-3" />
                  <span>导出</span>
                </button>
                {(activePlan.status === 'draft' || agentMode === 'plan') && !isStreaming && (
                  <button
                    type="button"
                    onClick={onApproveAndExecutePlan}
                    className="h-7 px-3 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[11.5px] font-semibold flex items-center gap-1 active:scale-[0.96]"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    <span>批准计划并执行</span>
                  </button>
                )}
              </div>
            </div>

            {planExpanded && (
              <div className="px-4 py-2.5 border-t border-[var(--border-hairline)] bg-[var(--surface-canvas)]/55 space-y-1.5 max-h-44 overflow-y-auto">
                {activePlan.steps.map((step, idx) => (
                  <div key={step.id || idx} className="flex items-start gap-2 text-[12px]">
                    <span className="mt-0.5 shrink-0">
                      {step.status === 'completed' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent-mint)]" />
                      ) : step.status === 'in_progress' ? (
                        <Loader2 className="w-3.5 h-3.5 text-[var(--accent-mint)] animate-spin" />
                      ) : step.status === 'failed' ? (
                        <XCircle className="w-3.5 h-3.5 text-[var(--accent-danger)]" />
                      ) : (
                        <Circle className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <span
                        className={
                          step.status === 'completed'
                            ? 'text-[var(--text-muted)] line-through'
                            : 'text-[var(--text-primary)]'
                        }
                      >
                        {idx + 1}. {step.title}
                      </span>
                      {step.note && (
                        <span className="ml-2 text-[11px] text-[var(--text-muted)]">
                          — {step.note}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Chat Message Stream */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-6 py-6"
      >
        {task.messages.length === 0 ? (
          <div className="h-full max-w-[740px] mx-auto flex flex-col items-center justify-center pb-12">
            {activeGroup && (
            <button
              type="button"
              onClick={() => onOpenEditGroup?.(activeGroup)}
              title={
                activeGroup.folders.length > 0
                  ? `所属分组：${activeGroup.name}（关联 ${activeGroup.folders.length} 个本地目录，点击管理）`
                  : `所属分组：${activeGroup.name}（点击编辑分组或关联本地目录）`
              }
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/[0.05] hover:bg-white/[0.09] border border-[var(--border-hairline)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0 transition-colors"
            >
              <Folder className="w-3 h-3 text-[var(--text-muted)]" />
              <span className="max-w-[110px] truncate">{activeGroup.name}</span>
              {activeGroup.folders.length > 1 && (
                <span className="text-[10px] font-mono text-[var(--text-muted)]">
                  {activeGroup.folders.length}目录
                </span>
              )}
            </button>
          )}

          {task.assistantName && (
              <div className="mb-3 px-3 py-1 rounded-full bg-[var(--accent-mint-soft)] border border-[var(--accent-mint)]/30 text-[12px] text-[var(--accent-mint)] flex items-center gap-1.5">
                <Bot className="w-3.5 h-3.5" />
                <span>当前由专属助理「{task.assistantName}」持续协作</span>
              </div>
            )}
            <h2 className="text-[22px] font-semibold text-[var(--text-primary)] tracking-tight">
              {t(preferences.language, 'welcomeTitle')}
            </h2>
            <p className="text-[13px] text-[var(--text-muted)] mt-2 text-center max-w-md">
              {t(preferences.language, 'welcomeSubtitle')}
            </p>

            {/* First-run Model Onboarding Card */}
            {models.length === 0 && (
              <div className="w-full mt-6 p-4 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-subtle)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[var(--surface-input)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0">
                    <KeyRound className="w-4 h-4 text-[var(--accent-mint)]" />
                  </div>
                  <div>
                    <div className="text-[13.5px] font-medium text-[var(--text-primary)]">
                      接入首个大模型以开始工作
                    </div>
                    <p className="text-[12px] text-[var(--text-muted)] mt-0.5 leading-relaxed">
                      支持 DeepSeek / OpenAI / Anthropic / 通义千问 / 腾讯云混元 / 火山方舟 / 智谱 / Kimi 与本地 Ollama / LM Studio。
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={onDetectLocalModels}
                    className="h-8 px-3 rounded-lg bg-[var(--surface-input)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-primary)] flex items-center gap-1.5 transition-colors active:scale-[0.96]"
                  >
                    <Radar className="w-3.5 h-3.5" />
                    <span>探测本地</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenModelSettings}
                    className="h-8 px-3.5 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12px] font-semibold flex items-center gap-1 transition-colors active:scale-[0.96]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>配置模型</span>
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full mt-8">
              {QUICK_STARTERS.map((item) => (
                <button
                  key={item.title}
                  type="button"
                  onClick={() => onSend({ text: item.prompt, contextFiles: [] })}
                  className="text-left p-4 rounded-xl bg-[var(--surface-card)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-hairline)] transition-colors active:scale-[0.985]"
                >
                  <div className="flex items-center gap-2 text-[13.5px] font-medium text-[var(--text-primary)]">
                    {item.icon}
                    <span>{item.title}</span>
                  </div>
                  <p className="text-[12px] text-[var(--text-muted)] mt-1.5 line-clamp-2 leading-relaxed">
                    {item.prompt}
                  </p>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="max-w-[780px] mx-auto space-y-8 pb-12">
            {task.contextSummary && (
              <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden">
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setSummaryExpanded((v) => !v)}
                    className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] min-w-0 flex-1 text-left transition-colors"
                  >
                    {summaryExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5 text-[var(--accent-mint)] shrink-0" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-[var(--accent-mint)] shrink-0" />
                    )}
                    <Minimize2 className="w-3.5 h-3.5 text-[var(--accent-mint)] shrink-0" />
                    <span className="truncate">
                      已压缩早期 {task.compactedCount || 0} 条历史消息为上下文摘要（节省 Token，下方原文仍可查阅）
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={onClearContextSummary}
                    title="还原为全量历史上下文"
                    className="h-6 px-2 rounded-md text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.06] flex items-center gap-1 shrink-0 transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>还原</span>
                  </button>
                </div>
                {summaryExpanded && (
                  <div className="px-4 py-3 border-t border-[var(--border-hairline)] bg-[var(--surface-canvas)]/60 text-[12px] text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
                    {task.contextSummary}
                  </div>
                )}
              </div>
            )}

            {visibleMessages.map((msg) => (
              <MessageItem
                key={msg.id}
                message={msg}
                totalTaskArtifacts={task.artifacts.length}
                onToggleThinking={onToggleThinking}
                onPreviewCode={onPreviewCode}
                onOpenArtifact={onOpenArtifact}
                onOpenAllArtifacts={onToggleArtifactPanel}
                onApproveTool={onApproveTool}
                onSaveAsMemory={onSaveAsMemory}
                onEditUserMessage={onEditUserMessage}
                onDeleteMessage={onDeleteMessage}
                onOpenLink={onOpenLink}
                onFeedback={onFeedback}
                onRegenerate={onRegenerate}
                onContinue={onContinue}
                onOpenSettings={onOpenModelSettings}
                onShowToast={onShowToast}
              />
            ))}
          </div>
        )}
      </div>

      {/* Scroll-to-bottom floating pill */}
      {!isNearBottom && task.messages.length > 0 && (
        <div className="pointer-events-none absolute bottom-[164px] inset-x-0 flex justify-center z-20">
          <button
            type="button"
            onClick={scrollToBottom}
            className="pointer-events-auto flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--surface-popover)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-primary)] shadow-lg hover:bg-[var(--surface-card-hover)] transition-colors active:scale-[0.96]"
          >
            <ArrowDown className="w-3.5 h-3.5" />
            <span>{t(preferences.language, 'scrollToBottom')}</span>
          </button>
        </div>
      )}

      {/* Composer */}
      <Composer
        language={preferences.language}
        task={task}
        memories={memories}
        skills={skills}
        mcpStatuses={mcpStatuses}
        customSystemPrompt={preferences.customSystemPrompt}
        isStreaming={isStreaming}
        models={models}
        selectedModel={selectedModel}
        onSelectModel={onSelectModel}
        onDetectLocalModels={onDetectLocalModels}
        onCompactContext={onCompactContext}
        onClearContextSummary={onClearContextSummary}
        permissionMode={permissionMode}
        onChangePermission={onChangePermission}
        sendOnEnter={preferences.sendOnEnter}
        thinkingIntensity={
          preferences.thinkingIntensity ?? (preferences.deepThinkingEnabled ? 'high' : 'off')
        }
        onChangeThinkingIntensity={onChangeThinkingIntensity}
        onUpdateModelContextWindow={onUpdateModelContextWindow}
        activeConnectors={activeConnectors}
        workspaceDir={workspaceDir}
        activeGroup={activeGroup}
        groups={groups}
        recentProjects={recentProjects}
        onChangeWorkspaceDir={onChangeWorkspaceDir}
        onRemoveRecentProject={onRemoveRecentProject}
        agentMode={agentMode}
        onChangeAgentMode={onChangeAgentMode}
        onToggleConnector={onToggleConnector}
        onSend={onSend}
        onEnhancePrompt={onEnhancePrompt}
        onStop={onStop}
        onOpenSettings={onOpenModelSettings}
        onOpenSkills={onOpenSkills}
        onShowToast={onShowToast}
        externalFileToAttach={externalFileToAttach}
        onConsumeExternalFile={onConsumeExternalFile}
      />
    </main>
  );
};
