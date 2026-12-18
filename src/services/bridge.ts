import type {
  ApiFormat,
  ArtifactItem,
  AssistantPersona,
  BackendBootstrapPayload,
  CustomModelEntry,
  KnowledgeDocument,
  KnowledgeSearchHit,
  MarketplaceSkillItem,
  McpServerConfig,
  McpServerRuntimeStatus,
  MemoryItem,
  Message,
  PermissionMode,
  ProjectMemoryInfo,
  ScheduledJob,
  SkillDefinition,
  SystemStatus,
  TaskGroup,
  TaskItem,
  TaskPlan,
  ToolCallRecord,
  UsageSummary,
} from '../types';

export interface BackendStreamEvent {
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
    | 'persisted'
    | 'done'
    | 'error';
  userMessageId?: string;
  assistantMessageId?: string;
  delta?: string;
  statusText?: string;
  toolCall?: ToolCallRecord;
  plan?: TaskPlan;
  memory?: MemoryItem;
  artifact?: ArtifactItem;
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
  title?: string;
  contextSummary?: string;
  compactedBeforeTs?: number;
  compactedCount?: number;
  savedTokens?: number;
  userMessage?: Message;
  assistantMessage?: Message;
  usageSummary?: UsageSummary;
  error?: string;
  errorCode?: string;
}

interface ElectronPreloadBridge {
  getBackendUrl: () => Promise<string>;
  minimize: () => Promise<void>;
  maximizeToggle: () => Promise<void>;
  close: () => Promise<void>;
  isMaximized: () => Promise<boolean>;
  reloadWindow: () => Promise<void>;
  toggleDevTools: () => Promise<void>;
  editAction: (action: 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll') => Promise<void>;
  onWindowStateChange: (cb: (maximized: boolean) => void) => () => void;
  getSystemStatus: () => Promise<SystemStatus>;
  setPowerSave: (payload: {
    enabled: boolean;
    lockScreenMode: 'keep-awake' | 'system';
  }) => Promise<{ active: boolean; id: number | null; mode: string | null }>;
  setAutoLaunch: (
    enabled: boolean
  ) => Promise<{ ok: boolean; enabled: boolean; message: string }>;
  setProxy: (payload: {
    mode: 'direct' | 'system' | 'custom';
    customProxyUrl?: string;
  }) => Promise<{ ok: boolean; mode: string; message: string }>;
  openExternal: (url: string) => Promise<boolean>;
  openLocalPath: (filePath: string) => Promise<boolean>;
  revealLocalPath: (filePath: string) => Promise<string>;
  openDataDir: () => Promise<string>;
  revealModelsFile: () => Promise<string>;
  revealMcpFile: () => Promise<string>;
  notify: (payload: { title: string; body: string }) => Promise<boolean>;
  pickFiles: () => Promise<Array<{ name: string; path: string; size: number; content: string }>>;
  pickFolder: () => Promise<string | null>;
  saveHtmlArtifact: (defaultName: string, html: string) => Promise<string | null>;
  saveMarkdownFile: (defaultName: string, markdown: string) => Promise<string | null>;
  exportBackup: (snapshot: unknown) => Promise<string | null>;
  pickBackupJson: () => Promise<Record<string, unknown> | null>;
  onExternalFileOpen: (
    cb: (file: { name: string; path: string; size: number; content: string }) => void
  ) => () => void;
}

declare global {
  interface Window {
    workbuddy?: ElectronPreloadBridge;
  }
}

let cachedBaseUrl: string | null = null;

async function getApiBase(): Promise<string> {
  if (cachedBaseUrl) return cachedBaseUrl;
  if (window.workbuddy) {
    cachedBaseUrl = await window.workbuddy.getBackendUrl();
    return cachedBaseUrl;
  }
  cachedBaseUrl = 'http://127.0.0.1:18789';
  return cachedBaseUrl;
}

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const base = await getApiBase();
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`后端请求失败 (${res.status}): ${text.slice(0, 180) || res.statusText}`);
  }
  return (await res.json()) as T;
}

const activeFetchControllers = new Map<string, AbortController>();

export const bridge = {
  // ---- Window & OS IPC ----
  minimize: () => window.workbuddy?.minimize() ?? Promise.resolve(),
  maximizeToggle: () => window.workbuddy?.maximizeToggle() ?? Promise.resolve(),
  close: () => window.workbuddy?.close() ?? Promise.resolve(),
  isMaximized: () => window.workbuddy?.isMaximized() ?? Promise.resolve(false),
  reloadWindow: () =>
    window.workbuddy?.reloadWindow() ??
    Promise.resolve(typeof window !== 'undefined' ? window.location.reload() : undefined),
  toggleDevTools: () => window.workbuddy?.toggleDevTools() ?? Promise.resolve(),
  editAction: (action: 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll') => {
    if (window.workbuddy) return window.workbuddy.editAction(action);
    try {
      document.execCommand(action);
    } catch {
      // ignore
    }
    return Promise.resolve();
  },
  onWindowStateChange: (cb: (maximized: boolean) => void) =>
    window.workbuddy?.onWindowStateChange(cb) ?? (() => {}),

  async getSystemStatus(): Promise<SystemStatus> {
    if (window.workbuddy) return window.workbuddy.getSystemStatus();
    try {
      const h = await apiJson<{
        platform: string;
        appVersion?: string;
        hostname: string;
        username: string;
        arch: string;
        nodeVersion: string;
        dbPath: string;
        modelsJsonPath: string;
        mcpJsonPath?: string;
      }>('/api/health');
      return {
        platform: h.platform,
        hostname: h.hostname,
        username: h.username,
        arch: h.arch,
        nodeVersion: h.nodeVersion,
        electronVersion: 'Browser',
        appVersion: h.appVersion || '1.0.0',
        userDataPath: h.dbPath,
        dbPath: h.dbPath,
        modelsJsonPath: h.modelsJsonPath,
        mcpJsonPath: h.mcpJsonPath,
        backendUrl: await getApiBase(),
        openAtLogin: false,
        powerSaveActive: false,
        powerSaveMode: null,
        isPackaged: false,
      };
    } catch {
      return {
        platform: 'web',
        appVersion: '1.0.0',
        userDataPath: '后端离线',
        openAtLogin: false,
        powerSaveActive: false,
        powerSaveMode: null,
        isPackaged: false,
      };
    }
  },

  setPowerSave: (payload: { enabled: boolean; lockScreenMode: 'keep-awake' | 'system' }) =>
    window.workbuddy?.setPowerSave(payload) ??
    Promise.resolve({ active: false, id: null, mode: null }),

  setAutoLaunch: (enabled: boolean) =>
    window.workbuddy?.setAutoLaunch(enabled) ??
    Promise.resolve({ ok: false, enabled: false, message: '仅桌面客户端支持开机自启' }),

  setProxy: (payload: { mode: 'direct' | 'system' | 'custom'; customProxyUrl?: string }) =>
    window.workbuddy?.setProxy(payload) ??
    Promise.resolve({ ok: true, mode: payload.mode, message: '仅桌面客户端支持系统会话代理' }),

  openExternal: (url: string) => {
    if (window.workbuddy) return window.workbuddy.openExternal(url);
    window.open(url, '_blank', 'noopener,noreferrer');
    return Promise.resolve(true);
  },
  openLocalPath: (filePath: string) =>
    window.workbuddy?.openLocalPath(filePath) ?? Promise.resolve(false),
  revealLocalPath: (filePath: string) =>
    window.workbuddy?.revealLocalPath(filePath) ?? Promise.resolve(''),
  openDataDir: () => window.workbuddy?.openDataDir() ?? Promise.resolve(''),
  revealModelsFile: () => window.workbuddy?.revealModelsFile() ?? Promise.resolve(''),
  revealMcpFile: () => window.workbuddy?.revealMcpFile() ?? Promise.resolve(''),
  notify: (payload: { title: string; body: string }) =>
    window.workbuddy?.notify(payload) ?? Promise.resolve(false),

  // ---- File Pickers & Native Export/Import ----
  async pickFiles() {
    if (window.workbuddy) return window.workbuddy.pickFiles();
    return new Promise<Array<{ name: string; path: string; size: number; content: string }>>(
      (resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.multiple = true;
        input.onchange = async () => {
          const list = Array.from(input.files || []);
          const loaded = await Promise.all(
            list.map(
              (file) =>
                new Promise<{ name: string; path: string; size: number; content: string }>((res) => {
                  const reader = new FileReader();
                  reader.onload = () =>
                    res({
                      name: file.name,
                      path: file.name,
                      size: file.size,
                      content: String(reader.result || '').slice(0, 45000),
                    });
                  reader.readAsText(file);
                })
            )
          );
          resolve(loaded);
        };
        input.click();
      }
    );
  },

  pickFolder: () => window.workbuddy?.pickFolder() ?? Promise.resolve(null),

  async saveHtmlArtifact(defaultName: string, html: string) {
    if (window.workbuddy) return window.workbuddy.saveHtmlArtifact(defaultName, html);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = defaultName.endsWith('.html') ? defaultName : `${defaultName}.html`;
    a.click();
    URL.revokeObjectURL(url);
    return a.download;
  },

  async saveMarkdownFile(defaultName: string, markdown: string) {
    if (window.workbuddy) return window.workbuddy.saveMarkdownFile(defaultName, markdown);
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = defaultName.endsWith('.md') ? defaultName : `${defaultName}.md`;
    a.click();
    URL.revokeObjectURL(url);
    return a.download;
  },

  async exportBackup() {
    const snapshot = await apiJson<unknown>('/api/backup/export');
    if (window.workbuddy) return window.workbuddy.exportBackup(snapshot);
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `workbuddy-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    return a.download;
  },

  async pickAndImportBackup(): Promise<{
    ok: boolean;
    importedTasks: number;
    importedMemories: number;
    importedSkills: number;
    importedMcp: number;
    importedModels: number;
  } | null> {
    let snapshot: Record<string, unknown> | null = null;
    if (window.workbuddy) {
      snapshot = await window.workbuddy.pickBackupJson();
    } else {
      snapshot = await new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json';
        input.onchange = () => {
          const file = input.files?.[0];
          if (!file) return resolve(null);
          const reader = new FileReader();
          reader.onload = () => {
            try {
              resolve(JSON.parse(String(reader.result || '{}')));
            } catch {
              resolve(null);
            }
          };
          reader.readAsText(file);
        };
        input.click();
      });
    }
    if (!snapshot) return null;
    return apiJson('/api/backup/import', {
      method: 'POST',
      body: JSON.stringify(snapshot),
    });
  },

  onExternalFileOpen: (
    cb: (file: { name: string; path: string; size: number; content: string }) => void
  ) => window.workbuddy?.onExternalFileOpen(cb) ?? (() => {}),

  // ---- Real SQLite HTTP/SSE Backend APIs ----
  bootstrap: () => apiJson<BackendBootstrapPayload>('/api/bootstrap'),
  saveSettingsPatch: (patch: Record<string, unknown>) =>
    apiJson<{ ok: boolean }>('/api/settings', { method: 'PATCH', body: JSON.stringify(patch) }),

  // Tasks & Messages
  createTask: (
    title?: string,
    groupId?: string | null,
    opts?: {
      assistantId?: string;
      assistantName?: string;
      assistantSystemPrompt?: string;
      workspaceDir?: string;
    }
  ) =>
    apiJson<TaskItem>('/api/tasks', {
      method: 'POST',
      body: JSON.stringify({ title, groupId: groupId ?? null, ...(opts || {}) }),
    }),
  updateTask: (
    id: string,
    patch: {
      title?: string;
      groupId?: string | null;
      pinned?: boolean;
      archived?: boolean;
      pinOrder?: number;
      status?: string;
      assistantId?: string | null;
      assistantName?: string | null;
      assistantSystemPrompt?: string | null;
      plan?: TaskPlan | null;
      workspaceDir?: string | null;
    }
  ) =>
    apiJson<{ ok: boolean; task: TaskItem }>(`/api/tasks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteTask: (id: string) =>
    apiJson<{ ok: boolean }>(`/api/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  searchTasks: (q: string) =>
    apiJson<{ results: Array<{ id: string; title: string; snippet: string; updatedAt: number }> }>(
      `/api/tasks/search?q=${encodeURIComponent(q)}`
    ),
  truncateMessagesFrom: (taskId: string, fromMessageId: string) =>
    apiJson<{ ok: boolean; task: TaskItem }>(
      `/api/tasks/${encodeURIComponent(taskId)}/truncate`,
      { method: 'POST', body: JSON.stringify({ fromMessageId }) }
    ),
  compactTask: (taskId: string, modelRefId?: string, keepRecent = 2) =>
    apiJson<{
      ok: boolean;
      task: TaskItem | null;
      compactedNow: number;
      beforeTokens: number;
      afterTokens: number;
      savedTokens: number;
      message: string;
      usageSummary?: UsageSummary;
    }>(`/api/tasks/${encodeURIComponent(taskId)}/compact`, {
      method: 'POST',
      body: JSON.stringify({ modelRefId, keepRecent }),
    }),
  clearTaskSummary: (taskId: string) =>
    apiJson<{ ok: boolean; task: TaskItem | null }>(
      `/api/tasks/${encodeURIComponent(taskId)}/summary`,
      { method: 'DELETE' }
    ),
  updateMessagePatch: (
    id: string,
    patch: { thinkingExpanded?: boolean; feedback?: 'up' | 'down' | null }
  ) =>
    apiJson<{ ok: boolean }>(`/api/messages/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteMessage: (id: string) =>
    apiJson<{ ok: boolean }>(`/api/messages/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Groups
  createGroup: (
    name: string,
    opts?: { folders?: string[]; primaryFolder?: string | null; pinned?: boolean }
  ) =>
    apiJson<TaskGroup>('/api/groups', {
      method: 'POST',
      body: JSON.stringify({ name, ...(opts || {}) }),
    }),
  updateGroup: (
    id: string,
    patch: {
      name?: string;
      folders?: string[];
      primaryFolder?: string | null;
      pinned?: boolean;
      sortOrder?: number;
      collapsed?: boolean;
    }
  ) =>
    apiJson<{ ok: boolean; group?: TaskGroup }>(`/api/groups/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  reorderGroups: (orderedIds: string[]) =>
    apiJson<{ ok: boolean; groups: TaskGroup[] }>('/api/groups/reorder', {
      method: 'POST',
      body: JSON.stringify({ orderedIds }),
    }),
  deleteGroup: (id: string) =>
    apiJson<{ ok: boolean }>(`/api/groups/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Models & Real Local Probing
  saveModel: (entry: CustomModelEntry) =>
    apiJson<{ ok: boolean; model: CustomModelEntry; models: CustomModelEntry[] }>('/api/models', {
      method: 'POST',
      body: JSON.stringify(entry),
    }),
  saveModelsBatch: (entries: CustomModelEntry[]) =>
    apiJson<{
      ok: boolean;
      addedCount: number;
      savedModels: CustomModelEntry[];
      models: CustomModelEntry[];
    }>('/api/models/batch', {
      method: 'POST',
      body: JSON.stringify({ models: entries }),
    }),
  deleteModel: (id: string) =>
    apiJson<{ ok: boolean; models: CustomModelEntry[] }>(
      `/api/models/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),
  reloadModelsFile: () =>
    apiJson<{ ok: boolean; models: CustomModelEntry[] }>('/api/models/reload', { method: 'POST' }),
  detectLocalModels: () =>
    apiJson<{
      ok: boolean;
      added: number;
      ollamaDetected: boolean;
      lmStudioDetected: boolean;
      envKeysDetected: string[];
      models: CustomModelEntry[];
    }>('/api/models/detect-local', { method: 'POST' }),
  testConnection: (config: {
    baseUrl: string;
    apiKey: string;
    model: string;
    apiFormat?: ApiFormat;
    modelConfigId?: string;
  }) =>
    apiJson<{ ok: boolean; latencyMs?: number; message: string; models?: CustomModelEntry[] }>(
      '/api/models/test',
      {
        method: 'POST',
        body: JSON.stringify(config),
      }
    ),
  fetchModels: (config: { baseUrl: string; apiKey: string; apiFormat?: ApiFormat }) =>
    apiJson<{ ok: boolean; models: string[]; message: string }>('/api/models/discover', {
      method: 'POST',
      body: JSON.stringify(config),
    }),

  // Skills (SKILL.md Packages + Marketplace + AI Generator + Project Memory)
  listSkills: (workspaceDir?: string) => {
    const q =
      typeof workspaceDir === 'string'
        ? `?workspaceDir=${encodeURIComponent(workspaceDir)}`
        : '';
    return apiJson<{
      skills: SkillDefinition[];
      skillsDir?: string;
      marketplace?: MarketplaceSkillItem[];
    }>(`/api/skills${q}`);
  },
  saveSkill: (data: {
    id?: string;
    name?: string;
    slug?: string;
    command?: string;
    label?: string;
    displayName?: string;
    description: string;
    triggers?: string[];
    systemPrompt?: string;
    body?: string;
    rawMarkdown?: string;
    category?: string;
    scope?: 'global' | 'workspace';
    workspaceDir?: string;
    confirmHighRisk?: boolean;
    enabled?: boolean;
  }) =>
    apiJson<{
      ok: boolean;
      requiresConfirmation?: boolean;
      safety?: { safe: boolean; riskLevel: 'low' | 'medium' | 'high'; warnings: string[] };
      error?: string;
      skill?: SkillDefinition;
      skills?: SkillDefinition[];
      marketplace?: MarketplaceSkillItem[];
    }>('/api/skills', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  installMarketplaceSkill: (slug: string, scope: 'global' | 'workspace' = 'global', workspaceDir?: string) =>
    apiJson<{
      ok: boolean;
      skill?: SkillDefinition;
      skills: SkillDefinition[];
      marketplace: MarketplaceSkillItem[];
    }>('/api/skills/install-marketplace', {
      method: 'POST',
      body: JSON.stringify({ slug, scope, workspaceDir }),
    }),
  aiGenerateSkill: (requirement: string, modelRefId?: string) =>
    apiJson<{
      ok: boolean;
      error?: string;
      draft?: {
        name: string;
        displayName: string;
        description: string;
        category: string;
        triggers: string[];
        body: string;
        rawMarkdown: string;
      };
    }>('/api/skills/ai-generate', {
      method: 'POST',
      body: JSON.stringify({ requirement, modelRefId }),
    }),
  toggleSkill: (id: string, enabled: boolean, workspaceDir?: string) =>
    apiJson<{ ok: boolean; skills: SkillDefinition[]; marketplace?: MarketplaceSkillItem[] }>(
      `/api/skills/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ enabled, workspaceDir }),
      }
    ),
  deleteSkill: (id: string, workspaceDir?: string) => {
    const q =
      typeof workspaceDir === 'string'
        ? `?workspaceDir=${encodeURIComponent(workspaceDir)}`
        : '';
    return apiJson<{ ok: boolean; skills: SkillDefinition[]; marketplace?: MarketplaceSkillItem[] }>(
      `/api/skills/${encodeURIComponent(id)}${q}`,
      { method: 'DELETE' }
    );
  },
  getProjectMemory: (workspaceDir?: string) => {
    const q =
      typeof workspaceDir === 'string'
        ? `?workspaceDir=${encodeURIComponent(workspaceDir)}`
        : '';
    return apiJson<ProjectMemoryInfo>(`/api/project-memory${q}`);
  },
  saveProjectMemory: (workspaceDir: string, content: string) =>
    apiJson<{ ok: boolean } & ProjectMemoryInfo>('/api/project-memory', {
      method: 'PUT',
      body: JSON.stringify({ workspaceDir, content }),
    }),

  // MCP Servers
  listMcpServers: (workspaceDir?: string) => {
    const q =
      typeof workspaceDir === 'string'
        ? `?workspaceDir=${encodeURIComponent(workspaceDir)}`
        : '';
    return apiJson<{
      filePath: string;
      servers: McpServerConfig[];
      statuses: McpServerRuntimeStatus[];
    }>(`/api/mcp${q}`);
  },
  saveMcpServer: (server: Partial<McpServerConfig> & { name: string; workspaceDir?: string }) =>
    apiJson<{
      ok: boolean;
      server: McpServerConfig;
      servers: McpServerConfig[];
      statuses: McpServerRuntimeStatus[];
    }>('/api/mcp', {
      method: 'POST',
      body: JSON.stringify(server),
    }),
  importMcpJson: (jsonText: string, scope: 'user' | 'project' = 'user', workspaceDir?: string) =>
    apiJson<{
      ok: boolean;
      importedCount: number;
      error?: string;
      servers: McpServerConfig[];
      statuses: McpServerRuntimeStatus[];
    }>('/api/mcp/import-json', {
      method: 'POST',
      body: JSON.stringify({ jsonText, scope, workspaceDir }),
    }),
  testMcpTool: (serverId: string, toolName: string, args: Record<string, unknown> = {}) =>
    apiJson<{
      ok: boolean;
      output: string;
      durationMs: number;
      statuses: McpServerRuntimeStatus[];
    }>(`/api/mcp/${encodeURIComponent(serverId)}/test-tool`, {
      method: 'POST',
      body: JSON.stringify({ toolName, args }),
    }),
  deleteMcpServer: (id: string, workspaceDir?: string) => {
    const q =
      typeof workspaceDir === 'string'
        ? `?workspaceDir=${encodeURIComponent(workspaceDir)}`
        : '';
    return apiJson<{
      ok: boolean;
      servers: McpServerConfig[];
      statuses: McpServerRuntimeStatus[];
    }>(`/api/mcp/${encodeURIComponent(id)}${q}`, { method: 'DELETE' });
  },
  connectMcpServer: (id: string) =>
    apiJson<{
      ok: boolean;
      status: McpServerRuntimeStatus;
      statuses: McpServerRuntimeStatus[];
    }>(`/api/mcp/${encodeURIComponent(id)}/connect`, { method: 'POST' }),
  reloadMcpFile: () =>
    apiJson<{
      ok: boolean;
      servers: McpServerConfig[];
      statuses: McpServerRuntimeStatus[];
    }>('/api/mcp/reload', { method: 'POST' }),

  // Knowledge Base (RAG)
  listKnowledgeDocs: () => apiJson<{ docs: KnowledgeDocument[] }>('/api/knowledge/docs'),
  searchKnowledge: (q: string, topK = 8) =>
    apiJson<{ query: string; hits: KnowledgeSearchHit[] }>(
      `/api/knowledge/search?q=${encodeURIComponent(q)}&topK=${topK}`
    ),
  indexKnowledgeNote: (title: string, content: string) =>
    apiJson<{ ok: boolean; doc: KnowledgeDocument; docs: KnowledgeDocument[] }>(
      '/api/knowledge/index-note',
      {
        method: 'POST',
        body: JSON.stringify({ title, content }),
      }
    ),
  indexKnowledgeFile: (payload: { filePath: string; title?: string; content?: string }) =>
    apiJson<{ ok: boolean; doc?: KnowledgeDocument; skipped?: boolean; error?: string; docs: KnowledgeDocument[] }>(
      '/api/knowledge/index-file',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  indexKnowledgeFolder: (dirPath?: string) =>
    apiJson<{
      ok: boolean;
      indexed: number;
      skipped: number;
      failed: number;
      totalDocs: number;
      docs: KnowledgeDocument[];
    }>('/api/knowledge/index-folder', {
      method: 'POST',
      body: JSON.stringify({ dirPath }),
    }),
  deleteKnowledgeDoc: (id: string) =>
    apiJson<{ ok: boolean; docs: KnowledgeDocument[] }>(
      `/api/knowledge/docs/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  // Real SSE Streaming Chat
  async streamChat(
    payload: {
      requestId: string;
      taskId: string;
      userText: string;
      modelRefId: string;
      auxiliaryModelRefId?: string;
      permissionMode: PermissionMode;
      agentMode?: 'goal' | 'plan';
      workspaceDir: string;
      activeConnectors: string[];
      deepThinkingEnabled: boolean;
      thinkingIntensity?: 'off' | 'low' | 'high' | 'max';
      autoExpandThinking: boolean;
      temperature: number;
      customSystemPrompt?: string;
      extraSystemPrompt?: string;
      skillCommand?: string;
      skillSystemPrompt?: string;
      contextFiles?: Array<{ name: string; path: string; content: string }>;
    },
    onEvent: (event: BackendStreamEvent) => void
  ): Promise<void> {
    const base = await getApiBase();
    const ctrl = new AbortController();
    activeFetchControllers.set(payload.requestId, ctrl);

    try {
      const res = await fetch(`${base}/api/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });

      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => '');
        onEvent({
          requestId: payload.requestId,
          type: 'error',
          error: `无法连接本地后端 (${res.status}): ${errText.slice(0, 160)}`,
        });
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buf = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });

        const lines = buf.split(/\r?\n/);
        buf = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const jsonStr = trimmed.slice(5).trim();
          if (!jsonStr) continue;
          try {
            const ev = JSON.parse(jsonStr) as BackendStreamEvent;
            onEvent(ev);
          } catch {
            // ignore malformed SSE chunk
          }
        }
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        onEvent({ requestId: payload.requestId, type: 'done' });
      } else {
        onEvent({
          requestId: payload.requestId,
          type: 'error',
          error: err instanceof Error ? err.message : '后端连接中断',
        });
      }
    } finally {
      activeFetchControllers.delete(payload.requestId);
    }
  },

  async abortStream(requestId: string) {
    const ctrl = activeFetchControllers.get(requestId);
    if (ctrl) {
      ctrl.abort();
      activeFetchControllers.delete(requestId);
    }
    try {
      await apiJson('/api/chat/abort', { method: 'POST', body: JSON.stringify({ requestId }) });
    } catch {
      // ignore
    }
    return true;
  },

  approveToolCall: (callId: string, approved: boolean) =>
    apiJson<{ ok: boolean }>('/api/tools/approve', {
      method: 'POST',
      body: JSON.stringify({ callId, approved }),
    }),

  // Auxiliary Model APIs
  enhancePrompt: (prompt: string, modelRefId?: string) =>
    apiJson<{ ok: boolean; enhanced: string; error?: string }>('/api/aux/enhance', {
      method: 'POST',
      body: JSON.stringify({ prompt, modelRefId }),
    }),
  extractMemory: (text: string, modelRefId?: string) =>
    apiJson<{ ok: boolean; memory: MemoryItem | null }>('/api/aux/extract-memory', {
      method: 'POST',
      body: JSON.stringify({ text, modelRefId }),
    }),

  // Memories / Assistants / Jobs / Usage / Workspace
  addMemory: (content: string, category: MemoryItem['category']) =>
    apiJson<MemoryItem>('/api/memories', {
      method: 'POST',
      body: JSON.stringify({ content, category }),
    }),
  toggleMemory: (id: string, enabled: boolean) =>
    apiJson<{ ok: boolean }>(`/api/memories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),
  deleteMemory: (id: string) =>
    apiJson<{ ok: boolean }>(`/api/memories/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  addAssistant: (data: { name: string; tagline: string; systemPrompt: string }) =>
    apiJson<AssistantPersona>('/api/assistants', { method: 'POST', body: JSON.stringify(data) }),
  updateAssistant: (
    id: string,
    patch: { name?: string; tagline?: string; systemPrompt?: string }
  ) =>
    apiJson<{ ok: boolean; assistant: AssistantPersona | null }>(
      `/api/assistants/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),
  deleteAssistant: (id: string) =>
    apiJson<{ ok: boolean }>(`/api/assistants/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  addJob: (data: {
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
  }) => apiJson<ScheduledJob>('/api/jobs', { method: 'POST', body: JSON.stringify(data) }),
  updateJob: (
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
  ) =>
    apiJson<{ ok: boolean }>(`/api/jobs/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteJob: (id: string) =>
    apiJson<{ ok: boolean }>(`/api/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  saveArtifact: (data: {
    taskId: string;
    messageId?: string;
    title: string;
    language: 'html' | 'svg' | 'markdown' | 'code';
    code: string;
  }) =>
    apiJson<ArtifactItem>('/api/artifacts', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  getUsageSummary: () => apiJson<UsageSummary>('/api/usage'),

  async listWorkspaceFiles(dirPath?: string) {
    const q = typeof dirPath === 'string' ? `?dir=${encodeURIComponent(dirPath)}` : '';
    const res = await apiJson<{
      root: string;
      files: Array<{ name: string; path: string; relativePath: string; size: number }>;
    }>(`/api/workspace/files${q}`);
    return res.files;
  },

  readLocalFile: (filePath: string) =>
    apiJson<{ name: string; path: string; content: string }>('/api/workspace/read', {
      method: 'POST',
      body: JSON.stringify({ filePath }),
    }),

  resetBackendData: () => apiJson<{ ok: boolean }>('/api/backup/reset', { method: 'POST' }),

  getBackendLogs: (limit = 120) =>
    apiJson<{
      logFilePath: string;
      entries: Array<{
        ts: string;
        level: 'INFO' | 'WARN' | 'ERROR';
        scope: string;
        message: string;
        meta?: Record<string, unknown>;
      }>;
    }>(`/api/logs?limit=${limit}`),
  clearBackendLogs: () => apiJson<{ ok: boolean }>('/api/logs', { method: 'DELETE' }),
};
