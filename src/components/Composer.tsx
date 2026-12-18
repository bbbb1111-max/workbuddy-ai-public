import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  AlertCircle,
  ShieldCheck,
  ShieldAlert,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Mic,
  MicOff,
  Square,
  Send,
  X,
  FileText,
  FolderOpen,
  Terminal,
  Sparkles,
  Cpu,
  Check,
  Pencil,
  Loader2,
  Radar,
  Minimize2,
  RotateCcw,
  Goal,
  ListTodo,
  Puzzle,
  Hammer,
  Paperclip,
  FileCode2,
  Globe,
  Monitor,
  Folder,
  FolderPlus,
  Search,
  Database,
} from 'lucide-react';
import type {
  AgentMode,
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
} from '../types';
import {
  BUILTIN_SKILL_COMMANDS,
  inferModelFamily,
  SKILL_CONNECTORS,
} from '../data/defaults';
import { bridge } from '../services/bridge';
import {
  computeLiveContextStats,
  estimateTokens,
  formatTokenShort,
  formatWindowLabel,
  inferModelContextLimits,
  QUICK_CONTEXT_WINDOW_OPTIONS,
} from '../utils/tokens';
import { MascotBuddy } from './MascotBuddy';
import { ModelFamilyIcon } from './ModelIcons';
import { t, type AppLanguage } from '../utils/i18n';

interface ComposerProps {
  language?: AppLanguage;
  task: TaskItem;
  memories: MemoryItem[];
  skills?: SkillDefinition[];
  mcpStatuses?: McpServerRuntimeStatus[];
  customSystemPrompt?: string;
  isStreaming: boolean;
  models: CustomModelEntry[];
  selectedModel: string;
  onSelectModel: (modelId: string) => void;
  onDetectLocalModels: () => void;
  onCompactContext: () => Promise<void>;
  onClearContextSummary: () => Promise<void>;
  permissionMode: PermissionMode;
  onChangePermission: (mode: PermissionMode) => void;
  sendOnEnter: boolean;
  thinkingIntensity: ThinkingIntensity;
  onChangeThinkingIntensity: (val: ThinkingIntensity) => void;
  onUpdateModelContextWindow: (model: CustomModelEntry, contextWindow: number) => Promise<void>;
  activeConnectors: string[];
  workspaceDir: string;
  activeGroup?: TaskGroup | null;
  groups?: TaskGroup[];
  recentProjects?: string[];
  onChangeWorkspaceDir: (dir: string) => void;
  onRemoveRecentProject?: (dir: string) => void;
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
  onOpenSettings: () => void;
  onOpenSkills: () => void;
  onShowToast: (msg: string) => void;
  externalFileToAttach?: ContextFile | null;
  onConsumeExternalFile?: () => void;
}

const FolderOffIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M2 2l20 20" />
    <path d="M8.5 6H10l2 3h8a2 2 0 0 1 2 2v7.5" />
    <path d="M20 20H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h1.5" />
  </svg>
);

const normalizePathKey = (p: string) =>
  (p.trim().replace(/[/\\]+$/, '') || p.trim()).toLowerCase();

const getPathBaseName = (p: string) => {
  const cleaned = p.trim().replace(/[/\\]+$/, '');
  if (!cleaned) return '';
  const parts = cleaned.split(/[/\\]/).filter(Boolean);
  return parts[parts.length - 1] || cleaned;
};

const getPathParentName = (p: string) => {
  const cleaned = p.trim().replace(/[/\\]+$/, '');
  const parts = cleaned.split(/[/\\]/).filter(Boolean);
  if (parts.length <= 1) return '';
  return parts[parts.length - 2] || '';
};

const PERMISSION_META: Record<
  PermissionMode,
  { label: string; desc: string; icon: React.ReactNode; color: string }
> = {
  full: {
    label: '允许完全访问',
    desc: '自动读写工作区文件与执行本地命令',
    icon: <AlertCircle className="w-3.5 h-3.5 text-[#e56464]" />,
    color: 'text-[#e57373]',
  },
  ask: {
    label: '执行前询问',
    desc: '写文件或执行命令前在对话内弹窗确认',
    icon: <ShieldAlert className="w-3.5 h-3.5 text-[#eab308]" />,
    color: 'text-[#e5c07b]',
  },
  readonly: {
    label: '只读安全模式',
    desc: '仅允许读取与对话分析，拦截写盘和命令',
    icon: <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent-mint)]" />,
    color: 'text-[var(--accent-mint)]',
  },
};

export const Composer: React.FC<ComposerProps> = ({
  language = 'zh-CN',
  task,
  memories,
  skills,
  mcpStatuses = [],
  customSystemPrompt,
  isStreaming,
  models,
  selectedModel,
  onSelectModel,
  onDetectLocalModels,
  onCompactContext,
  onClearContextSummary,
  permissionMode,
  onChangePermission,
  sendOnEnter,
  thinkingIntensity,
  onChangeThinkingIntensity,
  onUpdateModelContextWindow,
  activeConnectors,
  workspaceDir,
  activeGroup = null,
  groups = [],
  recentProjects = [],
  onChangeWorkspaceDir,
  onRemoveRecentProject,
  agentMode,
  onChangeAgentMode,
  onToggleConnector,
  onSend,
  onEnhancePrompt,
  onStop,
  onOpenSettings,
  onOpenSkills,
  onShowToast,
  externalFileToAttach,
  onConsumeExternalFile,
}) => {
  const [text, setText] = useState('');
  const [enhancing, setEnhancing] = useState(false);
  const [compacting, setCompacting] = useState(false);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [contextFiles, setContextFiles] = useState<ContextFile[]>([]);
  const [selectedSkill, setSelectedSkill] = useState<SkillCommand | undefined>(undefined);
  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const [plusSubMenu, setPlusSubMenu] = useState<'plugins' | 'skills' | null>(null);
  const [showPermMenu, setShowPermMenu] = useState(false);
  const [showModelMenu, setShowModelMenu] = useState(false);
  const [showContextMenu, setShowContextMenu] = useState(false);
  const [showProjectMenu, setShowProjectMenu] = useState(false);
  const [projectSearch, setProjectSearch] = useState('');
  const [projectHighlightIdx, setProjectHighlightIdx] = useState(-1);
  const [inspectedModelId, setInspectedModelId] = useState<string | null>(null);
  const [modelSubMenu, setModelSubMenu] = useState<'thinking' | 'window' | null>(null);

  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [slashQuery, setSlashQuery] = useState<string | null>(null);
  const [workspaceFiles, setWorkspaceFiles] = useState<
    Array<{ name: string; path: string; relativePath: string; size: number }>
  >([]);
  const [highlightIdx, setHighlightIdx] = useState(0);

  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const projectSearchRef = useRef<HTMLInputElement>(null);
  const composerBoxRef = useRef<HTMLDivElement>(null);
  const dragDepthRef = useRef(0);
  const pasteCounterRef = useRef(0);

  const toggleAgentMode = () => {
    const next: AgentMode = agentMode === 'plan' ? 'goal' : 'plan';
    onChangeAgentMode(next);
    onShowToast(
      next === 'plan'
        ? '已切换到「计划模式」：先输出执行计划，确认后再实施（Shift+Tab 切回）'
        : '已切换到「目标模式」：自主拆解并持续执行直至目标达成'
    );
  };

  // Shift+Tab toggles Goal / Plan mode while focus is on the composer (or no input focused)
  useEffect(() => {
    const onWinKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
      const active = document.activeElement;
      const inComposer =
        active === document.body ||
        active === document.documentElement ||
        (composerBoxRef.current !== null && composerBoxRef.current.contains(active));
      if (!inComposer) return;
      e.preventDefault();
      toggleAgentMode();
    };
    window.addEventListener('keydown', onWinKeyDown);
    return () => window.removeEventListener('keydown', onWinKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentMode, onChangeAgentMode, onShowToast]);

  // Per-task draft persistence across task switching
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(`wb:draft:${task.id}`) || '';
      setText(saved);
    } catch {
      setText('');
    }
    setMentionQuery(null);
    setSlashQuery(null);
  }, [task.id]);

  const updateDraft = (val: string) => {
    setText(val);
    try {
      if (val) sessionStorage.setItem(`wb:draft:${task.id}`, val);
      else sessionStorage.removeItem(`wb:draft:${task.id}`);
    } catch {
      // ignore storage quota errors
    }
  };

  useEffect(() => {
    if (externalFileToAttach) {
      setContextFiles((prev) =>
        prev.some((f) => f.path === externalFileToAttach.path)
          ? prev
          : [...prev, externalFileToAttach]
      );
      onConsumeExternalFile?.();
      textareaRef.current?.focus();
    }
  }, [externalFileToAttach, onConsumeExternalFile]);

  useEffect(() => {
    if (mentionQuery !== null) {
      if (!workspaceDir) {
        setWorkspaceFiles([]);
        return;
      }
      bridge.listWorkspaceFiles(workspaceDir).then(setWorkspaceFiles);
    }
  }, [mentionQuery, workspaceDir]);

  useEffect(() => {
    if (showProjectMenu) {
      setProjectSearch('');
      setProjectHighlightIdx(-1);
      window.setTimeout(() => projectSearchRef.current?.focus(), 20);
    }
  }, [showProjectMenu]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [text]);

  const currentModelObj =
    models.find((m) => `custom:${m.id}` === selectedModel || m.id === selectedModel) || models[0] || null;

  const availableSkills: SkillCommand[] = useMemo(() => {
    if (skills && skills.length > 0) {
      return skills
        .filter((s) => s.enabled)
        .map((s) => ({
          id: s.id,
          command: s.command,
          label: s.label,
          description: s.description,
          systemPrompt: s.systemPrompt,
          source: s.source,
        }));
    }
    return BUILTIN_SKILL_COMMANDS;
  }, [skills]);

  const activeMcpCount = mcpStatuses.filter((m) => m.enabled).length;
  const connectedMcpToolsCount = mcpStatuses
    .filter((m) => m.enabled && m.connected)
    .reduce((s, m) => s + m.toolCount, 0);

  const toolsEnabled =
    activeConnectors.includes('filesystem') ||
    activeConnectors.includes('terminal') ||
    activeConnectors.includes('web') ||
    activeConnectors.includes('knowledge') ||
    activeMcpCount > 0;

  const ctxStats = useMemo(
    () =>
      computeLiveContextStats({
        task,
        model: currentModelObj,
        memories,
        customSystemPrompt,
        toolsEnabled,
        draftText: text,
        contextFiles,
      }),
    [task, currentModelObj, memories, customSystemPrompt, toolsEnabled, text, contextFiles]
  );

  const filteredFiles =
    mentionQuery === null
      ? []
      : workspaceFiles
          .filter(
            (f) =>
              f.name.toLowerCase().includes(mentionQuery.toLowerCase()) ||
              f.relativePath.toLowerCase().includes(mentionQuery.toLowerCase())
          )
          .slice(0, 8);

  const filteredSkills =
    slashQuery === null
      ? []
      : availableSkills.filter(
          (s) =>
            s.command.toLowerCase().includes(`/${slashQuery.toLowerCase()}`) ||
            s.label.toLowerCase().includes(slashQuery.toLowerCase())
        );

  const handleTextChange = (val: string) => {
    updateDraft(val);
    setHighlightIdx(0);

    const atMatch = val.match(/(?:^|\s)@([^\s@]*)$/);
    if (atMatch) {
      setMentionQuery(atMatch[1]);
      setSlashQuery(null);
      return;
    } else {
      setMentionQuery(null);
    }

    const slashMatch = val.match(/(?:^|\s)\/([a-zA-Z0-9_-]*)$/);
    if (slashMatch) {
      setSlashQuery(slashMatch[1]);
    } else {
      setSlashQuery(null);
    }
  };

  const attachWorkspaceFile = async (file: { name: string; path: string }) => {
    const loaded = await bridge.readLocalFile(file.path);
    if (loaded) {
      setContextFiles((prev) => {
        if (prev.some((f) => f.path === loaded.path)) return prev;
        return [
          ...prev,
          {
            id: `ctx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: loaded.name,
            path: loaded.path,
            content: loaded.content,
          },
        ];
      });
    }
    setText((prev) => prev.replace(/(?:^|\s)@[^\s@]*$/, (m) => (m.startsWith(' ') ? ' ' : '')));
    setMentionQuery(null);
    textareaRef.current?.focus();
  };

  const handlePickLocalFiles = async () => {
    const picked = await bridge.pickFiles();
    if (picked.length > 0) {
      setContextFiles((prev) => {
        const next = [...prev];
        for (const f of picked) {
          if (!next.some((existing) => existing.path === f.path)) {
            next.push({
              id: `ctx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: f.name,
              path: f.path,
              size: f.size,
              content: f.content,
            });
          }
        }
        return next;
      });
      onShowToast(`已挂载 ${picked.length} 个本地文件`);
    }
    setMentionQuery(null);
    textareaRef.current?.focus();
  };

  const selectSkill = (skill: SkillCommand) => {
    setSelectedSkill(skill);
    setText((prev) =>
      prev.replace(/(?:^|\s)\/[a-zA-Z0-9_-]*$/, (m) => (m.startsWith(' ') ? ' ' : ''))
    );
    setSlashQuery(null);
    textareaRef.current?.focus();
  };

  const handleEnhance = async () => {
    if (enhancing || isStreaming) return;
    if (!text.trim()) {
      onShowToast('请先输入简短需求，再点击增强提示词');
      textareaRef.current?.focus();
      return;
    }
    setEnhancing(true);
    const enhanced = await onEnhancePrompt(text);
    setEnhancing(false);
    if (enhanced && enhanced !== text) {
      updateDraft(enhanced);
      textareaRef.current?.focus();
    }
  };

  const handleDropFiles = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setDraggingFiles(false);

    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length === 0) return;

    const loaded = await Promise.all(
      files.slice(0, 8).map(
        (file) =>
          new Promise<ContextFile | null>((resolve) => {
            if (file.size > 2 * 1024 * 1024) {
              resolve(null);
              return;
            }
            const reader = new FileReader();
            reader.onload = () => {
              const raw = String(reader.result || '');
              const filePath =
                (file as File & { path?: string }).path || file.name;
              resolve({
                id: `drop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                name: file.name,
                path: filePath,
                size: file.size,
                content: raw.slice(0, 45000),
              });
            };
            reader.onerror = () => resolve(null);
            reader.readAsText(file);
          })
      )
    );

    const valid = loaded.filter((x): x is ContextFile => Boolean(x));
    if (valid.length > 0) {
      setContextFiles((prev) => {
        const next = [...prev];
        for (const f of valid) {
          if (!next.some((item) => item.path === f.path)) {
            next.push(f);
          }
        }
        return next;
      });
      onShowToast(`已拖入挂载 ${valid.length} 个文件作为上下文`);
      textareaRef.current?.focus();
    } else {
      onShowToast('仅支持拖入 2MB 以内的文本/代码/日志文件');
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = e.clipboardData?.getData('text/plain') || '';
    if (pasted.length >= 3500) {
      e.preventDefault();
      pasteCounterRef.current += 1;
      const idx = pasteCounterRef.current;
      const snippet: ContextFile = {
        id: `paste-${Date.now()}-${idx}`,
        name: `粘贴片段_${idx}.txt`,
        path: `clipboard://snippet-${idx}.txt`,
        size: pasted.length,
        content: pasted.slice(0, 45000),
      };
      setContextFiles((prev) => [...prev, snippet]);
      onShowToast(
        `长文本（${pasted.length.toLocaleString()} 字）已自动折叠为上下文附件，可直接输入指令`
      );
    }
  };

  const handleSubmit = () => {
    if (isStreaming) {
      onStop();
      return;
    }
    const cleaned = text.trim();
    if (!cleaned && contextFiles.length === 0) return;
    onSend({
      text: cleaned || `请分析我附带的 ${contextFiles.length} 个文件。`,
      contextFiles,
      skill: selectedSkill,
    });
    updateDraft('');
    setContextFiles([]);
    setSelectedSkill(undefined);
    setMentionQuery(null);
    setSlashQuery(null);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionQuery !== null && filteredFiles.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightIdx((i) => (i + 1) % filteredFiles.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightIdx((i) => (i - 1 + filteredFiles.length) % filteredFiles.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        attachWorkspaceFile(filteredFiles[highlightIdx]);
        return;
      }
      if (e.key === 'Escape') {
        setMentionQuery(null);
        return;
      }
    }

    if (slashQuery !== null && filteredSkills.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightIdx((i) => (i + 1) % filteredSkills.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightIdx((i) => (i - 1 + filteredSkills.length) % filteredSkills.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        selectSkill(filteredSkills[highlightIdx]);
        return;
      }
      if (e.key === 'Escape') {
        setSlashQuery(null);
        return;
      }
    }

    if (sendOnEnter && e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    } else if (!sendOnEnter && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const toggleVoiceInput = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const SpeechRec =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;

    if (!SpeechRec) {
      onShowToast('当前运行环境暂不支持内置语音听写');
      return;
    }

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rec = new (SpeechRec as any)();
      rec.lang = 'zh-CN';
      rec.interimResults = false;
      rec.onresult = (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => {
        const transcript = ev.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          setText((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      rec.start();
      setListening(true);
      onShowToast('正在聆听中文语音输入...');
    } catch {
      setListening(false);
    }
  };

  const currentPerm = PERMISSION_META[permissionMode];
  const barColor =
    ctxStats.usagePct >= 82
      ? '#ef4444'
      : ctxStats.usagePct >= 60
      ? '#f59e0b'
      : '#10b981';
  const workspaceDisplayName = workspaceDir
    ? getPathBaseName(workspaceDir) || workspaceDir
    : language === 'en-US'
    ? 'No Project'
    : '无项目';

  const allRecentProjects = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const add = (raw?: string | null) => {
      const cleaned = raw?.trim().replace(/[/\\]+$/, '') || raw?.trim() || '';
      if (!cleaned) return;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push(cleaned);
    };
    if (workspaceDir) add(workspaceDir);
    if (activeGroup) {
      if (activeGroup.primaryFolder) add(activeGroup.primaryFolder);
      for (const f of activeGroup.folders || []) add(f);
    }
    for (const g of groups) {
      if (g.primaryFolder) add(g.primaryFolder);
      for (const f of g.folders || []) add(f);
    }
    for (const p of recentProjects) add(p);
    return list;
  }, [workspaceDir, activeGroup, groups, recentProjects]);

  const folderToGroupName = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of groups) {
      for (const f of g.folders || []) {
        const key = normalizePathKey(f);
        if (!map.has(key)) map.set(key, g.name);
      }
    }
    return map;
  }, [groups]);

  const activeGroupExtraFolderCount = useMemo(() => {
    if (!workspaceDir || !activeGroup?.folders?.length) return 0;
    const curKey = normalizePathKey(workspaceDir);
    if (!activeGroup.folders.some((f) => normalizePathKey(f) === curKey)) return 0;
    return Math.max(0, activeGroup.folders.length - 1);
  }, [workspaceDir, activeGroup]);

  const duplicateBaseNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of allRecentProjects) {
      const base = getPathBaseName(p).toLowerCase();
      counts.set(base, (counts.get(base) || 0) + 1);
    }
    const dups = new Set<string>();
    for (const [k, v] of counts.entries()) {
      if (v > 1) dups.add(k);
    }
    return dups;
  }, [allRecentProjects]);

  const filteredProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    if (!q) return allRecentProjects;
    return allRecentProjects.filter(
      (p) =>
        getPathBaseName(p).toLowerCase().includes(q) || p.toLowerCase().includes(q)
    );
  }, [allRecentProjects, projectSearch]);

  const activeWorkspaceKey = workspaceDir ? normalizePathKey(workspaceDir) : '';

  const handleSelectProject = (dir: string) => {
    onChangeWorkspaceDir(dir);
    setShowProjectMenu(false);
    if (dir) {
      onShowToast(`已切换项目：${getPathBaseName(dir)}`);
    } else {
      onShowToast('已切换为「无项目」模式（未绑定本地目录）');
    }
  };

  const handleOpenNewProject = async () => {
    const picked = await bridge.pickFolder();
    if (picked) {
      onChangeWorkspaceDir(picked);
      setShowProjectMenu(false);
      onShowToast(`已打开项目：${getPathBaseName(picked)}`);
    }
  };

  const handleManualCompact = async () => {
    if (compacting || isStreaming || !ctxStats.canCompact) return;
    setCompacting(true);
    try {
      await onCompactContext();
    } finally {
      setCompacting(false);
    }
  };

  return (
    <div className="shrink-0 px-6 pb-3 pt-2 bg-[var(--surface-canvas)]">
      <div className="max-w-[780px] mx-auto relative">
        {/* Floating Mascot */}
        <div className="absolute -top-11 right-4 z-10">
          <MascotBuddy active={isStreaming} onClick={onOpenSettings} />
        </div>

        {/* @ Mention Context Popover */}
        {mentionQuery !== null && (
          <div
            className="animate-popover-in absolute bottom-full left-0 mb-2 w-80 rounded-xl bg-[var(--surface-popover)] p-1.5 z-30"
            style={{ boxShadow: 'var(--shadow-popover)' }}
          >
            <div className="px-2.5 py-1.5 flex items-center justify-between text-[11.5px] text-[var(--text-muted)]">
              <span>引用本地工作区上下文 (@)</span>
              <button
                type="button"
                onClick={handlePickLocalFiles}
                className="flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <FolderOpen className="w-3 h-3" />
                <span>浏览文件</span>
              </button>
            </div>
            <div className="max-h-52 overflow-y-auto space-y-0.5">
              {filteredFiles.length === 0 ? (
                <div className="px-2.5 py-3 text-[12px] text-[var(--text-muted)] text-center">
                  {workspaceDir
                    ? '未匹配到工作区文件，点击右上角浏览'
                    : '当前为「无项目」模式，请先在左下角选择项目或点击右上角浏览'}
                </div>
              ) : (
                filteredFiles.map((file, idx) => (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => attachWorkspaceFile(file)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left text-[12.5px] transition-colors ${
                      idx === highlightIdx
                        ? 'bg-[var(--surface-selected)] text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                      <span className="truncate">{file.name}</span>
                    </div>
                    <span className="text-[11px] text-[var(--text-muted)] truncate max-w-[120px]">
                      {file.relativePath}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        {/* / Skill Command Popover */}
        {slashQuery !== null && filteredSkills.length > 0 && (
          <div
            className="animate-popover-in absolute bottom-full left-0 mb-2 w-88 rounded-xl bg-[var(--surface-popover)] p-1.5 z-30"
            style={{ boxShadow: 'var(--shadow-popover)' }}
          >
            <div className="px-2.5 py-1.5 text-[11.5px] text-[var(--text-muted)]">
              调用技能与指令 (/)
            </div>
            <div className="space-y-0.5">
              {filteredSkills.map((skill, idx) => (
                <button
                  key={skill.command}
                  type="button"
                  onClick={() => selectSkill(skill)}
                  className={`w-full flex items-start gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors ${
                    idx === highlightIdx
                      ? 'bg-[var(--surface-selected)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-white/[0.05]'
                  }`}
                >
                  <span className="px-1.5 py-0.5 rounded bg-[var(--surface-input)] text-[var(--text-primary)] font-mono text-[11.5px] shrink-0">
                    {skill.command}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                      {skill.label}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      {skill.description}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Composer Box (supports drag & drop file mounting + large paste folding) */}
        <div
          ref={composerBoxRef}
          onDragEnter={(e) => {
            e.preventDefault();
            if (e.dataTransfer?.types?.includes('Files')) {
              dragDepthRef.current += 1;
              setDraggingFiles(true);
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
            if (dragDepthRef.current === 0) setDraggingFiles(false);
          }}
          onDrop={handleDropFiles}
          className={`relative rounded-[16px] bg-[var(--surface-composer)] border transition-colors px-4 pt-3.5 pb-2.5 ${
            draggingFiles
              ? 'border-[var(--accent-mint)] bg-[#16211d]'
              : 'border-[var(--border-subtle)] focus-within:border-[var(--border-strong)]'
          }`}
        >
          {draggingFiles && (
            <div className="pointer-events-none absolute inset-0 z-20 rounded-[16px] bg-[#10b981]/10 border border-dashed border-[var(--accent-mint)] flex items-center justify-center">
              <div className="px-4 py-2 rounded-xl bg-[var(--surface-popover)] border border-[var(--accent-mint)]/40 text-[13px] text-[var(--accent-mint)] font-medium shadow-lg">
                松开鼠标将文件挂载到当前上下文
              </div>
            </div>
          )}
          {(selectedSkill || contextFiles.length > 0) && (
            <div className="flex flex-wrap items-center gap-1.5 mb-2.5">
              {selectedSkill && (
                <span className="inline-flex items-center gap-1.5 pl-2 pr-1.5 py-0.5 rounded-md bg-[var(--surface-input)] border border-[var(--border-subtle)] text-[11.5px] text-[var(--text-primary)]">
                  <Terminal className="w-3 h-3 text-[var(--text-secondary)]" />
                  <span className="font-mono">{selectedSkill.command}</span>
                  <span className="text-[var(--text-muted)]">{selectedSkill.label}</span>
                  <button
                    type="button"
                    onClick={() => setSelectedSkill(undefined)}
                    className="p-0.5 rounded hover:bg-white/10"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}

              {contextFiles.map((file) => {
                const fileTok = estimateTokens(file.content);
                return (
                  <span
                    key={file.id}
                    title={`${file.path}\n估算占用约 ${fileTok.toLocaleString()} Tokens`}
                    className="inline-flex items-center gap-1.5 pl-2 pr-1.5 py-0.5 rounded-md bg-[var(--surface-input)] border border-[var(--border-subtle)] text-[11.5px] text-[var(--text-primary)]"
                  >
                    <FileText className="w-3 h-3 text-[var(--text-secondary)] shrink-0" />
                    <span className="max-w-[150px] truncate">{file.name}</span>
                    <span className="text-[10.5px] font-mono text-[var(--text-muted)] tabular-nums">
                      ~{formatTokenShort(fileTok)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setContextFiles((prev) => prev.filter((item) => item.id !== file.id))
                      }
                      className="p-0.5 rounded hover:bg-white/10 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                );
              })}
            </div>
          )}

          <textarea
            ref={textareaRef}
            rows={2}
            value={text}
            onChange={(e) => handleTextChange(e.target.value)}
            onPaste={handlePaste}
            onKeyDown={handleKeyDown}
            placeholder={t(language, 'composerPlaceholder')}
            className="w-full min-h-[54px] bg-transparent text-[14px] text-[var(--text-primary)] placeholder-[var(--text-muted)] resize-none focus:outline-none leading-relaxed max-h-44"
          />

          <div className="mt-2 flex items-center justify-between gap-2">
            {/* Left bar */}
            <div className="flex items-center gap-1.5">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    const nextOpen = !showPlusMenu;
                    setShowPlusMenu(nextOpen);
                    setPlusSubMenu(null);
                    setShowPermMenu(false);
                    setShowModelMenu(false);
                    setShowContextMenu(false);
                    setShowProjectMenu(false);
                  }}
                  title="目标 / 计划模式、插件、技能与本地文件"
                  className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors active:scale-[0.95] ${
                    showPlusMenu
                      ? 'bg-[var(--surface-selected)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06]'
                  }`}
                >
                  <Plus
                    className={`w-4 h-4 transition-transform duration-150 ${
                      showPlusMenu ? 'rotate-45' : ''
                    }`}
                  />
                </button>

                {showPlusMenu && (
                  <>
                    <div
                      className="fixed inset-0 z-20"
                      onClick={() => {
                        setShowPlusMenu(false);
                        setPlusSubMenu(null);
                      }}
                    />
                    <div className="animate-popover-in absolute bottom-full left-0 mb-2 z-30 flex items-end select-none">
                      <div
                        className="w-[224px] rounded-[14px] bg-[var(--surface-popover)] border border-white/[0.08] p-1.5 space-y-0.5"
                        style={{ boxShadow: 'var(--shadow-popover)' }}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (agentMode !== 'goal') {
                              onChangeAgentMode('goal');
                              onShowToast(
                                '已切换到「目标模式」：自主拆解并持续执行直至目标达成'
                              );
                            }
                            setShowPlusMenu(false);
                            setPlusSubMenu(null);
                          }}
                          className={`w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 text-[13px] transition-colors ${
                            agentMode === 'goal'
                              ? 'bg-[var(--surface-selected)] text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <Goal className="w-4 h-4 shrink-0" />
                          <span>目标</span>
                          {agentMode === 'goal' && (
                            <Check className="ml-auto w-3.5 h-3.5 text-[var(--accent-mint)] stroke-[2.4]" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            if (agentMode !== 'plan') {
                              onChangeAgentMode('plan');
                              onShowToast(
                                '已切换到「计划模式」：先输出执行计划，确认后再实施'
                              );
                            }
                            setShowPlusMenu(false);
                            setPlusSubMenu(null);
                          }}
                          className={`w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 text-[13px] transition-colors ${
                            agentMode === 'plan'
                              ? 'bg-[var(--surface-selected)] text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <ListTodo className="w-4 h-4 shrink-0" />
                          <span>计划</span>
                          {agentMode === 'plan' ? (
                            <Check className="ml-auto w-3.5 h-3.5 text-[var(--accent-mint)] stroke-[2.4]" />
                          ) : (
                            <span className="ml-auto text-[11px] font-mono text-[var(--text-muted)]">
                              Shift+Tab
                            </span>
                          )}
                        </button>

                        <div className="h-px bg-[var(--border-hairline)] my-1 mx-1" />

                        <button
                          type="button"
                          onMouseEnter={() => setPlusSubMenu('plugins')}
                          onClick={() =>
                            setPlusSubMenu((cur) => (cur === 'plugins' ? null : 'plugins'))
                          }
                          className={`w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 text-[13px] transition-colors ${
                            plusSubMenu === 'plugins'
                              ? 'bg-[var(--surface-selected)] text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <Puzzle className="w-4 h-4 shrink-0" />
                          <span>插件</span>
                          <ChevronRight className="ml-auto w-3.5 h-3.5 text-[var(--text-muted)]" />
                        </button>

                        <button
                          type="button"
                          onMouseEnter={() => setPlusSubMenu('skills')}
                          onClick={() =>
                            setPlusSubMenu((cur) => (cur === 'skills' ? null : 'skills'))
                          }
                          className={`w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 text-[13px] transition-colors ${
                            plusSubMenu === 'skills'
                              ? 'bg-[var(--surface-selected)] text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <Hammer className="w-4 h-4 shrink-0" />
                          <span>技能</span>
                          <ChevronRight className="ml-auto w-3.5 h-3.5 text-[var(--text-muted)]" />
                        </button>

                        <div className="h-px bg-[var(--border-hairline)] my-1 mx-1" />

                        <button
                          type="button"
                          onClick={() => {
                            setShowPlusMenu(false);
                            setPlusSubMenu(null);
                            handlePickLocalFiles();
                          }}
                          className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 text-[13px] text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-[var(--text-primary)] transition-colors"
                        >
                          <Paperclip className="w-4 h-4 shrink-0" />
                          <span>添加本地文件</span>
                        </button>
                      </div>

                      {plusSubMenu === 'plugins' && (
                        <div
                          className="animate-popover-in ml-2 w-[312px] rounded-[14px] bg-[var(--surface-popover)] border border-white/[0.08] overflow-hidden"
                          style={{ boxShadow: 'var(--shadow-popover)' }}
                        >
                          <div className="px-3 pt-2.5 pb-1.5 text-[11.5px] text-[var(--text-muted)]">
                            插件 · 启用后授予 Agent 对应能力
                          </div>
                          <div className="px-1.5 space-y-0.5 max-h-[260px] overflow-y-auto">
                            {SKILL_CONNECTORS.map((item) => {
                              const enabled = activeConnectors.includes(item.id);
                                const icon =
                                  item.id === 'filesystem' ? (
                                    <FolderOpen className="w-4 h-4" />
                                  ) : item.id === 'artifact-preview' ? (
                                    <FileCode2 className="w-4 h-4" />
                                  ) : item.id === 'terminal' ? (
                                    <Terminal className="w-4 h-4" />
                                  ) : item.id === 'knowledge' ? (
                                    <Database className="w-4 h-4" />
                                  ) : (
                                    <Globe className="w-4 h-4" />
                                  );
                              return (
                                <div
                                  key={item.id}
                                  className="px-2 py-1.5 rounded-lg flex items-center justify-between gap-3 hover:bg-white/[0.04]"
                                >
                                  <div className="flex items-start gap-2.5 min-w-0">
                                    <span className="mt-0.5 text-[var(--text-secondary)] shrink-0">
                                      {icon}
                                    </span>
                                    <div className="min-w-0">
                                      <div className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                                        {item.name}
                                      </div>
                                      <div className="text-[11px] text-[var(--text-muted)] leading-snug line-clamp-2">
                                        {item.desc}
                                      </div>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={enabled}
                                    onClick={() => {
                                      onToggleConnector(item.id);
                                      onShowToast(
                                        enabled
                                          ? `已停用插件「${item.name}」`
                                          : `已启用插件「${item.name}」`
                                      );
                                    }}
                                    className={`relative w-8 h-[18px] rounded-full transition-colors duration-200 shrink-0 cursor-pointer active:scale-[0.96] ${
                                      enabled ? 'bg-[var(--accent-mint)]' : 'bg-[#3a3a3f]'
                                    }`}
                                  >
                                    <span
                                      className={`block w-[14px] h-[14px] rounded-full bg-white shadow-sm transition-transform duration-200 ${
                                        enabled ? 'translate-x-[16px]' : 'translate-x-[2px]'
                                      }`}
                                    />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                          <div className="border-t border-[var(--border-hairline)] mt-1 p-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setShowPlusMenu(false);
                                setPlusSubMenu(null);
                                onOpenSkills();
                              }}
                              className="w-full h-7 px-2.5 rounded-lg flex items-center justify-between text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.05] transition-colors"
                            >
                              <span>管理全部插件</span>
                              <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                            </button>
                          </div>
                        </div>
                      )}

                      {plusSubMenu === 'skills' && (
                        <div
                          className="animate-popover-in ml-2 w-[312px] rounded-[14px] bg-[var(--surface-popover)] border border-white/[0.08] overflow-hidden"
                          style={{ boxShadow: 'var(--shadow-popover)' }}
                        >
                          <div className="px-3 pt-2.5 pb-1.5 text-[11.5px] text-[var(--text-muted)]">
                            技能 · 为本次对话调用预设指令
                          </div>
                          <div className="px-1.5 space-y-0.5 max-h-[260px] overflow-y-auto">
                            {availableSkills.map((skill) => {
                              const active = selectedSkill?.command === skill.command;
                              return (
                                <button
                                  key={skill.command}
                                  type="button"
                                  onClick={() => {
                                    selectSkill(skill);
                                    setShowPlusMenu(false);
                                    setPlusSubMenu(null);
                                    onShowToast(
                                      `已调用技能 ${skill.command} · ${skill.label}`
                                    );
                                  }}
                                  className={`w-full px-2 py-1.5 rounded-lg flex items-start gap-2.5 text-left transition-colors ${
                                    active
                                      ? 'bg-[var(--surface-selected)]'
                                      : 'hover:bg-white/[0.05]'
                                  }`}
                                >
                                  <span className="mt-0.5 px-1.5 py-0.5 rounded bg-[var(--surface-input)] text-[var(--text-primary)] font-mono text-[11px] shrink-0">
                                    {skill.command}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                                      {skill.label}
                                    </div>
                                    <div className="text-[11px] text-[var(--text-muted)] leading-snug line-clamp-2">
                                      {skill.description}
                                    </div>
                                  </div>
                                  {active && (
                                    <Check className="w-3.5 h-3.5 text-[var(--accent-mint)] stroke-[2.4] shrink-0 mt-0.5" />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                          <div className="border-t border-[var(--border-hairline)] mt-1 p-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setShowPlusMenu(false);
                                setPlusSubMenu(null);
                                onOpenSkills();
                              }}
                              className="w-full h-7 px-2.5 rounded-lg flex items-center justify-between text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.05] transition-colors"
                            >
                              <span>管理技能连接器</span>
                              <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>

              {agentMode === 'plan' && (
                <button
                  type="button"
                  onClick={() => {
                    setShowPlusMenu(true);
                    setPlusSubMenu(null);
                    setShowPermMenu(false);
                    setShowModelMenu(false);
                    setShowContextMenu(false);
                    setShowProjectMenu(false);
                  }}
                  title="当前为计划模式：先输出执行计划，确认后再实施（Shift+Tab 切回目标模式）"
                  className="h-8 px-2 rounded-lg flex items-center gap-1.5 bg-[var(--accent-mint-soft)] text-[var(--accent-mint)] text-[11.5px] font-medium transition-colors hover:brightness-110 active:scale-[0.97]"
                >
                  <ListTodo className="w-3.5 h-3.5" />
                  <span>计划模式</span>
                </button>
              )}

              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowPermMenu((v) => !v);
                    setShowModelMenu(false);
                    setShowContextMenu(false);
                    setShowProjectMenu(false);
                    setShowPlusMenu(false);
                    setPlusSubMenu(null);
                  }}
                  className="h-8 flex items-center gap-1.5 px-2.5 rounded-lg hover:bg-white/[0.06] text-[12px] transition-colors active:scale-[0.97]"
                >
                  {currentPerm.icon}
                  <span className={currentPerm.color}>{currentPerm.label}</span>
                  <ChevronDown className="w-3 h-3 text-[var(--text-muted)]" />
                </button>

                {showPermMenu && (
                  <>
                    <div className="fixed inset-0 z-20" onClick={() => setShowPermMenu(false)} />
                    <div
                      className="animate-popover-in absolute bottom-full left-0 mb-2 w-64 rounded-xl bg-[var(--surface-popover)] p-1.5 z-30"
                      style={{ boxShadow: 'var(--shadow-popover)' }}
                    >
                      {(Object.keys(PERMISSION_META) as PermissionMode[]).map((mode) => {
                        const info = PERMISSION_META[mode];
                        const active = mode === permissionMode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => {
                              onChangePermission(mode);
                              setShowPermMenu(false);
                              onShowToast(`权限策略已切换为「${info.label}」`);
                            }}
                            className={`w-full flex items-start gap-2.5 p-2 rounded-lg text-left transition-colors ${
                              active ? 'bg-[var(--surface-selected)]' : 'hover:bg-white/[0.05]'
                            }`}
                          >
                            <span className="mt-0.5 shrink-0">{info.icon}</span>
                            <div>
                              <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                                {info.label}
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-snug">
                                {info.desc}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={onOpenSkills}
                title={`已启用 ${activeConnectors.length} 项内置能力${
                  activeMcpCount > 0
                    ? ` · ${activeMcpCount} 个 MCP 服务${
                        connectedMcpToolsCount > 0 ? ` (${connectedMcpToolsCount} 工具)` : ''
                      }`
                    : ''
                }（点击管理插件、MCP 与技能包）`}
                className="h-8 flex items-center gap-1.5 px-2 rounded-lg hover:bg-white/[0.06] text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors tabular-nums"
              >
                <Cpu className="w-3.5 h-3.5 text-[var(--accent-mint)]" />
                <span>
                  {activeConnectors.length}
                  {activeMcpCount > 0 ? `+${activeMcpCount}MCP` : ''}
                </span>
              </button>
            </div>

            {/* Right bar */}
            <div className="flex items-center gap-1">
              {/* Prompt Enhancer Star Button (matches official ✦+ "增强提示词" control) */}
              <div className="relative group/enhance">
                <button
                  type="button"
                  onClick={handleEnhance}
                  disabled={enhancing || isStreaming}
                  aria-label="增强提示词"
                  className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors active:scale-[0.94] disabled:opacity-45 ${
                    enhancing
                      ? 'bg-white/[0.1] text-[var(--accent-mint)]'
                      : text.trim().length > 0
                      ? 'text-[var(--text-primary)] hover:bg-white/[0.09]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.07]'
                  }`}
                >
                  {enhancing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                </button>
                <div className="pointer-events-none opacity-0 group-hover/enhance:opacity-100 transition-opacity duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2.5 py-1 rounded-lg bg-[#d4d4d8] text-[#111112] text-[12px] font-medium whitespace-nowrap shadow-md z-40">
                  增强提示词
                  <span className="absolute top-full left-1/2 -translate-x-1/2 border-[5px] border-transparent border-t-[#d4d4d8]" />
                </div>
              </div>

              {/* Real Configured Model Picker with Cascading Detail Card (Thinking Intensity + Context Window) */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    const nextOpen = !showModelMenu;
                    setShowModelMenu(nextOpen);
                    setShowPermMenu(false);
                    setShowContextMenu(false);
                    setShowProjectMenu(false);
                    setShowPlusMenu(false);
                    setPlusSubMenu(null);
                    setModelSubMenu(null);
                    if (nextOpen && currentModelObj) {
                      setInspectedModelId(currentModelObj.id);
                    }
                  }}
                  className={`h-8 flex items-center gap-1.5 px-2.5 rounded-full text-[12.5px] transition-colors active:scale-[0.97] ${
                    showModelMenu
                      ? 'bg-[var(--surface-selected)] text-[var(--text-primary)]'
                      : !currentModelObj
                      ? 'bg-amber-500/15 text-amber-300 hover:bg-amber-500/20'
                      : 'text-[var(--text-primary)]/90 hover:bg-white/[0.06]'
                  }`}
                >
                  <ModelFamilyIcon
                    family={
                      currentModelObj
                        ? inferModelFamily(currentModelObj.vendorId, currentModelObj.modelId)
                        : 'custom'
                    }
                    className="w-3.5 h-3.5 shrink-0"
                  />
                  <span className="max-w-[175px] truncate">
                    {currentModelObj
                      ? `${currentModelObj.displayName}`
                      : '未配置模型 · 点击接入'}
                  </span>
                  {showModelMenu ? (
                    <ChevronUp className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  )}
                </button>

                {showModelMenu && (() => {
                  const inspectedModel =
                    models.find((m) => m.id === inspectedModelId) || currentModelObj || models[0] || null;
                  const inspectedLimits = inspectedModel
                    ? inferModelContextLimits(inspectedModel.modelId, inspectedModel.vendorId)
                    : { contextWindow: 128000, maxOutputTokens: 32768 };
                  const inspectedWindow =
                    inspectedModel?.contextWindow && inspectedModel.contextWindow >= 2048
                      ? inspectedModel.contextWindow
                      : inspectedLimits.contextWindow;
                  const inspectedMaxOut =
                    typeof inspectedModel?.maxOutputTokens === 'number'
                      ? inspectedModel.maxOutputTokens
                      : inspectedLimits.maxOutputTokens;
                  const intensityLabelMap: Record<ThinkingIntensity, string> = {
                    off: '关闭',
                    low: '低',
                    high: '高',
                    max: '极致',
                  };
                  const intensityOptions: Array<{ value: ThinkingIntensity; label: string; hint: string }> = [
                    { value: 'off', label: '关闭', hint: '直出结果' },
                    { value: 'low', label: '低', hint: '简洁推理' },
                    { value: 'high', label: '高', hint: '深度推理' },
                    { value: 'max', label: '极致', hint: '全面推演' },
                  ];
                  const windowOptions = QUICK_CONTEXT_WINDOW_OPTIONS.some(
                    (o) => o.value === inspectedWindow
                  )
                    ? QUICK_CONTEXT_WINDOW_OPTIONS
                    : [
                        ...QUICK_CONTEXT_WINDOW_OPTIONS,
                        { value: inspectedWindow, label: formatWindowLabel(inspectedWindow) },
                      ].sort((a, b) => a.value - b.value);

                  let hostLabel = '';
                  if (inspectedModel?.baseUrl) {
                    try {
                      hostLabel = new URL(inspectedModel.baseUrl).host;
                    } catch {
                      hostLabel = inspectedModel.baseUrl;
                    }
                  }

                  return (
                    <>
                      <div
                        className="fixed inset-0 z-20"
                        onClick={() => {
                          setShowModelMenu(false);
                          setModelSubMenu(null);
                        }}
                      />

                      <div className="animate-popover-in absolute bottom-full right-0 mb-2.5 flex items-end gap-2 z-30 select-none">
                        {/* Level 1: Real Configured Models List */}
                        <div
                          className="w-[276px] rounded-[14px] bg-[var(--surface-popover)] border border-white/[0.08] overflow-hidden"
                          style={{ boxShadow: 'var(--shadow-popover)' }}
                        >
                          <div className="max-h-[320px] overflow-y-auto p-1.5 space-y-0.5">
                            {models.length === 0 ? (
                              <div className="px-3 py-5 text-center space-y-2">
                                <div className="text-[12.5px] text-[var(--text-secondary)]">
                                  尚未接入真实模型
                                </div>
                                <p className="text-[11.5px] text-[var(--text-muted)] leading-relaxed">
                                  请点击下方添加 API Key，或探测本机运行的 Ollama / LM Studio。
                                </p>
                              </div>
                            ) : (
                              models.map((m) => {
                                const key = `custom:${m.id}`;
                                const active = key === selectedModel || m.id === selectedModel;
                                const isInspected = inspectedModel?.id === m.id;
                                const family = inferModelFamily(m.vendorId, m.modelId);
                                const sourceTag =
                                  m.source === 'ollama' || m.source === 'lmstudio'
                                    ? '本地'
                                    : m.source === 'env'
                                    ? 'Env'
                                    : undefined;
                                return (
                                  <button
                                    key={m.id}
                                    type="button"
                                    onMouseEnter={() => {
                                      setInspectedModelId(m.id);
                                      setModelSubMenu(null);
                                    }}
                                    onClick={() => {
                                      onSelectModel(key);
                                      setInspectedModelId(m.id);
                                      setShowModelMenu(false);
                                      setModelSubMenu(null);
                                      onShowToast(`已切换模型：${m.displayName}`);
                                    }}
                                    className={`w-full h-9 px-2.5 rounded-lg flex items-center justify-between gap-2 text-left transition-colors ${
                                      active
                                        ? 'bg-[var(--surface-selected)] text-[var(--text-primary)]'
                                        : isInspected
                                        ? 'bg-white/[0.06] text-[var(--text-primary)]'
                                        : 'text-[var(--text-primary)]/90 hover:bg-white/[0.05]'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2 min-w-0 flex-1">
                                      <ModelFamilyIcon
                                        family={family}
                                        className="w-4 h-4 text-[var(--text-secondary)] shrink-0"
                                      />
                                      <span className="text-[13px] truncate">{m.displayName}</span>
                                      {sourceTag && (
                                        <span className="px-1.5 py-[1px] rounded-md bg-[var(--accent-mint-soft)] text-[10px] text-[var(--accent-mint)] shrink-0">
                                          {sourceTag}
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <span className="text-[10.5px] font-mono text-[var(--text-muted)] tabular-nums">
                                        {formatWindowLabel(
                                          m.contextWindow ||
                                            inferModelContextLimits(m.modelId, m.vendorId).contextWindow
                                        )}
                                      </span>
                                      <span className="w-4 flex items-center justify-center">
                                        {active && (
                                          <Check className="w-3.5 h-3.5 text-[var(--accent-mint)] stroke-[2.4]" />
                                        )}
                                      </span>
                                    </div>
                                  </button>
                                );
                              })
                            )}
                          </div>

                          <div className="border-t border-[var(--border-hairline)] p-1.5 space-y-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                setShowModelMenu(false);
                                setModelSubMenu(null);
                                onDetectLocalModels();
                              }}
                              className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.05] transition-colors"
                            >
                              <Radar className="w-3.5 h-3.5" />
                              <span>探测本机 Ollama / 环境变量</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setShowModelMenu(false);
                                setModelSubMenu(null);
                                onOpenSettings();
                              }}
                              className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.05] transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>{t(language, 'configCustomModels')}</span>
                            </button>
                          </div>
                        </div>

                        {/* Level 2: Right Cascading Model Inspector Card (Thinking Intensity + Context Window) */}
                        {inspectedModel && (
                          <div
                            className="relative w-[264px] rounded-[14px] bg-[var(--surface-popover)] border border-white/[0.08] p-3.5 space-y-3"
                            style={{ boxShadow: 'var(--shadow-popover)' }}
                          >
                            {/* Level 3: Floating Submenu (pops to the left of detail card so it never clips off-screen) */}
                            {modelSubMenu === 'thinking' && (
                              <div
                                className="animate-popover-in absolute right-full bottom-10 mr-2 w-[176px] rounded-[12px] bg-[#1e1e21] border border-white/[0.1] p-1.5 z-40"
                                style={{ boxShadow: 'var(--shadow-popover)' }}
                              >
                                <div className="px-2.5 py-1.5 text-[11.5px] text-[var(--text-muted)]">
                                  思考强度
                                </div>
                                <div className="space-y-0.5">
                                  {intensityOptions.map((opt) => {
                                    const active = thinkingIntensity === opt.value;
                                    return (
                                      <button
                                        key={opt.value}
                                        type="button"
                                        onClick={() => {
                                          onChangeThinkingIntensity(opt.value);
                                          setModelSubMenu(null);
                                        }}
                                        className={`w-full h-8 px-2.5 rounded-lg flex items-center justify-between text-left transition-colors ${
                                          active
                                            ? 'bg-white/[0.09] text-[var(--text-primary)]'
                                            : 'text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-[var(--text-primary)]'
                                        }`}
                                      >
                                        <span className="text-[13px]">{opt.label}</span>
                                        <span className="flex items-center gap-1.5">
                                          <span className="text-[10.5px] text-[var(--text-muted)]">
                                            {opt.hint}
                                          </span>
                                          {active && (
                                            <Check className="w-3.5 h-3.5 text-[var(--accent-mint)] stroke-[2.4]" />
                                          )}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {modelSubMenu === 'window' && (
                              <div
                                className="animate-popover-in absolute right-full bottom-1.5 mr-2 w-[164px] rounded-[12px] bg-[#1e1e21] border border-white/[0.1] p-1.5 z-40"
                                style={{ boxShadow: 'var(--shadow-popover)' }}
                              >
                                <div className="px-2.5 py-1.5 text-[11.5px] text-[var(--text-muted)]">
                                  上下文窗口
                                </div>
                                <div className="space-y-0.5">
                                  {windowOptions.map((opt) => {
                                    const active = inspectedWindow === opt.value;
                                    return (
                                      <button
                                        key={opt.value}
                                        type="button"
                                        onClick={async () => {
                                          await onUpdateModelContextWindow(inspectedModel, opt.value);
                                          setModelSubMenu(null);
                                        }}
                                        className={`w-full h-8 px-2.5 rounded-lg flex items-center justify-between text-left font-mono transition-colors ${
                                          active
                                            ? 'bg-white/[0.09] text-[var(--text-primary)]'
                                            : 'text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-[var(--text-primary)]'
                                        }`}
                                      >
                                        <span className="text-[13px]">{opt.label}</span>
                                        {active && (
                                          <Check className="w-3.5 h-3.5 text-[var(--accent-mint)] stroke-[2.4]" />
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {/* Model Title & Real Metadata */}
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="text-[14px] font-semibold text-[var(--text-primary)] truncate">
                                  {inspectedModel.displayName}
                                </span>
                                <span className="px-1.5 py-[1px] rounded bg-[var(--accent-mint-soft)] text-[10.5px] text-[var(--accent-mint)] shrink-0">
                                  {inspectedModel.vendorName}
                                </span>
                              </div>
                              <p className="text-[11.5px] text-[var(--text-muted)] mt-1.5 leading-relaxed break-all">
                                模型 ID：<span className="font-mono text-[var(--text-secondary)]">{inspectedModel.modelId}</span>
                                {hostLabel ? ` · 端点 ${hostLabel}` : ''}
                              </p>
                            </div>

                            <div className="border-t border-[var(--border-hairline)] pt-2.5 space-y-1 text-[12.5px]">
                              <div className="px-2 py-1 flex items-center justify-between">
                                <span className="text-[var(--text-secondary)]">单次最大输出</span>
                                <span className="font-mono text-[12px] text-[var(--text-primary)] tabular-nums">
                                  {inspectedMaxOut === 0
                                    ? '接口默认'
                                    : formatWindowLabel(inspectedMaxOut)}
                                </span>
                              </div>

                              <div className="px-2 py-1 flex items-center justify-between">
                                <span className="text-[var(--text-secondary)]">接口连通状态</span>
                                {inspectedModel.lastTestOk === true ? (
                                  <span className="text-[12px] text-[var(--accent-mint)] tabular-nums">
                                    已连通
                                    {inspectedModel.lastTestLatencyMs
                                      ? ` (${inspectedModel.lastTestLatencyMs}ms)`
                                      : ''}
                                  </span>
                                ) : inspectedModel.lastTestOk === false ? (
                                  <span
                                    title={inspectedModel.lastTestMessage || '上次测试失败'}
                                    className="text-[12px] text-[var(--accent-danger)]"
                                  >
                                    连通异常
                                  </span>
                                ) : (
                                  <span className="text-[12px] text-[var(--text-muted)]">
                                    未测试
                                  </span>
                                )}
                              </div>

                              <button
                                type="button"
                                onMouseEnter={() => setModelSubMenu('thinking')}
                                onClick={() =>
                                  setModelSubMenu((cur) => (cur === 'thinking' ? null : 'thinking'))
                                }
                                className={`w-full px-2 py-1.5 rounded-lg flex items-center justify-between transition-colors ${
                                  modelSubMenu === 'thinking'
                                    ? 'bg-white/[0.08] text-[var(--text-primary)]'
                                    : 'text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-[var(--text-primary)]'
                                }`}
                              >
                                <span>思考强度</span>
                                <span className="inline-flex items-center gap-1 text-[12.5px] text-[var(--text-primary)]">
                                  <span>{intensityLabelMap[thinkingIntensity]}</span>
                                  <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                                </span>
                              </button>

                              <button
                                type="button"
                                onMouseEnter={() => setModelSubMenu('window')}
                                onClick={() =>
                                  setModelSubMenu((cur) => (cur === 'window' ? null : 'window'))
                                }
                                className={`w-full px-2 py-1.5 rounded-lg flex items-center justify-between transition-colors ${
                                  modelSubMenu === 'window'
                                    ? 'bg-white/[0.08] text-[var(--text-primary)]'
                                    : 'text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-[var(--text-primary)]'
                                }`}
                              >
                                <span>上下文窗口</span>
                                <span className="inline-flex items-center gap-1 text-[12.5px] font-mono text-[var(--text-primary)] tabular-nums">
                                  <span>{formatWindowLabel(inspectedWindow)}</span>
                                  <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                                </span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  );
                })()}
              </div>

              {/* Voice Input */}
              <button
                type="button"
                onClick={toggleVoiceInput}
                title={listening ? '停止语音输入' : '语音输入'}
                className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors active:scale-[0.95] ${
                  listening
                    ? 'bg-red-500/20 text-red-400 animate-pulse'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06]'
                }`}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              {/* Primary white circle Send / Stop */}
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!isStreaming && !text.trim() && contextFiles.length === 0}
                title={
                  isStreaming
                    ? '停止生成'
                    : sendOnEnter
                    ? '发送 (Enter)'
                    : '发送 (Ctrl+Enter)'
                }
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-transform transition-opacity active:scale-[0.94] ml-0.5 ${
                  isStreaming || text.trim() || contextFiles.length > 0
                    ? 'bg-[#f4f4f5] text-[#111112] hover:bg-white cursor-pointer'
                    : 'bg-white/[0.12] text-[var(--text-muted)] cursor-not-allowed'
                }`}
              >
                {isStreaming ? (
                  <Square className="w-3 h-3 fill-current" />
                ) : (
                  <Send className="w-3.5 h-3.5 -rotate-45 translate-x-[0.5px] -translate-y-[0.5px] fill-current" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Status Bar directly under Composer: Left [本地 + 工作区目录] | Right [上下文斜纹进度条 + %] */}
        <div className="mt-2 px-1 flex items-center justify-between gap-4 text-[12px] text-[var(--text-secondary)] select-none">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (workspaceDir) {
                  bridge.openLocalPath(workspaceDir);
                } else {
                  bridge.openDataDir();
                }
              }}
              title="当前为本地桌面执行环境（点击在资源管理器中打开目录）"
              className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06] transition-colors shrink-0 active:scale-[0.97]"
            >
              <Monitor className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              <span>本地</span>
            </button>

            {/* WorkBuddy Project Picker Popover */}
            <div className="relative min-w-0">
              <button
                type="button"
                onClick={() => {
                  setShowProjectMenu((v) => !v);
                  setShowContextMenu(false);
                  setShowModelMenu(false);
                  setShowPermMenu(false);
                  setShowPlusMenu(false);
                  setPlusSubMenu(null);
                }}
                title={
                  workspaceDir
                    ? `当前项目：${workspaceDir}${
                        activeGroupExtraFolderCount > 0 && activeGroup
                          ? `\n分组「${activeGroup.name}」共关联 ${activeGroup.folders.length} 个本地目录`
                          : ''
                      }（点击切换项目或无项目模式）`
                    : '当前处于「无项目」模式（点击选择本地项目文件夹）'
                }
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md transition-colors min-w-0 max-w-[260px] active:scale-[0.97] ${
                  showProjectMenu
                    ? 'bg-[var(--surface-selected)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06]'
                }`}
              >
                {workspaceDir ? (
                  <Folder className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                ) : (
                  <FolderOffIcon className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                )}
                <span className="truncate text-[12px]">{workspaceDisplayName}</span>
                {activeGroupExtraFolderCount > 0 && (
                  <span className="text-[10.5px] font-mono text-[var(--accent-mint)] shrink-0">
                    +{activeGroupExtraFolderCount}
                  </span>
                )}
                <ChevronDown
                  className={`w-3 h-3 text-[var(--text-muted)] shrink-0 transition-transform duration-150 ${
                    showProjectMenu ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {showProjectMenu && (
                <>
                  <div
                    className="fixed inset-0 z-20"
                    onClick={() => setShowProjectMenu(false)}
                  />
                  <div
                    className="animate-popover-in absolute bottom-full left-0 mb-2 w-[280px] rounded-[14px] bg-[var(--surface-popover)] border border-white/[0.1] overflow-hidden z-30 select-none"
                    style={{ boxShadow: 'var(--shadow-popover)' }}
                  >
                    {/* Top Search Input */}
                    <div className="px-3 py-2.5 border-b border-[var(--border-hairline)] flex items-center gap-2">
                      <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                      <input
                        ref={projectSearchRef}
                        type="text"
                        value={projectSearch}
                        onChange={(e) => {
                          setProjectSearch(e.target.value);
                          setProjectHighlightIdx(0);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            setShowProjectMenu(false);
                          } else if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            if (filteredProjects.length > 0) {
                              setProjectHighlightIdx((i) => (i + 1) % filteredProjects.length);
                            }
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            if (filteredProjects.length > 0) {
                              setProjectHighlightIdx((i) =>
                                i <= 0 ? filteredProjects.length - 1 : i - 1
                              );
                            }
                          } else if (e.key === 'Enter') {
                            if (
                              projectHighlightIdx >= 0 &&
                              projectHighlightIdx < filteredProjects.length
                            ) {
                              e.preventDefault();
                              handleSelectProject(filteredProjects[projectHighlightIdx]);
                            }
                          }
                        }}
                        placeholder={language === 'en-US' ? 'Search Projects' : '搜索项目'}
                        className="w-full bg-transparent text-[13px] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none"
                      />
                      {projectSearch && (
                        <button
                          type="button"
                          onClick={() => {
                            setProjectSearch('');
                            setProjectHighlightIdx(-1);
                            projectSearchRef.current?.focus();
                          }}
                          className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    {/* Recent Projects Scrollable List */}
                    <div className="max-h-[256px] overflow-y-auto p-1.5 space-y-0.5">
                      {filteredProjects.length === 0 ? (
                        <div className="px-3 py-5 text-center text-[12px] text-[var(--text-muted)]">
                          {allRecentProjects.length === 0
                            ? language === 'en-US'
                              ? 'No recent projects'
                              : '暂无最近打开的项目'
                            : language === 'en-US'
                            ? 'No matching projects'
                            : '未找到匹配项目'}
                        </div>
                      ) : (
                        filteredProjects.map((projPath, idx) => {
                          const baseName = getPathBaseName(projPath);
                          const isDup = duplicateBaseNames.has(baseName.toLowerCase());
                          const parentName = isDup ? getPathParentName(projPath) : '';
                          const linkedGroupName = folderToGroupName.get(normalizePathKey(projPath));
                          const showGroupBadge =
                            Boolean(linkedGroupName) &&
                            linkedGroupName!.toLowerCase() !== baseName.toLowerCase();
                          const isActive =
                            activeWorkspaceKey !== '' &&
                            normalizePathKey(projPath) === activeWorkspaceKey;
                          const isHighlighted = idx === projectHighlightIdx;

                          return (
                            <div
                              key={projPath}
                              title={
                                linkedGroupName
                                  ? `${projPath}\n关联分组：${linkedGroupName}`
                                  : projPath
                              }
                              onMouseEnter={() => setProjectHighlightIdx(idx)}
                              onClick={() => handleSelectProject(projPath)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleSelectProject(projPath);
                                }
                              }}
                              className={`group w-full h-9 px-2.5 rounded-lg flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                                isHighlighted
                                  ? 'bg-white/[0.08] text-[var(--text-primary)]'
                                  : isActive
                                  ? 'bg-white/[0.05] text-[var(--text-primary)]'
                                  : 'text-[var(--text-primary)]/90 hover:bg-white/[0.07]'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                <Folder className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                                <span className="truncate text-[13px] font-medium">
                                  {baseName}
                                </span>
                                {parentName && (
                                  <span className="truncate text-[11px] text-[var(--text-muted)] shrink-0 max-w-[74px]">
                                    {parentName}
                                  </span>
                                )}
                                {showGroupBadge && (
                                  <span className="truncate px-1.5 py-[1px] rounded bg-white/[0.06] text-[10px] text-[var(--text-muted)] shrink-0 max-w-[68px]">
                                    {linkedGroupName}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {onRemoveRecentProject && (
                                  <button
                                    type="button"
                                    title="从最近项目移除"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onRemoveRecentProject(projPath);
                                    }}
                                    className="w-5 h-5 rounded flex items-center justify-center opacity-0 group-hover:opacity-100 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.1] transition-opacity"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                )}
                                {isActive && (
                                  <Check className="w-4 h-4 text-[var(--text-primary)] stroke-[2.2] shrink-0" />
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* New / Open Project Action */}
                    <div className="p-1.5 border-t border-[var(--border-hairline)]">
                      <button
                        type="button"
                        onClick={handleOpenNewProject}
                        className="w-full h-9 px-2.5 rounded-lg flex items-center gap-2.5 text-[13px] font-medium text-[var(--text-primary)] hover:bg-white/[0.08] transition-colors active:scale-[0.98]"
                      >
                        <FolderPlus className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                        <span>{language === 'en-US' ? 'New Project' : '打开 / 新建项目'}</span>
                      </button>
                    </div>

                    {/* No Project Action */}
                    <div className="p-1.5 border-t border-[var(--border-hairline)]">
                      <button
                        type="button"
                        onClick={() => handleSelectProject('')}
                        className={`w-full h-9 px-2.5 rounded-lg flex items-center justify-between gap-2 text-[13px] font-medium transition-colors active:scale-[0.98] ${
                          !workspaceDir
                            ? 'bg-white/[0.05] text-[var(--text-primary)]'
                            : 'text-[var(--text-primary)]/90 hover:bg-white/[0.08]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <FolderOffIcon className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                          <span>{language === 'en-US' ? 'No Project' : '无项目'}</span>
                        </span>
                        {!workspaceDir && (
                          <Check className="w-4 h-4 text-[var(--text-primary)] stroke-[2.2] shrink-0" />
                        )}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Right: Striped Context Usage Bar + Percentage + Interactive Popover */}
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowContextMenu((v) => !v);
                setShowProjectMenu(false);
                setShowModelMenu(false);
                setShowPermMenu(false);
                setShowPlusMenu(false);
                setPlusSubMenu(null);
              }}
              title={`上下文占用 ${ctxStats.usagePct}% (${formatTokenShort(ctxStats.totalInputTokens)} / ${formatTokenShort(ctxStats.inputBudget)} Tokens)，点击查看明细与压缩`}
              className={`h-6 px-1.5 rounded-md flex items-center gap-2 text-[11.5px] font-mono tabular-nums transition-colors active:scale-[0.97] ${
                showContextMenu
                  ? 'bg-[var(--surface-selected)] text-[var(--text-primary)]'
                  : ctxStats.usagePct >= 82
                  ? 'text-[#f87171] hover:bg-red-500/10'
                  : ctxStats.usagePct >= 60
                  ? 'text-[#fbbf24] hover:bg-white/[0.05]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)] hover:bg-white/[0.05]'
              }`}
            >
              <span
                className="relative w-14 h-[7px] rounded-[2px] overflow-hidden border border-white/[0.08]"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(-55deg, rgba(255,255,255,0.16) 0px, rgba(255,255,255,0.16) 1.5px, transparent 1.5px, transparent 4px)',
                  backgroundColor: 'rgba(255,255,255,0.03)',
                }}
              >
                <span
                  className="block h-full transition-all duration-300"
                  style={{
                    width: `${Math.min(100, Math.max(ctxStats.totalInputTokens > 0 ? 4 : 0, ctxStats.usagePct))}%`,
                    backgroundColor: barColor,
                  }}
                />
              </span>
              <span>{ctxStats.usagePct}%</span>
            </button>

            {showContextMenu && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setShowContextMenu(false)}
                />
                <div
                  className="animate-popover-in absolute bottom-full right-0 mb-2 w-[332px] rounded-[14px] bg-[var(--surface-popover)] border border-white/[0.09] overflow-hidden z-30 select-none"
                  style={{ boxShadow: 'var(--shadow-popover)' }}
                >
                  <div className="px-4 py-3 border-b border-[var(--border-hairline)]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
                        上下文窗口与 Token 预算
                      </span>
                      <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                        {formatWindowLabel(ctxStats.contextWindow)} 窗口
                      </span>
                    </div>

                    <div className="mt-2.5 h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.max(2, ctxStats.usagePct)}%`,
                          backgroundColor: barColor,
                        }}
                      />
                    </div>

                    <div className="mt-2 flex items-center justify-between text-[11.5px] tabular-nums">
                      <span className="text-[var(--text-secondary)]">
                        下轮输入约{' '}
                        <span className="text-[var(--text-primary)] font-mono font-medium">
                          {ctxStats.totalInputTokens.toLocaleString()}
                        </span>{' '}
                        / {ctxStats.inputBudget.toLocaleString()}
                      </span>
                      <span
                        className={`font-mono font-medium ${
                          ctxStats.usagePct >= 82
                            ? 'text-[#f87171]'
                            : ctxStats.usagePct >= 60
                            ? 'text-[#fbbf24]'
                            : 'text-[var(--accent-mint)]'
                        }`}
                      >
                        {ctxStats.usagePct}%
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-muted)] flex items-center justify-between">
                      <span>已预留单次输出 max_tokens</span>
                      <span className="font-mono tabular-nums">
                        {ctxStats.maxOutputTokens.toLocaleString()} tok
                      </span>
                    </div>
                  </div>

                  <div className="px-4 py-2.5 space-y-1.5 text-[11.5px] border-b border-[var(--border-hairline)]">
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-muted)]">系统指令 / 记忆 / 工具定义</span>
                      <span className="font-mono text-[var(--text-secondary)] tabular-nums">
                        {ctxStats.systemTokens.toLocaleString()}
                      </span>
                    </div>
                    {ctxStats.hasSummary && (
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--accent-mint)]">
                          早期压缩摘要（已折叠 {ctxStats.compactedCount} 条）
                        </span>
                        <span className="font-mono text-[var(--accent-mint)] tabular-nums">
                          {ctxStats.summaryTokens.toLocaleString()}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-muted)]">
                        活跃历史对话（{ctxStats.activeHistoryCount} 条，不含思考过程）
                      </span>
                      <span className="font-mono text-[var(--text-secondary)] tabular-nums">
                        {ctxStats.historyTokens.toLocaleString()}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-muted)]">当前草稿 & 挂载文件</span>
                      <span className="font-mono text-[var(--text-secondary)] tabular-nums">
                        {(ctxStats.draftTokens + ctxStats.filesTokens).toLocaleString()}
                      </span>
                    </div>
                  </div>

                  <div className="px-4 py-2 text-[11px] text-[var(--text-muted)] bg-white/[0.015] border-b border-[var(--border-hairline)] space-y-1">
                    <div className="flex items-center justify-between">
                      <span>
                        {ctxStats.calibratedFromApi
                          ? '已由上轮 API 实测 prompt_tokens 校准'
                          : '本会话累计计费消耗'}
                      </span>
                      <span className="font-mono text-[var(--text-secondary)] tabular-nums">
                        {ctxStats.calibratedFromApi
                          ? `${ctxStats.lastApiPromptTokens.toLocaleString()} in`
                          : `${ctxStats.sessionTotalTokens.toLocaleString()} tok`}
                      </span>
                    </div>
                    {ctxStats.calibratedFromApi && ctxStats.sessionTotalTokens > 0 && (
                      <div className="flex items-center justify-between">
                        <span>本会话累计总消耗</span>
                        <span className="font-mono text-[var(--text-secondary)] tabular-nums">
                          {ctxStats.sessionTotalTokens.toLocaleString()} tok
                        </span>
                      </div>
                    )}
                    <div className="text-[10.5px] opacity-80">
                      超 82% 时后端自动触发摘要压缩与窗口保护，避免超长报错。
                    </div>
                  </div>

                  <div className="p-2 flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!ctxStats.canCompact || compacting || isStreaming}
                      onClick={handleManualCompact}
                      className="flex-1 h-8 px-2.5 rounded-lg bg-[var(--surface-input)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-primary)] flex items-center justify-center gap-1.5 transition-colors active:scale-[0.97] disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {compacting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-mint)]" />
                      ) : (
                        <Minimize2 className="w-3.5 h-3.5 text-[var(--accent-mint)]" />
                      )}
                      <span>{compacting ? '压缩中...' : '压缩早期上下文'}</span>
                    </button>

                    {ctxStats.hasSummary && (
                      <button
                        type="button"
                        onClick={async () => {
                          await onClearContextSummary();
                          setShowContextMenu(false);
                        }}
                        title="清除压缩摘要并恢复完整历史发送"
                        className="h-8 px-2.5 rounded-lg bg-[var(--surface-input)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1 transition-colors active:scale-[0.97]"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>还原</span>
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
