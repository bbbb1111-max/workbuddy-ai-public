export type PermissionMode = 'readonly' | 'ask' | 'full';
export type ThinkingIntensity = 'off' | 'low' | 'high' | 'max';
export type AgentMode = 'goal' | 'plan';
export type ApiFormat = 'openai' | 'anthropic';
export type McpTransport = 'stdio' | 'sse' | 'streamableHttp' | 'http';
export type McpScope = 'user' | 'project';

export type NavTab =
  | 'chat'
  | 'assistant'
  | 'skills'
  | 'schedule'
  | 'knowledge'
  | 'discover';

export type TaskStatus = 'idle' | 'running' | 'unread' | 'done';

export type ThemeMode = 'dark' | 'light' | 'system';

export type SettingsTab =
  | 'general'
  | 'profile'
  | 'usage'
  | 'appearance'
  | 'shortcuts'
  | 'personalize'
  | 'memory'
  | 'agent'
  | 'models'
  | 'assistant'
  | 'sandbox'
  | 'system'
  | 'chatflow'
  | 'migration';

export interface ContextFile {
  id: string;
  name: string;
  path: string;
  size?: number;
  content: string;
}

export interface ArtifactItem {
  id: string;
  taskId?: string;
  messageId?: string;
  title: string;
  language: 'html' | 'svg' | 'markdown' | 'code';
  filePath?: string;
  byteSize?: number;
  code: string;
  createdAt: number;
}

export interface ToolCallRecord {
  callId: string;
  name: string;
  args: Record<string, unknown>;
  status: 'pending_approval' | 'running' | 'completed' | 'rejected' | 'error';
  summary: string;
  output?: string;
  durationMs?: number;
  serverName?: string;
}

export interface TaskPlanStep {
  id: string;
  title: string;
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  note?: string;
}

export interface TaskPlan {
  goal: string;
  status: 'draft' | 'approved' | 'executing' | 'completed';
  updatedAt: number;
  steps: TaskPlanStep[];
}

export interface MemoryItem {
  id: string;
  content: string;
  category: '偏好' | '项目' | '规范';
  enabled: boolean;
  createdAt: number;
}

export interface AssistantPersona {
  id: string;
  name: string;
  tagline: string;
  systemPrompt: string;
  builtIn?: boolean;
  createdAt?: number;
}

export interface SkillDefinition {
  id: string;
  name?: string;
  command: string;
  label: string;
  description: string;
  triggers?: string[];
  systemPrompt: string;
  rawMarkdown?: string;
  category?: string;
  enabled: boolean;
  builtIn?: boolean;
  source?: 'builtin' | 'custom' | 'workspace' | 'global';
  filePath?: string;
  dirPath?: string;
  resourceFiles?: string[];
  createdAt?: number;
}

export interface MarketplaceSkillItem {
  slug: string;
  displayName: string;
  description: string;
  category: string;
  triggers: string[];
  author: string;
  featured?: boolean;
  installed?: boolean;
  body: string;
}

export interface SkillCommand {
  command: string;
  name?: string;
  label: string;
  description: string;
  systemPrompt: string;
  id?: string;
  source?: 'builtin' | 'custom' | 'workspace' | 'global';
}

export interface McpServerConfig {
  id: string;
  name: string;
  description?: string;
  transport: McpTransport;
  scope?: McpScope;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  timeout?: number;
  enabled: boolean;
  createdAt?: number;
}

export interface McpServerRuntimeStatus {
  id: string;
  name: string;
  enabled: boolean;
  transport: McpTransport;
  scope?: McpScope;
  connected: boolean;
  toolCount: number;
  tools: Array<{
    name: string;
    description: string;
    inputSchema?: Record<string, unknown>;
  }>;
  lastError?: string;
}

export interface KnowledgeDocument {
  id: string;
  title: string;
  filePath?: string;
  sourceType: 'file' | 'note' | 'workspace';
  charCount: number;
  chunkCount: number;
  updatedAt: number;
  createdAt: number;
}

export interface KnowledgeSearchHit {
  chunkId: string;
  docId: string;
  docTitle: string;
  filePath?: string;
  chunkIndex: number;
  score: number;
  snippet: string;
}

export interface ScheduledJob {
  id: string;
  name: string;
  prompt: string;
  scheduleType: 'interval' | 'daily' | 'weekly';
  intervalMinutes: number;
  cronTime?: string; // HH:mm
  weekday?: number; // 0-6 (Sun-Sat)
  scheduleLabel: string;
  workspaceDir?: string;
  permissionMode: 'readonly' | 'full';
  modelRefId?: string;
  enabled: boolean;
  lastRunAt?: number;
  nextRunAt?: number;
  lastTaskId?: string;
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  taskId?: string;
  read: boolean;
  createdAt: number;
}

export interface Message {
  id: string;
  taskId?: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  thinkingExpanded?: boolean;
  isStreaming?: boolean;
  statusText?: string;
  durationSec?: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  finishReason?: string;
  feedback?: 'up' | 'down' | null;
  model?: string;
  createdAt: number;
  contextFiles?: Array<{ name: string; path: string }>;
  skillCommand?: string;
  toolCalls?: ToolCallRecord[];
  deliveredArtifacts?: ArtifactItem[];
  error?: string;
}

export interface TaskItem {
  id: string;
  title: string;
  groupId?: string | null;
  pinned?: boolean;
  archived?: boolean;
  pinOrder?: number;
  status: TaskStatus;
  updatedAt: number;
  assistantId?: string;
  assistantName?: string;
  assistantSystemPrompt?: string;
  plan?: TaskPlan | null;
  workspaceDir?: string;
  contextSummary?: string;
  compactedBeforeTs?: number;
  compactedCount?: number;
  messages: Message[];
  artifacts: ArtifactItem[];
}

export interface TaskGroup {
  id: string;
  name: string;
  folders: string[];
  primaryFolder: string | null;
  pinned: boolean;
  sortOrder: number;
  collapsed?: boolean;
  createdAt?: number;
}

export type ModelFamily =
  | 'balanced'
  | 'extreme'
  | 'hy'
  | 'deepseek'
  | 'minimax'
  | 'glm'
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'qwen'
  | 'ollama'
  | 'custom';

export interface CustomModelEntry {
  id: string;
  modelId: string;
  displayName: string;
  vendorId: string;
  vendorName: string;
  baseUrl: string;
  apiKey: string;
  apiFormat?: ApiFormat;
  supportsThinking?: boolean;
  supportsTools?: boolean;
  contextWindow?: number;
  maxOutputTokens?: number;
  source?: 'manual' | 'ollama' | 'lmstudio' | 'env';
  lastTestOk?: boolean | null;
  lastTestLatencyMs?: number | null;
  lastTestMessage?: string | null;
  lastTestedAt?: number | null;
  createdAt?: number;
}

export interface VendorPreset {
  id: string;
  label: string;
  shortName: string;
  baseUrl: string;
  apiFormat: ApiFormat;
  requiresKey: boolean;
  docsUrl: string;
  modelIdHint?: string;
  suggestedModels: string[];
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

export interface UserPreferences {
  language: 'zh-CN' | 'en-US';
  fontSizeStep: number;
  linkOpenMode: 'builtin' | 'browser';
  lockScreenMode: 'keep-awake' | 'system';
  preventSleep: boolean;
  autoLaunch: boolean;
  networkProxy: 'direct' | 'system' | 'custom';
  customProxyUrl: string;
  theme: ThemeMode;
  sendOnEnter: boolean;
  autoExpandThinking: boolean;
  deepThinkingEnabled: boolean;
  thinkingIntensity: ThinkingIntensity;
  autoScrollOnStream: boolean;
  notifyOnComplete: boolean;
  customSystemPrompt: string;
  temperature: number;
  browserSandboxScripts: boolean;
  browserAutoPreview: boolean;
  hideOtherSectionsInRecent: boolean;
  sidebarSectionOrder: 'recent-first' | 'groups-first';
  hideEmptyGroups: boolean;
}

export interface SystemStatus {
  platform: string;
  hostname?: string;
  username?: string;
  arch?: string;
  electronVersion?: string;
  nodeVersion?: string;
  appVersion: string;
  userDataPath: string;
  dbPath?: string;
  modelsJsonPath?: string;
  mcpJsonPath?: string;
  backendUrl?: string;
  openAtLogin: boolean;
  powerSaveActive: boolean;
  powerSaveMode: string | null;
  isPackaged: boolean;
}

export interface AppSettings {
  selectedModel: string;
  auxiliaryModelId: string;
  permissionMode: PermissionMode;
  agentMode: AgentMode;
  workspaceDir: string;
  recentProjects: string[];
  activeConnectors: string[];
  userName: string;
  preferences: UserPreferences;
}

export interface ProjectMemoryInfo {
  exists: boolean;
  filePath: string;
  fileName: string;
  content: string;
}

export interface BackendBootstrapPayload {
  username: string;
  appVersion?: string;
  dbPath: string;
  modelsJsonPath: string;
  mcpJsonPath?: string;
  skillsDir?: string;
  artifactsDir: string;
  defaultWorkspaceDir?: string;
  groups: TaskGroup[];
  tasks: TaskItem[];
  models: CustomModelEntry[];
  memories: MemoryItem[];
  assistants: AssistantPersona[];
  skills: SkillDefinition[];
  marketplaceSkills?: MarketplaceSkillItem[];
  mcpServers: McpServerConfig[];
  mcpStatuses: McpServerRuntimeStatus[];
  knowledgeDocs: KnowledgeDocument[];
  scheduledJobs: ScheduledJob[];
  usage: UsageSummary;
  settings: Record<string, unknown>;
}
