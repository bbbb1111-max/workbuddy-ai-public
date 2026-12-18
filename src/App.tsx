import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, ServerOff } from 'lucide-react';
import type {
  AgentMode,
  AppNotification,
  AppSettings,
  ArtifactItem,
  AssistantPersona,
  ContextFile,
  CustomModelEntry,
  KnowledgeDocument,
  McpServerConfig,
  McpServerRuntimeStatus,
  MemoryItem,
  Message,
  NavTab,
  PermissionMode,
  ScheduledJob,
  SettingsTab,
  SkillCommand,
  SkillDefinition,
  TaskGroup,
  TaskItem,
  ThemeMode,
  ThinkingIntensity,
  UsageSummary,
} from './types';
import {
  DEFAULT_PREFERENCES,
  DEFAULT_SETTINGS,
  EMPTY_USAGE,
  FONT_SIZE_MAP,
} from './data/defaults';
import { bridge, type BackendStreamEvent } from './services/bridge';
import { formatWindowLabel } from './utils/tokens';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { ChatWorkspace } from './components/ChatWorkspace';

const ArtifactPanel = lazy(() =>
  import('./components/ArtifactPanel').then((m) => ({ default: m.ArtifactPanel }))
);
const SecondaryViews = lazy(() =>
  import('./components/SecondaryViews').then((m) => ({ default: m.SecondaryViews }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const SearchModal = lazy(() =>
  import('./components/SearchModal').then((m) => ({ default: m.SearchModal }))
);
const LinkPreviewModal = lazy(() =>
  import('./components/LinkPreviewModal').then((m) => ({ default: m.LinkPreviewModal }))
);
const GroupModal = lazy(() =>
  import('./components/GroupModal').then((m) => ({ default: m.GroupModal }))
);

interface ActiveStreamMeta {
  requestId: string;
  taskId: string;
  curUserMsgId: string;
  curAssistantMsgId: string;
  startedAt: number;
}

const FALLBACK_EMPTY_TASK: TaskItem = {
  id: 'offline-draft',
  title: '新对话任务',
  groupId: null,
  status: 'idle',
  updatedAt: Date.now(),
  messages: [],
  artifacts: [],
};

export default function App() {
  const [backendOnline, setBackendOnline] = useState(true);
  const [bootLoading, setBootLoading] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [groups, setGroups] = useState<TaskGroup[]>([]);
  const [activeTaskId, setActiveTaskId] = useState<string>('');
  const [models, setModels] = useState<CustomModelEntry[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [assistants, setAssistants] = useState<AssistantPersona[]>([]);
  const [skills, setSkills] = useState<SkillDefinition[]>([]);
  const [mcpServers, setMcpServers] = useState<McpServerConfig[]>([]);
  const [mcpStatuses, setMcpStatuses] = useState<McpServerRuntimeStatus[]>([]);
  const [knowledgeDocs, setKnowledgeDocs] = useState<KnowledgeDocument[]>([]);
  const [scheduledJobs, setScheduledJobs] = useState<ScheduledJob[]>([]);
  const [usage, setUsage] = useState<UsageSummary>(EMPTY_USAGE);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeNav, setActiveNav] = useState<NavTab>('chat');
  const [artifactOpen, setArtifactOpen] = useState(false);
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab>('general');
  const [searchOpen, setSearchOpen] = useState(false);
  const [groupModalState, setGroupModalState] = useState<{
    mode: 'create' | 'edit';
    group?: TaskGroup | null;
    assignTaskId?: string;
  } | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [externalFileToAttach, setExternalFileToAttach] = useState<ContextFile | null>(null);
  const [previewLinkUrl, setPreviewLinkUrl] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  const toastTimerRef = useRef<number | null>(null);
  const activeStreamsRef = useRef<Map<string, ActiveStreamMeta>>(new Map());
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const activeTaskIdRef = useRef(activeTaskId);
  activeTaskIdRef.current = activeTaskId;
  const modelsRef = useRef(models);
  modelsRef.current = models;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const groupsRef = useRef(groups);
  groupsRef.current = groups;
  const jobsRef = useRef(scheduledJobs);
  jobsRef.current = scheduledJobs;
  const skillsRef = useRef(skills);
  skillsRef.current = skills;

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
    }, 2800);
  }, []);

  const pushNotification = useCallback((title: string, body: string, taskId?: string) => {
    setNotifications((prev) => [
      {
        id: `ntf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        title,
        body,
        taskId,
        read: false,
        createdAt: Date.now(),
      },
      ...prev.slice(0, 29),
    ]);
  }, []);

  const openSettingsTab = useCallback((tab: SettingsTab = 'general') => {
    setSettingsInitialTab(tab);
    setSettingsOpen(true);
  }, []);

  const persistSettings = useCallback((next: AppSettings) => {
    setSettings(next);
    bridge
      .saveSettingsPatch({
        selectedModel: next.selectedModel,
        auxiliaryModelId: next.auxiliaryModelId,
        permissionMode: next.permissionMode,
        agentMode: next.agentMode,
        workspaceDir: next.workspaceDir,
        recentProjects: next.recentProjects,
        activeConnectors: next.activeConnectors,
        userName: next.userName,
        preferences: next.preferences,
      })
      .catch(() => {});
  }, []);

  // Hydrate all real state from embedded SQLite HTTP/SSE backend
  const hydrateFromBackend = useCallback(async (preserveActiveId = false) => {
    setBootLoading(true);
    setBootError(null);
    try {
      const [boot, sys] = await Promise.all([
        bridge.bootstrap(),
        bridge.getSystemStatus(),
      ]);

      const rawKv = (boot.settings || {}) as Record<string, unknown>;
      const rawPrefs =
        rawKv.preferences && typeof rawKv.preferences === 'object'
          ? (rawKv.preferences as Partial<AppSettings['preferences']>)
          : {};

      const loadedModels = Array.isArray(boot.models) ? boot.models : [];
      let selectedModel = typeof rawKv.selectedModel === 'string' ? rawKv.selectedModel : '';
      const hasSelected =
        selectedModel &&
        loadedModels.some((m) => `custom:${m.id}` === selectedModel || m.id === selectedModel);
      if (!hasSelected) {
        selectedModel = loadedModels.length > 0 ? `custom:${loadedModels[0].id}` : '';
        if (selectedModel) {
          bridge.saveSettingsPatch({ selectedModel }).catch(() => {});
        }
      }

      const rawAuxId = typeof rawKv.auxiliaryModelId === 'string' ? rawKv.auxiliaryModelId : 'auto';
      const validAuxId =
        rawAuxId === 'auto' ||
        loadedModels.some((m) => `custom:${m.id}` === rawAuxId || m.id === rawAuxId)
          ? rawAuxId
          : 'auto';

      const normalizedIntensity: ThinkingIntensity =
        rawPrefs.thinkingIntensity === 'off' ||
        rawPrefs.thinkingIntensity === 'low' ||
        rawPrefs.thinkingIntensity === 'high' ||
        rawPrefs.thinkingIntensity === 'max'
          ? rawPrefs.thinkingIntensity
          : rawPrefs.deepThinkingEnabled === false
          ? 'off'
          : 'high';

      const savedWs =
        typeof rawKv.workspaceDir === 'string'
          ? rawKv.workspaceDir.trim().replace(/[/\\]+$/, '') || rawKv.workspaceDir.trim()
          : '';
      const rawRecent = Array.isArray(rawKv.recentProjects)
        ? (rawKv.recentProjects as unknown[]).filter(
            (x): x is string => typeof x === 'string' && x.trim().length > 0
          )
        : [];
      const seenProjects = new Set<string>();
      const hydratedRecentProjects: string[] = [];
      const pushProject = (p: string) => {
        const cleaned = p.trim().replace(/[/\\]+$/, '') || p.trim();
        if (!cleaned) return;
        const key = cleaned.toLowerCase();
        if (seenProjects.has(key)) return;
        seenProjects.add(key);
        hydratedRecentProjects.push(cleaned);
      };
      if (savedWs) pushProject(savedWs);
      for (const g of boot.groups || []) {
        if (g.primaryFolder) pushProject(g.primaryFolder);
        for (const f of g.folders || []) pushProject(f);
      }
      for (const p of rawRecent) pushProject(p);

      const mergedSettings: AppSettings = {
        selectedModel,
        auxiliaryModelId: validAuxId,
        permissionMode:
          rawKv.permissionMode === 'readonly' ||
          rawKv.permissionMode === 'ask' ||
          rawKv.permissionMode === 'full'
            ? rawKv.permissionMode
            : DEFAULT_SETTINGS.permissionMode,
        agentMode:
          rawKv.agentMode === 'plan' || rawKv.agentMode === 'goal'
            ? rawKv.agentMode
            : DEFAULT_SETTINGS.agentMode,
        workspaceDir: savedWs,
        recentProjects: hydratedRecentProjects.slice(0, 20),
        activeConnectors: Array.isArray(rawKv.activeConnectors)
          ? (rawKv.activeConnectors as string[]).map((c) =>
              c === 'terminal-plan' ? 'terminal' : c
            )
          : DEFAULT_SETTINGS.activeConnectors,
        userName:
          typeof rawKv.userName === 'string' && rawKv.userName.trim()
            ? rawKv.userName
            : boot.username || sys.username || 'Local User',
        preferences: {
          ...DEFAULT_PREFERENCES,
          ...rawPrefs,
          thinkingIntensity: normalizedIntensity,
          deepThinkingEnabled: normalizedIntensity !== 'off',
          autoLaunch:
            sys.platform !== 'web'
              ? sys.openAtLogin
              : Boolean(rawPrefs.autoLaunch ?? DEFAULT_PREFERENCES.autoLaunch),
        },
      };

      let loadedTasks: TaskItem[] = (boot.tasks || []).map((t) => ({
        ...t,
        status: t.status === 'running' ? ('done' as const) : t.status,
      }));

      const nonArchivedLoaded = loadedTasks.filter((t) => !t.archived);
      if (nonArchivedLoaded.length === 0) {
        const fresh = await bridge.createTask('新对话任务', null);
        loadedTasks = [fresh, ...loadedTasks];
      }

      setBackendOnline(true);
      setGroups(boot.groups || []);
      setTasks(loadedTasks);
      setModels(loadedModels);
      setMemories(boot.memories || []);
      setAssistants(boot.assistants || []);
      setSkills(boot.skills || []);
      setMcpServers(boot.mcpServers || []);
      setMcpStatuses(boot.mcpStatuses || []);
      setKnowledgeDocs(boot.knowledgeDocs || []);
      setScheduledJobs(boot.scheduledJobs || []);
      setUsage(boot.usage || EMPTY_USAGE);
      setSettings(mergedSettings);

      const firstActive = loadedTasks.find((t) => !t.archived) || loadedTasks[0];
      const keepId =
        preserveActiveId &&
        activeTaskIdRef.current &&
        loadedTasks.some((t) => t.id === activeTaskIdRef.current && !t.archived)
          ? activeTaskIdRef.current
          : firstActive.id;
      setActiveTaskId(keepId);

      // Sync real OS power-save & proxy settings
      const p = mergedSettings.preferences;
      bridge.setPowerSave({ enabled: p.preventSleep, lockScreenMode: p.lockScreenMode });
      bridge.setProxy({ mode: p.networkProxy, customProxyUrl: p.customProxyUrl });
    } catch (err: unknown) {
      setBackendOnline(false);
      setBootError(err instanceof Error ? err.message : '无法连接本地 SQLite 后端服务');
    } finally {
      setBootLoading(false);
    }
  }, []);

  useEffect(() => {
    hydrateFromBackend(false);
  }, [hydrateFromBackend]);

  // Listen for files opened externally via OS file association / command line
  useEffect(() => {
    return bridge.onExternalFileOpen((file) => {
      setActiveNav('chat');
      setExternalFileToAttach({
        id: `ext-${Date.now()}`,
        name: file.name,
        path: file.path,
        size: file.size,
        content: file.content,
      });
      showToast(`已从外部挂载文件：${file.name}`);
      pushNotification('外部文件已载入上下文', file.name);
    });
  }, [pushNotification, showToast]);

  // Apply real-time font-size slider & light/dark theme to document root
  useEffect(() => {
    const prefs = settings.preferences || DEFAULT_PREFERENCES;
    const px = FONT_SIZE_MAP[prefs.fontSizeStep] || 14;
    document.documentElement.style.setProperty('--chat-font-size', `${px}px`);

    const prefersLight =
      prefs.theme === 'light' ||
      (prefs.theme === 'system' &&
        window.matchMedia('(prefers-color-scheme: light)').matches);
    document.documentElement.classList.toggle('theme-light', prefersLight);
  }, [settings.preferences]);

  // Periodically pull background scheduled-job updates from backend when idle
  useEffect(() => {
    if (!backendOnline) return;
    const hasEnabledJobs = scheduledJobs.some((j) => j.enabled);
    if (!hasEnabledJobs) return;
    const timer = window.setInterval(async () => {
      if (activeStreamsRef.current.size > 0) return;
      try {
        const boot = await bridge.bootstrap();
        const prevIds = new Set(tasksRef.current.map((t) => t.id));
        const newlyCreated = (boot.tasks || []).filter((t) => !prevIds.has(t.id));
        if (newlyCreated.length > 0) {
          setTasks(boot.tasks);
          setScheduledJobs(boot.scheduledJobs || []);
          setUsage(boot.usage || EMPTY_USAGE);
          for (const nt of newlyCreated) {
            pushNotification('后台定时任务已执行', nt.title, nt.id);
          }
        }
      } catch {
        // ignore transient poll failure
      }
    }, 30000);
    return () => window.clearInterval(timer);
  }, [backendOnline, scheduledJobs, pushNotification]);

  const handleNewTask = useCallback(
    async (groupId: string | null = null) => {
      if (!backendOnline) {
        showToast('本地后端离线，请先重连后端服务');
        return;
      }
      const targetGroup = groupId
        ? groupsRef.current.find((g) => g.id === groupId) || null
        : null;
      const inheritedWorkspace = targetGroup?.primaryFolder || '';

      // Reuse existing blank draft task in the same scope (ungrouped or exact same group)
      const existingEmpty = tasksRef.current.find(
        (t) =>
          !t.archived &&
          (t.groupId || null) === (groupId || null) &&
          !t.assistantId &&
          t.messages.length === 0 &&
          t.title === '新对话任务'
      );
      if (existingEmpty) {
        setActiveTaskId(existingEmpty.id);
        setActiveNav('chat');
        setSelectedArtifactId(null);
        setArtifactOpen(false);
        if (targetGroup && inheritedWorkspace !== settingsRef.current.workspaceDir) {
          persistSettings({ ...settingsRef.current, workspaceDir: inheritedWorkspace });
          bridge
            .listSkills(inheritedWorkspace)
            .then((res) => setSkills(res.skills || []))
            .catch(() => {});
        }
        return;
      }

      try {
        const created = await bridge.createTask('新对话任务', groupId, {
          workspaceDir: groupId ? inheritedWorkspace : settingsRef.current.workspaceDir,
        });
        setTasks((prev) => [created, ...prev]);
        if (groupId) {
          setGroups((prev) =>
            prev.map((g) => (g.id === groupId ? { ...g, collapsed: false } : g))
          );
          bridge.updateGroup(groupId, { collapsed: false }).catch(() => {});
          if (inheritedWorkspace !== settingsRef.current.workspaceDir) {
            persistSettings({ ...settingsRef.current, workspaceDir: inheritedWorkspace });
            bridge
              .listSkills(inheritedWorkspace)
              .then((res) => setSkills(res.skills || []))
              .catch(() => {});
          }
        }
        setActiveTaskId(created.id);
        setActiveNav('chat');
        setSelectedArtifactId(null);
        setArtifactOpen(false);
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : '新建任务失败');
      }
    },
    [backendOnline, persistSettings, showToast]
  );

  // Global desktop keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (mod && e.key === ',') {
        e.preventDefault();
        openSettingsTab('general');
      } else if (mod && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        handleNewTask(null);
      } else if (mod && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarOpen((v) => !v);
      } else if (e.key === 'Escape') {
        if (previewLinkUrl) setPreviewLinkUrl(null);
        else if (settingsOpen) setSettingsOpen(false);
        else if (searchOpen) setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNewTask, openSettingsTab, previewLinkUrl, settingsOpen, searchOpen]);

  // Live duration ticker for active SSE streams
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (activeStreamsRef.current.size === 0) return;
      const now = Date.now();
      setTasks((prev) =>
        prev.map((task) => {
          const stream = Array.from(activeStreamsRef.current.values()).find(
            (s) => s.taskId === task.id
          );
          if (!stream) return task;
          return {
            ...task,
            messages: task.messages.map((msg) =>
              msg.id === stream.curAssistantMsgId
                ? {
                    ...msg,
                    durationSec: Math.max(1, Math.floor((now - stream.startedAt) / 1000)),
                  }
                : msg
            ),
          };
        })
      );
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  const handleModelsChanged = useCallback(
    (nextModels: CustomModelEntry[], selectModelId?: string) => {
      setModels(nextModels);
      const cur = settingsRef.current;
      let nextSelected = selectModelId ?? cur.selectedModel;
      const stillValid =
        nextSelected &&
        nextModels.some((m) => `custom:${m.id}` === nextSelected || m.id === nextSelected);
      if (!stillValid) {
        nextSelected = nextModels.length > 0 ? `custom:${nextModels[0].id}` : '';
      }
      if (nextSelected !== cur.selectedModel) {
        persistSettings({ ...cur, selectedModel: nextSelected });
      }
    },
    [persistSettings, showToast]
  );

  const handleDetectLocalModels = useCallback(async () => {
    if (!backendOnline) {
      showToast('本地后端离线，请先重连');
      return;
    }
    showToast('正在探测本机 Ollama (11434)、LM Studio (1234) 与 API 环境变量...');
    try {
      const res = await bridge.detectLocalModels();
      handleModelsChanged(
        res.models,
        !settingsRef.current.selectedModel && res.models.length > 0
          ? `custom:${res.models[0].id}`
          : undefined
      );

      const hits: string[] = [];
      if (res.ollamaDetected) hits.push('Ollama');
      if (res.lmStudioDetected) hits.push('LM Studio');
      if (res.envKeysDetected.length > 0) hits.push(`环境变量(${res.envKeysDetected.join('/')})`);

      if (res.added > 0) {
        showToast(`探测成功（${hits.join(' + ')}），已新增 ${res.added} 个可用模型`);
      } else if (hits.length > 0) {
        showToast(`已检测到 ${hits.join(' + ')}，共 ${res.models.length} 个模型均已同步`);
      } else {
        showToast('未检测到本机 Ollama / LM Studio 或 API 环境变量，请手动添加模型');
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '探测失败');
    }
  }, [backendOnline, handleModelsChanged, showToast]);

  const startConversationTurn = useCallback(
    (
      taskId: string,
      payload: {
        text: string;
        contextFiles: ContextFile[];
        skill?: SkillCommand;
        extraSystemPrompt?: string;
      }
    ) => {
      if (!backendOnline) {
        showToast('本地后端服务未连接，无法发送请求');
        return;
      }

      const curModels = modelsRef.current;
      const curSettings = settingsRef.current;
      if (curModels.length === 0) {
        showToast('尚未配置真实模型，请先添加 API Key 或探测本机 Ollama');
        openSettingsTab('models');
        return;
      }

      const selectedRef =
        curSettings.selectedModel &&
        curModels.some(
          (m) => `custom:${m.id}` === curSettings.selectedModel || m.id === curSettings.selectedModel
        )
          ? curSettings.selectedModel
          : `custom:${curModels[0].id}`;

      const activeModelObj =
        curModels.find((m) => `custom:${m.id}` === selectedRef || m.id === selectedRef) ||
        curModels[0];

      const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const tempUserMsgId = `tmp-u-${Date.now()}`;
      const tempAssistantMsgId = `tmp-a-${Date.now() + 1}`;
      const prefs = curSettings.preferences || DEFAULT_PREFERENCES;

      const userMessage: Message = {
        id: tempUserMsgId,
        role: 'user',
        content: payload.text,
        createdAt: Date.now(),
        contextFiles: payload.contextFiles.map((f) => ({ name: f.name, path: f.path })),
        skillCommand: payload.skill?.command,
      };

      const assistantPlaceholder: Message = {
        id: tempAssistantMsgId,
        role: 'assistant',
        content: '',
        thinking: '',
        thinkingExpanded: prefs.autoExpandThinking,
        isStreaming: true,
        statusText: '正在连接模型接口...',
        durationSec: 1,
        model: `${activeModelObj.displayName} · ${activeModelObj.vendorName}`,
        toolCalls: [],
        createdAt: Date.now() + 1,
      };

      const meta: ActiveStreamMeta = {
        requestId,
        taskId,
        curUserMsgId: tempUserMsgId,
        curAssistantMsgId: tempAssistantMsgId,
        startedAt: Date.now(),
      };
      activeStreamsRef.current.set(requestId, meta);

      setTasks((prev) =>
        prev.map((t) => {
          if (t.id !== taskId) return t;
          const shouldPreviewTitle = t.messages.length === 0 || t.title === '新对话任务';
          const cleanPreview = payload.text
            .replace(/\s+/g, ' ')
            .replace(/^(请帮我|帮我|请你|请|麻烦帮我|麻烦)\s*/, '')
            .split(/[，。！？?!；;\n]/)[0]
            ?.trim() || payload.text.trim();
          const niceTitle =
            cleanPreview.length <= 18 ? cleanPreview : `${cleanPreview.slice(0, 17)}…`;
          return {
            ...t,
            title: shouldPreviewTitle ? niceTitle : t.title,
            status: 'running',
            updatedAt: Date.now(),
            messages: [...t.messages, userMessage, assistantPlaceholder],
          };
        })
      );

      let deliveredInThisTurn: ArtifactItem[] = [];
      let finishedTitle = tasksRef.current.find((t) => t.id === taskId)?.title || '';

      const onStreamEvent = (event: BackendStreamEvent) => {
        if (event.type === 'started' && event.userMessageId && event.assistantMessageId) {
          const prevU = meta.curUserMsgId;
          const prevA = meta.curAssistantMsgId;
          const realU = event.userMessageId;
          const realA = event.assistantMessageId;
          meta.curUserMsgId = realU;
          meta.curAssistantMsgId = realA;
          setTasks((prev) =>
            prev.map((t) =>
              t.id !== taskId
                ? t
                : {
                    ...t,
                    messages: t.messages.map((m) => {
                      if (m.id === prevU) return { ...m, id: realU };
                      if (m.id === prevA) return { ...m, id: realA };
                      return m;
                    }),
                  }
            )
          );
        } else if (event.type === 'thinking' && event.delta) {
          const targetId = meta.curAssistantMsgId;
          setTasks((prev) =>
            prev.map((t) =>
              t.id !== taskId
                ? t
                : {
                    ...t,
                    messages: t.messages.map((m) =>
                      m.id !== targetId
                        ? m
                        : { ...m, thinking: (m.thinking || '') + event.delta }
                    ),
                  }
            )
          );
        } else if (event.type === 'content' && event.delta) {
          const targetId = meta.curAssistantMsgId;
          setTasks((prev) =>
            prev.map((t) =>
              t.id !== taskId
                ? t
                : {
                    ...t,
                    messages: t.messages.map((m) =>
                      m.id !== targetId
                        ? m
                        : { ...m, content: (m.content || '') + event.delta }
                    ),
                  }
            )
          );
        } else if (event.type === 'status' && event.statusText) {
          const targetId = meta.curAssistantMsgId;
          setTasks((prev) =>
            prev.map((t) =>
              t.id !== taskId
                ? t
                : {
                    ...t,
                    messages: t.messages.map((m) =>
                      m.id !== targetId ? m : { ...m, statusText: event.statusText }
                    ),
                  }
            )
          );
        } else if (event.type === 'tool_call' && event.toolCall) {
          const tc = event.toolCall;
          const targetId = meta.curAssistantMsgId;
          setTasks((prev) =>
            prev.map((t) =>
              t.id !== taskId
                ? t
                : {
                    ...t,
                    messages: t.messages.map((m) => {
                      if (m.id !== targetId) return m;
                      const existing = m.toolCalls || [];
                      const idx = existing.findIndex((item) => item.callId === tc.callId);
                      const nextCalls =
                        idx >= 0
                          ? existing.map((item, i) => (i === idx ? tc : item))
                          : [...existing, tc];
                      return { ...m, toolCalls: nextCalls };
                    }),
                  }
            )
          );
        } else if (event.type === 'plan_updated' && event.plan) {
          const nextPlan = event.plan;
          setTasks((prev) =>
            prev.map((t) => (t.id === taskId ? { ...t, plan: nextPlan } : t))
          );
        } else if (event.type === 'memory_saved' && event.memory) {
          const savedMem = event.memory;
          setMemories((prev) =>
            prev.some((m) => m.id === savedMem.id) ? prev : [savedMem, ...prev]
          );
          showToast(`Agent 已沉淀长期记忆（${savedMem.category}）`);
        } else if (event.type === 'artifact' && event.artifact) {
          const savedArt = event.artifact;
          const targetId = meta.curAssistantMsgId;
          deliveredInThisTurn = [...deliveredInThisTurn, savedArt];
          setTasks((prev) =>
            prev.map((t) =>
              t.id !== taskId
                ? t
                : {
                    ...t,
                    artifacts: [...t.artifacts.filter((a) => a.id !== savedArt.id), savedArt],
                    messages: t.messages.map((m) =>
                      m.id !== targetId
                        ? m
                        : {
                            ...m,
                            deliveredArtifacts: [
                              ...(m.deliveredArtifacts || []).filter((a) => a.id !== savedArt.id),
                              savedArt,
                            ],
                          }
                    ),
                  }
            )
          );
          const autoPreview = settingsRef.current.preferences?.browserAutoPreview ?? true;
          if (autoPreview && activeTaskIdRef.current === taskId) {
            setSelectedArtifactId(savedArt.id);
            setArtifactOpen(true);
          }
        } else if (event.type === 'usage' && event.usage) {
          const targetId = meta.curAssistantMsgId;
          setTasks((prev) =>
            prev.map((t) =>
              t.id !== taskId
                ? t
                : {
                    ...t,
                    messages: t.messages.map((m) =>
                      m.id !== targetId
                        ? m
                        : {
                            ...m,
                            promptTokens: event.usage!.promptTokens,
                            completionTokens: event.usage!.completionTokens,
                            totalTokens: event.usage!.totalTokens,
                          }
                    ),
                  }
            )
          );
        } else if (event.type === 'title_updated' && event.title) {
          finishedTitle = event.title;
          setTasks((prev) =>
            prev.map((t) => (t.id === taskId ? { ...t, title: event.title! } : t))
          );
        } else if (event.type === 'context_compacted') {
          setTasks((prev) =>
            prev.map((t) =>
              t.id === taskId
                ? {
                    ...t,
                    contextSummary: event.contextSummary,
                    compactedBeforeTs: event.compactedBeforeTs,
                    compactedCount: event.compactedCount,
                  }
                : t
            )
          );
          if (event.savedTokens && event.savedTokens > 0) {
            showToast(
              `上下文已自动压缩，释放约 ${event.savedTokens.toLocaleString()} Tokens`
            );
          }
        } else if (event.type === 'done' || event.type === 'error') {
          activeStreamsRef.current.delete(requestId);
          const durationSec = Math.max(1, Math.floor((Date.now() - meta.startedAt) / 1000));
          const isViewingThisTask = activeTaskIdRef.current === taskId;
          const targetId = meta.curAssistantMsgId;

          setTasks((prev) =>
            prev.map((t) =>
              t.id !== taskId
                ? t
                : {
                    ...t,
                    status: isViewingThisTask ? 'done' : 'unread',
                    updatedAt: Date.now(),
                    messages: t.messages.map((m) =>
                      m.id !== targetId
                        ? m
                        : {
                            ...m,
                            isStreaming: false,
                            durationSec,
                            statusText: undefined,
                            error: event.type === 'error' ? event.error : m.error,
                          }
                    ),
                  }
            )
          );

          if (event.type === 'error' && event.errorCode === 'NO_MODEL_CONFIGURED') {
            showToast('请先配置至少一个真实模型或探测本机 Ollama');
            openSettingsTab('models');
          } else if (event.type === 'done') {
            const titleToShow =
              finishedTitle || tasksRef.current.find((t) => t.id === taskId)?.title || '任务已完成';
            pushNotification('任务推理已完成', titleToShow, taskId);
            if (
              settingsRef.current.preferences?.notifyOnComplete &&
              (document.hidden || activeTaskIdRef.current !== taskId)
            ) {
              bridge.notify({
                title: 'WorkBuddy 任务已完成',
                body: titleToShow,
              });
            }
          }
        } else if (event.type === 'persisted') {
          activeStreamsRef.current.delete(requestId);
          if (event.usageSummary) {
            setUsage(event.usageSummary);
          }
          if (event.userMessage && event.assistantMessage) {
            const finalUser = event.userMessage;
            const finalAsst: Message = {
              ...event.assistantMessage,
              isStreaming: false,
              deliveredArtifacts:
                deliveredInThisTurn.length > 0
                  ? deliveredInThisTurn
                  : event.assistantMessage.deliveredArtifacts,
            };
            const prevU = meta.curUserMsgId;
            const prevA = meta.curAssistantMsgId;
            setTasks((prev) =>
              prev.map((t) =>
                t.id !== taskId
                  ? t
                  : {
                      ...t,
                      messages: t.messages.map((m) => {
                        if (m.id === prevU || m.id === tempUserMsgId || m.id === finalUser.id)
                          return finalUser;
                        if (m.id === prevA || m.id === tempAssistantMsgId || m.id === finalAsst.id)
                          return finalAsst;
                        return m;
                      }),
                    }
              )
            );
          }
        }
      };

      const effectiveIntensity: ThinkingIntensity =
        prefs.thinkingIntensity ?? (prefs.deepThinkingEnabled ? 'high' : 'off');
      const taskObj = tasksRef.current.find((t) => t.id === taskId);

      bridge.streamChat(
        {
          requestId,
          taskId,
          userText: payload.text,
          modelRefId: selectedRef,
          auxiliaryModelRefId: curSettings.auxiliaryModelId || 'auto',
          permissionMode: curSettings.permissionMode,
          agentMode: curSettings.agentMode,
          workspaceDir: taskObj?.workspaceDir || curSettings.workspaceDir,
          activeConnectors: curSettings.activeConnectors,
          deepThinkingEnabled: effectiveIntensity !== 'off',
          thinkingIntensity: effectiveIntensity,
          autoExpandThinking: prefs.autoExpandThinking,
          temperature: prefs.temperature,
          customSystemPrompt: prefs.customSystemPrompt,
          extraSystemPrompt: payload.extraSystemPrompt,
          skillCommand: payload.skill?.command,
          skillSystemPrompt: payload.skill?.systemPrompt,
          contextFiles: payload.contextFiles.map((f) => ({
            name: f.name,
            path: f.path,
            content: f.content,
          })),
        },
        onStreamEvent
      );
    },
    [backendOnline, openSettingsTab, pushNotification, showToast]
  );

  const handleStartTemplatePrompt = useCallback(
    async (
      title: string,
      prompt: string,
      extraSystemPrompt?: string,
      files: ContextFile[] = [],
      skillCmd?: string
    ) => {
      if (!backendOnline) {
        showToast('本地后端离线，请先重连');
        return;
      }
      if (modelsRef.current.length === 0) {
        showToast('请先配置模型 API Key 或探测本机 Ollama');
        openSettingsTab('models');
        return;
      }
      try {
        const created = await bridge.createTask(title, null);
        setTasks((prev) => [created, ...prev]);
        setActiveTaskId(created.id);
        setActiveNav('chat');
        const matchedSkill = skillCmd
          ? skillsRef.current.find((s) => s.command.toLowerCase() === skillCmd.toLowerCase())
          : undefined;
        window.setTimeout(() => {
          startConversationTurn(created.id, {
            text: prompt,
            contextFiles: files,
            extraSystemPrompt,
            skill: matchedSkill
              ? {
                  id: matchedSkill.id,
                  command: matchedSkill.command,
                  label: matchedSkill.label,
                  description: matchedSkill.description,
                  systemPrompt: matchedSkill.systemPrompt,
                }
              : undefined,
          });
        }, 30);
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : '创建任务失败');
      }
    },
    [backendOnline, openSettingsTab, showToast, startConversationTurn]
  );

  const handleStartAssistantChat = useCallback(
    async (assistant: AssistantPersona) => {
      if (!backendOnline) {
        showToast('本地后端离线，请先重连');
        return;
      }
      try {
        const created = await bridge.createTask(`${assistant.name} · 新会话`, null, {
          assistantId: assistant.id,
          assistantName: assistant.name,
          assistantSystemPrompt: assistant.systemPrompt,
        });
        setTasks((prev) => [created, ...prev]);
        setActiveTaskId(created.id);
        setActiveNav('chat');
        setSelectedArtifactId(null);
        setArtifactOpen(false);
        showToast(`已开启专属助理「${assistant.name}」持久会话`);
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : '创建助理会话失败');
      }
    },
    [backendOnline, showToast]
  );

  const handleRunScheduledJobNow = useCallback(
    async (job: ScheduledJob) => {
      if (!backendOnline) {
        showToast('本地后端离线，请先重连');
        return;
      }
      if (modelsRef.current.length === 0) {
        showToast('请先配置模型再执行定时任务');
        openSettingsTab('models');
        return;
      }
      const now = Date.now();
      const nextRunAt = now + job.intervalMinutes * 60000;
      try {
        const created = await bridge.createTask(`[定时] ${job.name}`, null, {
          workspaceDir: job.workspaceDir || settingsRef.current.workspaceDir || undefined,
        });
        setTasks((prev) => [created, ...prev]);
        setActiveTaskId(created.id);
        setActiveNav('chat');
        setScheduledJobs((prev) =>
          prev.map((j) =>
            j.id === job.id ? { ...j, lastRunAt: now, nextRunAt, lastTaskId: created.id } : j
          )
        );
        bridge
          .updateJob(job.id, { lastRunAt: now, nextRunAt, lastTaskId: created.id })
          .catch(() => {});
        window.setTimeout(() => {
          startConversationTurn(created.id, { text: job.prompt, contextFiles: [] });
        }, 30);
        showToast(`已触发定时任务：${job.name}`);
        pushNotification('定时任务已手动触发', job.name, created.id);
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : '触发定时任务失败');
      }
    },
    [backendOnline, openSettingsTab, pushNotification, showToast, startConversationTurn]
  );

  const activeTask: TaskItem =
    tasks.find((t) => t.id === activeTaskId && !t.archived) ||
    tasks.find((t) => !t.archived) ||
    tasks[0] ||
    FALLBACK_EMPTY_TASK;

  const activeGroup: TaskGroup | null = activeTask.groupId
    ? groups.find((g) => g.id === activeTask.groupId) || null
    : null;

  const isCurrentTaskStreaming = activeTask.messages.some((m) => m.isStreaming);

  const handleSelectTask = useCallback(
    (taskId: string) => {
      setActiveTaskId(taskId);
      const target = tasksRef.current.find((t) => t.id === taskId);
      if (target?.archived) {
        setTasks((prev) =>
          prev.map((t) => (t.id === taskId ? { ...t, archived: false } : t))
        );
        bridge.updateTask(taskId, { archived: false }).catch(() => {});
        showToast('已自动还原并打开该归档任务');
      }
      if (target?.status === 'unread') {
        setTasks((prev) =>
          prev.map((t) => (t.id === taskId ? { ...t, status: 'done' } : t))
        );
        bridge.updateTask(taskId, { status: 'done' }).catch(() => {});
      }
      if (target && target.artifacts.length > 0) {
        setSelectedArtifactId(target.artifacts[target.artifacts.length - 1].id);
      } else {
        setSelectedArtifactId(null);
      }

      // Sync active workspaceDir with the selected task or its group's primary folder
      if (target) {
        const ownerGroup = target.groupId
          ? groupsRef.current.find((g) => g.id === target.groupId) || null
          : null;
        let nextWs: string | undefined;
        if (typeof target.workspaceDir === 'string') {
          nextWs = target.workspaceDir.trim();
        } else if (ownerGroup?.primaryFolder) {
          nextWs = ownerGroup.primaryFolder;
        }
        if (nextWs !== undefined && nextWs !== settingsRef.current.workspaceDir) {
          persistSettings({ ...settingsRef.current, workspaceDir: nextWs });
          bridge
            .listSkills(nextWs)
            .then((res) => setSkills(res.skills || []))
            .catch(() => {});
        }
      }
    },
    [persistSettings, showToast]
  );

  const handleDeleteTask = useCallback(
    async (taskId: string) => {
      try {
        await bridge.deleteTask(taskId);
        const remaining = tasksRef.current.filter((t) => t.id !== taskId);
        const remainingActive = remaining.filter((t) => !t.archived);
        if (remainingActive.length === 0) {
          const fresh = await bridge.createTask('新对话任务', null);
          setTasks([fresh, ...remaining]);
          setActiveTaskId(fresh.id);
        } else {
          setTasks(remaining);
          if (activeTaskIdRef.current === taskId) {
            setActiveTaskId(remainingActive[0].id);
          }
        }
        showToast('已从数据库删除任务');
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : '删除任务失败');
      }
    },
    [showToast]
  );

  const handleArchiveTask = useCallback(
    async (taskId: string) => {
      setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, archived: true } : t)));
      bridge.updateTask(taskId, { archived: true }).catch(() => {});
      if (activeTaskIdRef.current === taskId) {
        const nextActive = tasksRef.current.find((t) => t.id !== taskId && !t.archived);
        if (nextActive) {
          setActiveTaskId(nextActive.id);
        } else {
          try {
            const fresh = await bridge.createTask('新对话任务', null);
            setTasks((prev) => [fresh, ...prev]);
            setActiveTaskId(fresh.id);
          } catch {
            // ignore
          }
        }
      }
      showToast('已归档该任务（可在「设置 → 数据迁移」随时还原）');
    },
    [showToast]
  );

  const handleRestoreArchivedTask = useCallback(
    (taskId: string) => {
      setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, archived: false } : t)));
      bridge.updateTask(taskId, { archived: false }).catch(() => {});
      showToast('已还原归档任务到左侧列表');
    },
    [showToast]
  );

  const handleRenameTask = useCallback((taskId: string, title: string) => {
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, title } : t)));
    bridge.updateTask(taskId, { title }).catch(() => {});
  }, []);

  const mergeFoldersIntoRecent = useCallback(
    (folders: string[]) => {
      if (!folders || folders.length === 0) return;
      const cur = settingsRef.current;
      const seen = new Set<string>();
      const next: string[] = [];
      const add = (p: string) => {
        const cleaned = p.trim().replace(/[/\\]+$/, '') || p.trim();
        if (!cleaned) return;
        const k = cleaned.toLowerCase();
        if (seen.has(k)) return;
        seen.add(k);
        next.push(cleaned);
      };
      for (const f of folders) add(f);
      for (const p of cur.recentProjects || []) add(p);
      persistSettings({ ...cur, recentProjects: next.slice(0, 20) });
    },
    [persistSettings, showToast]
  );

  const handleMoveTaskToGroup = useCallback(
    (taskId: string, groupId: string | null) => {
      const targetGroup = groupId
        ? groupsRef.current.find((g) => g.id === groupId) || null
        : null;
      const boundFolder = targetGroup?.primaryFolder;

      setTasks((prev) =>
        prev.map((t) => {
          if (t.id !== taskId) return t;
          return {
            ...t,
            groupId,
            workspaceDir: boundFolder !== undefined && boundFolder !== null ? boundFolder : t.workspaceDir,
          };
        })
      );
      if (groupId) {
        setGroups((prev) =>
          prev.map((g) => (g.id === groupId ? { ...g, collapsed: false } : g))
        );
        bridge.updateGroup(groupId, { collapsed: false }).catch(() => {});
      }
      bridge
        .updateTask(taskId, {
          groupId,
          ...(boundFolder ? { workspaceDir: boundFolder } : {}),
        })
        .catch(() => {});

      if (taskId === activeTaskIdRef.current && boundFolder && boundFolder !== settingsRef.current.workspaceDir) {
        persistSettings({ ...settingsRef.current, workspaceDir: boundFolder });
        bridge
          .listSkills(boundFolder)
          .then((res) => setSkills(res.skills || []))
          .catch(() => {});
      }

      if (targetGroup) {
        showToast(`已将任务移入分组「${targetGroup.name}」`);
      } else {
        showToast('已将任务移出当前分组');
      }
    },
    [persistSettings, showToast]
  );

  const handleSaveGroupModal = useCallback(
    async (payload: {
      name: string;
      folders: string[];
      primaryFolder: string | null;
      pinned: boolean;
    }) => {
      if (!groupModalState) return;
      try {
        if (groupModalState.mode === 'create') {
          const created = await bridge.createGroup(payload.name, {
            folders: payload.folders,
            primaryFolder: payload.primaryFolder,
            pinned: payload.pinned,
          });
          setGroups((prev) => [...prev, created]);
          mergeFoldersIntoRecent(created.folders);
          if (groupModalState.assignTaskId) {
            handleMoveTaskToGroup(groupModalState.assignTaskId, created.id);
          } else {
            showToast(
              created.folders.length > 0
                ? `已创建分组「${created.name}」（关联 ${created.folders.length} 个本地目录）`
                : `已创建分组「${created.name}」`
            );
          }
        } else if (groupModalState.group) {
          const gid = groupModalState.group.id;
          const res = await bridge.updateGroup(gid, {
            name: payload.name,
            folders: payload.folders,
            primaryFolder: payload.primaryFolder,
            pinned: payload.pinned,
          });
          const updatedGroup: TaskGroup = res.group || {
            ...groupModalState.group,
            ...payload,
          };
          setGroups((prev) => prev.map((g) => (g.id === gid ? updatedGroup : g)));
          mergeFoldersIntoRecent(updatedGroup.folders);

          const curTask = tasksRef.current.find((t) => t.id === activeTaskIdRef.current);
          if (curTask?.groupId === gid && updatedGroup.primaryFolder) {
            persistSettings({ ...settingsRef.current, workspaceDir: updatedGroup.primaryFolder });
            bridge
              .listSkills(updatedGroup.primaryFolder)
              .then((r) => setSkills(r.skills || []))
              .catch(() => {});
          }
          showToast(`已更新分组「${updatedGroup.name}」`);
        }
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : '保存分组失败');
      }
    },
    [groupModalState, handleMoveTaskToGroup, mergeFoldersIntoRecent, persistSettings, showToast]
  );

  const handleToggleGroup = useCallback((groupId: string) => {
    const target = groupsRef.current.find((g) => g.id === groupId);
    const nextCollapsed = target ? !target.collapsed : false;
    setGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, collapsed: nextCollapsed } : g))
    );
    bridge.updateGroup(groupId, { collapsed: nextCollapsed }).catch(() => {});
  }, []);

  const handleTogglePinGroup = useCallback(
    (groupId: string) => {
      const target = groupsRef.current.find((g) => g.id === groupId);
      const nextPinned = !target?.pinned;
      setGroups((prev) =>
        prev.map((g) => (g.id === groupId ? { ...g, pinned: nextPinned } : g))
      );
      bridge.updateGroup(groupId, { pinned: nextPinned }).catch(() => {});
      showToast(nextPinned ? `已置顶分组「${target?.name || ''}」` : '已取消置顶分组');
    },
    [showToast]
  );

  const handleReorderGroups = useCallback((orderedIds: string[]) => {
    setGroups((prev) => {
      const orderMap = new Map(orderedIds.map((id, idx) => [id, idx]));
      return [...prev]
        .map((g) => ({ ...g, sortOrder: orderMap.get(g.id) ?? g.sortOrder ?? 0 }))
        .sort((a, b) => a.sortOrder - b.sortOrder);
    });
    bridge.reorderGroups(orderedIds).catch(() => {});
  }, []);

  const handleRenameGroup = useCallback(
    (groupId: string, name: string) => {
      setGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, name } : g)));
      bridge.updateGroup(groupId, { name }).catch(() => {});
      showToast(`已重命名分组为「${name}」`);
    },
    [showToast]
  );

  const handleDeleteGroup = useCallback(
    async (groupId: string) => {
      try {
        await bridge.deleteGroup(groupId);
        setGroups((prev) => prev.filter((g) => g.id !== groupId));
        setTasks((prev) =>
          prev.map((t) => (t.groupId === groupId ? { ...t, groupId: null } : t))
        );
        showToast('已删除分组（组内任务已保留，本地文件不受影响）');
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : '删除分组失败');
      }
    },
    [showToast]
  );

  const handleTogglePinTask = useCallback(
    (taskId: string) => {
      const target = tasksRef.current.find((t) => t.id === taskId);
      const nextPinned = !target?.pinned;
      setTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, pinned: nextPinned } : t))
      );
      bridge.updateTask(taskId, { pinned: nextPinned }).catch(() => {});
      showToast(nextPinned ? '已置顶至顶部「置顶」区' : '已取消置顶');
    },
    [showToast]
  );

  const handleExportTaskMarkdown = useCallback(
    async (taskId: string) => {
      const task = tasksRef.current.find((t) => t.id === taskId);
      if (!task) return;
      const body = task.messages
        .map((m) => {
          const head =
            m.role === 'user' ? '## 用户' : `## WorkBuddy${m.model ? ` (${m.model})` : ''}`;
          const thinkPart = m.thinking
            ? `> 深度思考\n>\n> ${m.thinking.replace(/\n/g, '\n> ')}\n\n`
            : '';
          return `${head}\n\n${thinkPart}${m.content}`;
        })
        .join('\n\n---\n\n');
      const md = `# ${task.title}\n\n${body}`;
      const saved = await bridge.saveMarkdownFile(task.title, md);
      if (saved) {
        showToast(`已导出 Markdown：${saved}`);
      }
    },
    [showToast]
  );

  const handleSaveAsMemory = useCallback(
    async (messageText: string) => {
      showToast('正在用辅助模型提炼长期记忆...');
      try {
        const res = await bridge.extractMemory(
          messageText,
          settingsRef.current.auxiliaryModelId || 'auto'
        );
        if (res.ok && res.memory) {
          setMemories((prev) => [res.memory!, ...prev]);
          showToast(`已存入 SQLite 长期记忆（${res.memory.category}）`);
        } else {
          showToast('提炼长期记忆未生效');
        }
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : '提炼长期记忆失败');
      }
    },
    [showToast]
  );

  const handleApproveTool = useCallback(
    (callId: string, approved: boolean) => {
      bridge.approveToolCall(callId, approved).catch(() => {});
      showToast(approved ? '已授权执行本地工具' : '已拒绝本次工具执行');
    },
    [showToast]
  );

  const handleOpenLink = useCallback((url: string) => {
    const mode = settingsRef.current.preferences?.linkOpenMode || 'builtin';
    if (mode === 'browser') {
      bridge.openExternal(url);
    } else {
      setPreviewLinkUrl(url);
    }
  }, []);

  const handleDeleteMessage = useCallback(
    async (messageId: string) => {
      const tid = activeTaskIdRef.current;
      setTasks((prev) =>
        prev.map((t) =>
          t.id !== tid ? t : { ...t, messages: t.messages.filter((m) => m.id !== messageId) }
        )
      );
      bridge.deleteMessage(messageId).catch(() => {});
      showToast('已删除该条消息');
    },
    [showToast]
  );

  const reloadMessageContextFiles = useCallback(
    async (msg: Message): Promise<ContextFile[]> => {
      if (!msg.contextFiles || msg.contextFiles.length === 0) return [];
      const loaded: ContextFile[] = [];
      for (const cf of msg.contextFiles) {
        try {
          if (cf.path && !cf.path.startsWith('clipboard://')) {
            const file = await bridge.readLocalFile(cf.path);
            if (file) {
              loaded.push({
                id: `reload-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                name: file.name,
                path: file.path,
                content: file.content,
              });
            }
          }
        } catch {
          // skip unreadable
        }
      }
      return loaded;
    },
    []
  );

  const abortStreamsForTask = useCallback((taskId: string) => {
    for (const [reqId, meta] of activeStreamsRef.current.entries()) {
      if (meta.taskId === taskId) {
        bridge.abortStream(reqId);
      }
    }
  }, []);

  const handleEditUserMessage = useCallback(
    async (messageId: string, newText: string) => {
      const currentTask = tasksRef.current.find((t) => t.id === activeTaskIdRef.current);
      if (!currentTask) return;
      const idx = currentTask.messages.findIndex((m) => m.id === messageId);
      if (idx === -1) return;

      abortStreamsForTask(currentTask.id);
      const origMsg = currentTask.messages[idx];
      const reloadedFiles = await reloadMessageContextFiles(origMsg);
      const matchedSkill = origMsg.skillCommand
        ? skillsRef.current.find((s) => s.command === origMsg.skillCommand)
        : undefined;

      const truncated = currentTask.messages.slice(0, idx);
      setTasks((prev) =>
        prev.map((t) => (t.id !== currentTask.id ? t : { ...t, messages: truncated }))
      );
      try {
        await bridge.truncateMessagesFrom(currentTask.id, messageId);
      } catch {
        // continue with local truncation
      }
      showToast('已更新提问并重新生成');
      window.setTimeout(() => {
        startConversationTurn(currentTask.id, {
          text: newText,
          contextFiles: reloadedFiles,
          skill: matchedSkill
            ? {
                id: matchedSkill.id,
                command: matchedSkill.command,
                label: matchedSkill.label,
                description: matchedSkill.description,
                systemPrompt: matchedSkill.systemPrompt,
              }
            : undefined,
        });
      }, 30);
    },
    [abortStreamsForTask, reloadMessageContextFiles, showToast, startConversationTurn]
  );

  const handleRegenerate = useCallback(
    async (assistantMessageId: string) => {
      const currentTask = tasksRef.current.find((t) => t.id === activeTaskIdRef.current);
      if (!currentTask) return;
      const idx = currentTask.messages.findIndex((m) => m.id === assistantMessageId);
      if (idx <= 0) return;
      const prevUser = [...currentTask.messages.slice(0, idx)]
        .reverse()
        .find((m) => m.role === 'user');
      if (!prevUser) return;

      abortStreamsForTask(currentTask.id);
      const reloadedFiles = await reloadMessageContextFiles(prevUser);
      const matchedSkill = prevUser.skillCommand
        ? skillsRef.current.find((s) => s.command === prevUser.skillCommand)
        : undefined;

      const prevUserIdx = currentTask.messages.findIndex((m) => m.id === prevUser.id);
      const truncated = currentTask.messages.slice(0, prevUserIdx);
      setTasks((prev) =>
        prev.map((t) => (t.id !== currentTask.id ? t : { ...t, messages: truncated }))
      );
      try {
        await bridge.truncateMessagesFrom(currentTask.id, prevUser.id);
      } catch {
        // continue
      }

      showToast('正在重新生成回复...');
      startConversationTurn(currentTask.id, {
        text: prevUser.content,
        contextFiles: reloadedFiles,
        skill: matchedSkill
          ? {
              id: matchedSkill.id,
              command: matchedSkill.command,
              label: matchedSkill.label,
              description: matchedSkill.description,
              systemPrompt: matchedSkill.systemPrompt,
            }
          : undefined,
      });
    },
    [abortStreamsForTask, reloadMessageContextFiles, showToast, startConversationTurn]
  );

  const handleApproveAndExecutePlan = useCallback(() => {
    const currentTask = tasksRef.current.find((t) => t.id === activeTaskIdRef.current);
    if (!currentTask || !currentTask.plan) return;
    const approvedPlan = {
      ...currentTask.plan,
      status: 'approved' as const,
      updatedAt: Date.now(),
    };
    setTasks((prev) =>
      prev.map((t) => (t.id === currentTask.id ? { ...t, plan: approvedPlan } : t))
    );
    bridge.updateTask(currentTask.id, { plan: approvedPlan }).catch(() => {});

    const cur = settingsRef.current;
    if (cur.agentMode !== 'goal') {
      persistSettings({ ...cur, agentMode: 'goal' });
    }
    showToast('计划已批准，正在切换为目标模式执行...');
    window.setTimeout(() => {
      startConversationTurn(currentTask.id, {
        text: '计划已批准，请切换为执行阶段，严格按照上述执行计划逐步实施，边执行边调用 update_task_plan 同步每一步进度，全部完成后验证并汇总最终交付结果。',
        contextFiles: [],
      });
    }, 40);
  }, [persistSettings, showToast, startConversationTurn]);

  const handleExportPlanMarkdown = useCallback(async () => {
    const currentTask = tasksRef.current.find((t) => t.id === activeTaskIdRef.current);
    if (!currentTask?.plan) return;
    const plan = currentTask.plan;
    const lines = [
      `# ${plan.goal}`,
      '',
      `- 状态：${plan.status}`,
      `- 更新时间：${new Date(plan.updatedAt).toLocaleString('zh-CN')}`,
      '',
      '## 执行步骤',
      '',
      ...plan.steps.map(
        (s, idx) =>
          `${idx + 1}. [${s.status === 'completed' ? 'x' : ' '}] **${s.title}** (${s.status})${
            s.note ? ` — ${s.note}` : ''
          }`
      ),
    ];
    const saved = await bridge.saveMarkdownFile(`plan-${currentTask.title}`, lines.join('\n'));
    if (saved) showToast(`已导出执行计划：${saved}`);
  }, [showToast]);

  const handleClearTaskAssistant = useCallback(() => {
    const tid = activeTaskIdRef.current;
    if (!tid) return;
    setTasks((prev) =>
      prev.map((t) =>
        t.id === tid
          ? {
              ...t,
              assistantId: undefined,
              assistantName: undefined,
              assistantSystemPrompt: undefined,
            }
          : t
      )
    );
    bridge
      .updateTask(tid, {
        assistantId: null,
        assistantName: null,
        assistantSystemPrompt: null,
      })
      .catch(() => {});
    showToast('已解除当前会话的专属助理绑定');
  }, [showToast]);

  const handleWorkspaceDirChanged = useCallback(
    (dir: string) => {
      const cleaned = dir.trim().replace(/[/\\]+$/, '') || dir.trim();
      const cur = settingsRef.current;
      let nextRecent = cur.recentProjects || [];
      if (cleaned) {
        const key = cleaned.toLowerCase();
        nextRecent = [
          cleaned,
          ...nextRecent.filter(
            (p) => (p.trim().replace(/[/\\]+$/, '') || p.trim()).toLowerCase() !== key
          ),
        ].slice(0, 20);
      }
      persistSettings({
        ...cur,
        workspaceDir: cleaned,
        recentProjects: nextRecent,
      });
      const tid = activeTaskIdRef.current;
      if (tid && tid !== 'offline-draft') {
        setTasks((prev) =>
          prev.map((t) => (t.id === tid ? { ...t, workspaceDir: cleaned } : t))
        );
        bridge.updateTask(tid, { workspaceDir: cleaned }).catch(() => {});
      }
      bridge
        .listSkills(cleaned)
        .then((res) => setSkills(res.skills || []))
        .catch(() => {});
    },
    [persistSettings, showToast]
  );

  const handleRemoveRecentProject = useCallback(
    (dir: string) => {
      const key = (dir.trim().replace(/[/\\]+$/, '') || dir.trim()).toLowerCase();
      const cur = settingsRef.current;
      const nextRecent = (cur.recentProjects || []).filter(
        (p) => (p.trim().replace(/[/\\]+$/, '') || p.trim()).toLowerCase() !== key
      );
      const isCurrent =
        (cur.workspaceDir.trim().replace(/[/\\]+$/, '') || cur.workspaceDir.trim()).toLowerCase() ===
        key;
      const nextWs = isCurrent ? '' : cur.workspaceDir;
      persistSettings({
        ...cur,
        workspaceDir: nextWs,
        recentProjects: nextRecent,
      });
      if (isCurrent) {
        bridge
          .listSkills('')
          .then((res) => setSkills(res.skills || []))
          .catch(() => {});
      }
    },
    [persistSettings, showToast]
  );

  const handleStopStream = useCallback(() => {
    for (const [reqId, meta] of activeStreamsRef.current.entries()) {
      if (meta.taskId === activeTaskIdRef.current) {
        bridge.abortStream(reqId);
      }
    }
    showToast('已停止生成');
  }, [showToast]);

  const handleToggleThinking = useCallback((messageId: string) => {
    const tid = activeTaskIdRef.current;
    const task = tasksRef.current.find((t) => t.id === tid);
    const msg = task?.messages.find((m) => m.id === messageId);
    const nextExpanded = !(msg?.thinkingExpanded ?? true);
    setTasks((prev) =>
      prev.map((t) =>
        t.id !== tid
          ? t
          : {
              ...t,
              messages: t.messages.map((m) =>
                m.id === messageId ? { ...m, thinkingExpanded: nextExpanded } : m
              ),
            }
      )
    );
    bridge.updateMessagePatch(messageId, { thinkingExpanded: nextExpanded }).catch(() => {});
  }, []);

  const handleFeedback = useCallback(
    (messageId: string, value: 'up' | 'down') => {
      const tid = activeTaskIdRef.current;
      const task = tasksRef.current.find((t) => t.id === tid);
      const msg = task?.messages.find((m) => m.id === messageId);
      const nextVal: 'up' | 'down' | null = msg?.feedback === value ? null : value;
      setTasks((prev) =>
        prev.map((t) =>
          t.id !== tid
            ? t
            : {
                ...t,
                messages: t.messages.map((m) =>
                  m.id === messageId ? { ...m, feedback: nextVal } : m
                ),
              }
        )
      );
      bridge.updateMessagePatch(messageId, { feedback: nextVal }).catch(() => {});
      showToast(value === 'up' ? '感谢正向反馈' : '已记录改进建议');
    },
    [showToast]
  );

  const handleOpenArtifact = useCallback((artifact: ArtifactItem) => {
    setSelectedArtifactId(artifact.id);
    setArtifactOpen(true);
  }, []);

  const handlePreviewCode = useCallback(
    async (code: string, language: 'html' | 'svg') => {
      const htmlCode =
        language === 'svg'
          ? `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"/><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#111112;padding:24px;}svg{max-width:100%;height:auto;}</style></head><body>${code}</body></html>`
          : code;

      const current = tasksRef.current.find((t) => t.id === activeTaskIdRef.current);
      if (!current) return;
      const existing = current.artifacts.find((a) => a.code === htmlCode);

      if (existing) {
        setSelectedArtifactId(existing.id);
        setArtifactOpen(true);
        return;
      }

      const title = `${(current.title || '预览产物').slice(0, 22)}.${language === 'svg' ? 'svg' : 'html'}`;
      try {
        const saved = await bridge.saveArtifact({
          taskId: current.id,
          title,
          language,
          code: htmlCode,
        });
        setTasks((prev) =>
          prev.map((t) =>
            t.id === current.id ? { ...t, artifacts: [...t.artifacts, saved] } : t
          )
        );
        setSelectedArtifactId(saved.id);
        setArtifactOpen(true);
      } catch {
        const fallbackArt: ArtifactItem = {
          id: `art-${Date.now()}`,
          title,
          language,
          code: htmlCode,
          byteSize: htmlCode.length,
          createdAt: Date.now(),
        };
        setTasks((prev) =>
          prev.map((t) =>
            t.id === current.id ? { ...t, artifacts: [...t.artifacts, fallbackArt] } : t
          )
        );
        setSelectedArtifactId(fallbackArt.id);
        setArtifactOpen(true);
      }
    },
    []
  );

  const handleEnhancePrompt = useCallback(
    async (rawText: string) => {
      if (modelsRef.current.length === 0) {
        showToast('请先配置至少一个模型再使用提示词润色');
        return rawText;
      }
      try {
        const res = await bridge.enhancePrompt(
          rawText,
          settingsRef.current.auxiliaryModelId || 'auto'
        );
        if (res.ok) {
          showToast('已通过真实辅助模型润色提示词');
          return res.enhanced;
        }
        showToast(res.error || '提示词润色未生效');
        return rawText;
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : '提示词润色失败');
        return rawText;
      }
    },
    [showToast]
  );

  const handleSelectModelFromComposer = useCallback(
    (modelId: string) => {
      persistSettings({ ...settingsRef.current, selectedModel: modelId });
    },
    [persistSettings, showToast]
  );

  const handleChangeTheme = useCallback(
    (theme: ThemeMode) => {
      const cur = settingsRef.current;
      persistSettings({
        ...cur,
        preferences: { ...cur.preferences, theme },
      });
    },
    [persistSettings, showToast]
  );

  const handleToggleConnector = useCallback(
    (connectorId: string) => {
      const cur = settingsRef.current;
      const has = cur.activeConnectors.includes(connectorId);
      persistSettings({
        ...cur,
        activeConnectors: has
          ? cur.activeConnectors.filter((id) => id !== connectorId)
          : [...cur.activeConnectors, connectorId],
      });
    },
    [persistSettings, showToast]
  );

  const handleAddMemory = useCallback(
    async (content: string, category: MemoryItem['category']) => {
      const item = await bridge.addMemory(content, category);
      setMemories((prev) => [item, ...prev]);
    },
    []
  );

  const handleToggleMemory = useCallback(async (id: string, enabled: boolean) => {
    setMemories((prev) => prev.map((m) => (m.id === id ? { ...m, enabled } : m)));
    await bridge.toggleMemory(id, enabled);
  }, []);

  const handleDeleteMemory = useCallback(async (id: string) => {
    setMemories((prev) => prev.filter((m) => m.id !== id));
    await bridge.deleteMemory(id);
  }, []);

  const handleResetAllData = useCallback(async () => {
    await bridge.resetBackendData();
    await hydrateFromBackend(false);
  }, [hydrateFromBackend]);

  const handleCompactContext = useCallback(async () => {
    const tid = activeTaskIdRef.current;
    if (!tid) return;
    const curSettings = settingsRef.current;
    const modelRef =
      curSettings.auxiliaryModelId && curSettings.auxiliaryModelId !== 'auto'
        ? curSettings.auxiliaryModelId
        : curSettings.selectedModel;
    try {
      const res = await bridge.compactTask(tid, modelRef, 2);
      if (res.ok && res.task) {
        setTasks((prev) => prev.map((t) => (t.id === tid ? res.task! : t)));
        if (res.usageSummary) setUsage(res.usageSummary);
        showToast(res.message);
      } else {
        showToast(res.message || '当前暂无需压缩上下文');
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '压缩上下文失败');
    }
  }, [showToast]);

  const handleClearContextSummary = useCallback(async () => {
    const tid = activeTaskIdRef.current;
    if (!tid) return;
    try {
      const res = await bridge.clearTaskSummary(tid);
      if (res.ok && res.task) {
        setTasks((prev) => prev.map((t) => (t.id === tid ? res.task! : t)));
        showToast('已清除压缩摘要，恢复完整历史上下文');
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '操作失败');
    }
  }, [showToast]);

  const prefs = settings.preferences || DEFAULT_PREFERENCES;

  return (
    <div className="h-screen w-screen flex flex-col bg-[var(--surface-canvas)] text-[var(--text-primary)] overflow-hidden">
      <TitleBar
        language={prefs.language}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onToggleArtifactPanel={() => setArtifactOpen((v) => !v)}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenSettingsTab={openSettingsTab}
        onNewTask={() => handleNewTask(null)}
        onShowToast={showToast}
      />

      {!backendOnline && !bootLoading && (
        <div className="shrink-0 px-4 py-2 bg-[#2b1a1a] border-b border-[#5b2a2a] flex items-center justify-between gap-3 text-[12.5px] text-[#fca5a5]">
          <div className="flex items-center gap-2 min-w-0">
            <ServerOff className="w-4 h-4 shrink-0" />
            <span className="truncate">
              本地 SQLite 后端服务离线（{bootError || '127.0.0.1:18789 未响应'}）。请使用{' '}
              <code className="px-1 py-0.5 rounded bg-black/30 font-mono">npm start</code> 或{' '}
              <code className="px-1 py-0.5 rounded bg-black/30 font-mono">npm run server</code> 启动后端。
            </span>
          </div>
          <button
            type="button"
            onClick={() => hydrateFromBackend(true)}
            className="h-7 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-white text-[12px] flex items-center gap-1.5 shrink-0 active:scale-[0.96]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>重试连接</span>
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 flex overflow-hidden">
        {sidebarOpen && (
          <Sidebar
            language={prefs.language}
            activeNav={activeNav}
            onSelectNav={setActiveNav}
            tasks={tasks}
            groups={groups}
            activeTaskId={activeTask.id}
            hideOtherSectionsInRecent={Boolean(prefs.hideOtherSectionsInRecent)}
            onToggleHideOtherSectionsInRecent={() => {
              const cur = settingsRef.current;
              const nextVal = !cur.preferences.hideOtherSectionsInRecent;
              persistSettings({
                ...cur,
                preferences: { ...cur.preferences, hideOtherSectionsInRecent: nextVal },
              });
              showToast(
                nextVal
                  ? '已开启「隐藏其他分区的任务」：「最近」仅显示未分组且未置顶的任务'
                  : '已恢复「最近」显示全部按时间排序的任务'
              );
            }}
            sidebarSectionOrder={prefs.sidebarSectionOrder || 'recent-first'}
            onToggleSidebarSectionOrder={() => {
              const cur = settingsRef.current;
              const nextOrder =
                cur.preferences.sidebarSectionOrder === 'groups-first'
                  ? 'recent-first'
                  : 'groups-first';
              persistSettings({
                ...cur,
                preferences: { ...cur.preferences, sidebarSectionOrder: nextOrder },
              });
              showToast(
                nextOrder === 'groups-first'
                  ? '已将「分组」调整至「最近」上方'
                  : '已将「最近」调整至「分组」上方'
              );
            }}
            hideEmptyGroups={Boolean(prefs.hideEmptyGroups)}
            onToggleHideEmptyGroups={() => {
              const cur = settingsRef.current;
              const nextVal = !cur.preferences.hideEmptyGroups;
              persistSettings({
                ...cur,
                preferences: { ...cur.preferences, hideEmptyGroups: nextVal },
              });
            }}
            notifications={notifications}
            onMarkAllNotificationsRead={() =>
              setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
            }
            onClearNotifications={() => setNotifications([])}
            onSelectNotification={(n) => {
              setNotifications((prev) =>
                prev.map((item) => (item.id === n.id ? { ...item, read: true } : item))
              );
              if (n.taskId) {
                setActiveNav('chat');
                handleSelectTask(n.taskId);
              }
            }}
            onSelectTask={handleSelectTask}
            onNewTask={handleNewTask}
            onDeleteTask={handleDeleteTask}
            onArchiveTask={handleArchiveTask}
            onRenameTask={handleRenameTask}
            onTogglePinTask={handleTogglePinTask}
            onMoveTaskToGroup={handleMoveTaskToGroup}
            onExportTaskMarkdown={handleExportTaskMarkdown}
            onOpenCreateGroup={(assignTaskId) =>
              setGroupModalState({ mode: 'create', group: null, assignTaskId })
            }
            onOpenEditGroup={(group) =>
              setGroupModalState({ mode: 'edit', group })
            }
            onRenameGroup={handleRenameGroup}
            onTogglePinGroup={handleTogglePinGroup}
            onReorderGroups={handleReorderGroups}
            onDeleteGroup={handleDeleteGroup}
            onToggleGroup={handleToggleGroup}
            onOpenSettingsTab={openSettingsTab}
            onDetectLocalModels={handleDetectLocalModels}
            userName={settings.userName}
            backendOnline={backendOnline}
            modelCount={models.length}
            usage={usage}
            theme={prefs.theme}
            onChangeTheme={handleChangeTheme}
            onShowToast={showToast}
          />
        )}

        {activeNav === 'chat' ? (
          <div className="flex-1 min-w-0 flex overflow-hidden">
            <ChatWorkspace
              task={activeTask}
              activeGroup={activeGroup}
              groups={groups}
              onOpenEditGroup={(group) => setGroupModalState({ mode: 'edit', group })}
              memories={memories}
              skills={skills}
              mcpStatuses={mcpStatuses}
              isStreaming={isCurrentTaskStreaming}
              artifactOpen={artifactOpen}
              onToggleArtifactPanel={() => setArtifactOpen((v) => !v)}
              models={models}
              selectedModel={settings.selectedModel}
              onSelectModel={handleSelectModelFromComposer}
              onDetectLocalModels={handleDetectLocalModels}
              onCompactContext={handleCompactContext}
              onClearContextSummary={handleClearContextSummary}
              onApproveAndExecutePlan={handleApproveAndExecutePlan}
              onExportPlanMarkdown={handleExportPlanMarkdown}
              onClearTaskAssistant={handleClearTaskAssistant}
              permissionMode={settings.permissionMode}
              onChangePermission={(mode: PermissionMode) =>
                persistSettings({ ...settingsRef.current, permissionMode: mode })
              }
              preferences={prefs}
              onChangeThinkingIntensity={(val: ThinkingIntensity) => {
                const cur = settingsRef.current;
                persistSettings({
                  ...cur,
                  preferences: {
                    ...cur.preferences,
                    thinkingIntensity: val,
                    deepThinkingEnabled: val !== 'off',
                  },
                });
                const label =
                  val === 'off' ? '关闭' : val === 'low' ? '低' : val === 'high' ? '高' : '极致';
                showToast(`思考强度已切换为「${label}」`);
              }}
              onUpdateModelContextWindow={async (model: CustomModelEntry, contextWindow: number) => {
                try {
                  const res = await bridge.saveModel({ ...model, contextWindow });
                  setModels(res.models);
                  showToast(
                    `已将 ${model.displayName} 上下文窗口调整为 ${formatWindowLabel(contextWindow)}`
                  );
                } catch (err: unknown) {
                  showToast(err instanceof Error ? err.message : '更新上下文窗口失败');
                }
              }}
              activeConnectors={settings.activeConnectors}
              workspaceDir={settings.workspaceDir}
              recentProjects={settings.recentProjects}
              onChangeWorkspaceDir={handleWorkspaceDirChanged}
              onRemoveRecentProject={handleRemoveRecentProject}
              agentMode={settings.agentMode}
              onChangeAgentMode={(mode: AgentMode) =>
                persistSettings({ ...settingsRef.current, agentMode: mode })
              }
              onToggleConnector={handleToggleConnector}
              onSend={(payload) => startConversationTurn(activeTask.id, payload)}
              onEnhancePrompt={handleEnhancePrompt}
              onStop={handleStopStream}
              onToggleThinking={handleToggleThinking}
              onPreviewCode={handlePreviewCode}
              onOpenArtifact={handleOpenArtifact}
              onApproveTool={handleApproveTool}
              onSaveAsMemory={handleSaveAsMemory}
              onEditUserMessage={handleEditUserMessage}
              onDeleteMessage={handleDeleteMessage}
              onOpenLink={handleOpenLink}
              onFeedback={handleFeedback}
              onRegenerate={handleRegenerate}
              onContinue={() =>
                startConversationTurn(activeTask.id, {
                  text: '请紧接上一条未完成的末尾无缝续写，补齐全部剩余代码与结论，不要重复已输出部分。',
                  contextFiles: [],
                })
              }
              onOpenModelSettings={() => openSettingsTab('models')}
              onOpenSkills={() => setActiveNav('skills')}
              onRenameTask={(newTitle) => handleRenameTask(activeTask.id, newTitle)}
              onShowToast={showToast}
              externalFileToAttach={externalFileToAttach}
              onConsumeExternalFile={() => setExternalFileToAttach(null)}
            />

            {artifactOpen && (
              <Suspense fallback={null}>
                <ArtifactPanel
                  artifacts={activeTask.artifacts}
                  selectedArtifactId={selectedArtifactId}
                  allowScripts={prefs.browserSandboxScripts ?? true}
                  onSelectArtifact={setSelectedArtifactId}
                  onClose={() => setArtifactOpen(false)}
                  onShowToast={showToast}
                />
              </Suspense>
            )}
          </div>
        ) : (
          <Suspense fallback={<div className="flex-1 bg-[var(--surface-canvas)]" />}>
            <SecondaryViews
              tab={activeNav}
              activeConnectors={settings.activeConnectors}
              models={models}
              assistants={assistants}
              skills={skills}
              mcpServers={mcpServers}
              mcpStatuses={mcpStatuses}
              knowledgeDocs={knowledgeDocs}
              scheduledJobs={scheduledJobs}
              workspaceDir={settings.workspaceDir}
              onToggleConnector={handleToggleConnector}
              onStartPrompt={handleStartTemplatePrompt}
              onStartAssistantChat={handleStartAssistantChat}
              onAddAssistant={async (persona: Omit<AssistantPersona, 'id'>) => {
                try {
                  const created = await bridge.addAssistant({
                    name: persona.name,
                    tagline: persona.tagline,
                    systemPrompt: persona.systemPrompt,
                  });
                  setAssistants((prev) => [created, ...prev]);
                  showToast(`已保存专属助理「${created.name}」到 SQLite`);
                } catch (err: unknown) {
                  showToast(err instanceof Error ? err.message : '创建助理失败');
                }
              }}
              onUpdateAssistant={async (id, patch) => {
                try {
                  const res = await bridge.updateAssistant(id, patch);
                  if (res.ok && res.assistant) {
                    setAssistants((prev) =>
                      prev.map((a) => (a.id === id ? res.assistant! : a))
                    );
                    showToast(`已更新专属助理「${res.assistant.name}」`);
                  }
                } catch (err: unknown) {
                  showToast(err instanceof Error ? err.message : '更新助理失败');
                }
              }}
              onDeleteAssistant={async (id: string) => {
                try {
                  await bridge.deleteAssistant(id);
                  setAssistants((prev) => prev.filter((a) => a.id !== id));
                  showToast('已删除助理');
                } catch (err: unknown) {
                  showToast(err instanceof Error ? err.message : '删除助理失败');
                }
              }}
              onSkillsChanged={setSkills}
              onMcpChanged={(servers, statuses) => {
                setMcpServers(servers);
                setMcpStatuses(statuses);
              }}
              onKnowledgeDocsChanged={setKnowledgeDocs}
              onToggleJob={async (id: string) => {
                const target = jobsRef.current.find((j) => j.id === id);
                if (!target) return;
                const nextEnabled = !target.enabled;
                const nextRunAt = nextEnabled
                  ? Date.now() + target.intervalMinutes * 60000
                  : null;
                setScheduledJobs((prev) =>
                  prev.map((j) =>
                    j.id === id
                      ? { ...j, enabled: nextEnabled, nextRunAt: nextRunAt ?? undefined }
                      : j
                  )
                );
                await bridge.updateJob(id, { enabled: nextEnabled, nextRunAt }).catch(() => {});
              }}
              onAddJob={async (job) => {
                try {
                  const created = await bridge.addJob(job);
                  setScheduledJobs((prev) => [created, ...prev]);
                  showToast(`已创建并启用定时任务「${created.name}」（由后端守护调度执行）`);
                } catch (err: unknown) {
                  showToast(err instanceof Error ? err.message : '创建定时任务失败');
                }
              }}
              onDeleteJob={async (id: string) => {
                try {
                  await bridge.deleteJob(id);
                  setScheduledJobs((prev) => prev.filter((j) => j.id !== id));
                  showToast('已删除定时任务');
                } catch (err: unknown) {
                  showToast(err instanceof Error ? err.message : '删除定时任务失败');
                }
              }}
              onRunJobNow={handleRunScheduledJobNow}
              onOpenTaskById={(tid) => {
                setActiveNav('chat');
                handleSelectTask(tid);
              }}
              onChangeWorkspaceDir={handleWorkspaceDirChanged}
              onOpenModelSettings={() => openSettingsTab('models')}
              onShowToast={showToast}
            />
          </Suspense>
        )}
      </div>

      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsModal
            initialTab={settingsInitialTab}
            settings={settings}
            models={models}
            memories={memories}
            assistants={assistants}
            taskCount={tasks.length}
            archivedTasks={tasks.filter((t) => t.archived)}
            onRestoreArchivedTask={handleRestoreArchivedTask}
            onDeleteTask={handleDeleteTask}
            usage={usage}
            onUpdateSettings={persistSettings}
            onModelsChanged={handleModelsChanged}
            onDetectLocalModels={handleDetectLocalModels}
            onAddMemory={handleAddMemory}
            onToggleMemory={handleToggleMemory}
            onDeleteMemory={handleDeleteMemory}
            onImportBackupDone={() => hydrateFromBackend(true)}
            onResetAllData={handleResetAllData}
            onShowToast={showToast}
            onClose={() => setSettingsOpen(false)}
          />
        </Suspense>
      )}

      {searchOpen && (
        <Suspense fallback={null}>
          <SearchModal
            tasks={tasks}
            onSelect={(id) => {
              setActiveNav('chat');
              handleSelectTask(id);
            }}
            onClose={() => setSearchOpen(false)}
          />
        </Suspense>
      )}

      {previewLinkUrl && (
        <Suspense fallback={null}>
          <LinkPreviewModal url={previewLinkUrl} onClose={() => setPreviewLinkUrl(null)} />
        </Suspense>
      )}

      {groupModalState && (
        <Suspense fallback={null}>
          <GroupModal
            mode={groupModalState.mode}
            initialGroup={groupModalState.group}
            onSave={handleSaveGroupModal}
            onClose={() => setGroupModalState(null)}
            onShowToast={showToast}
          />
        </Suspense>
      )}

      {toastMsg && (
        <div className="pointer-events-none fixed top-12 left-1/2 -translate-x-1/2 z-50">
          <div
            className="animate-popover-in px-3.5 py-2 rounded-xl bg-[var(--surface-popover)] text-[12.5px] text-[var(--text-primary)]"
            style={{ boxShadow: 'var(--shadow-popover)' }}
          >
            {toastMsg}
          </div>
        </div>
      )}
    </div>
  );
}
