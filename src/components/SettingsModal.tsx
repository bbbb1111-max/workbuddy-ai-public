import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Search,
  Settings,
  User,
  BarChart3,
  Palette,
  Keyboard,
  Sliders,
  Lightbulb,
  Bot,
  Boxes,
  Sparkles,
  FileCode2,
  Activity,
  MessageSquareText,
  ArrowLeftRight,
  FolderOpen,
  Sun,
  Moon,
  Monitor,
  Download,
  Upload,
  RotateCcw,
  Plus,
  Trash2,
  Save,
} from 'lucide-react';
import type {
  AppSettings,
  AssistantPersona,
  CustomModelEntry,
  MemoryItem,
  ProjectMemoryInfo,
  SettingsTab,
  SystemStatus,
  TaskItem,
  ThemeMode,
  UsageSummary,
  UserPreferences,
} from '../types';
import { FONT_SIZE_MAP } from '../data/defaults';
import { bridge } from '../services/bridge';
import { CuteUserAvatar } from './UserProfilePopover';
import { ModelSettingsPane } from './ModelSettingsPane';
import { DarkSelect } from './DarkSelect';

interface SettingsModalProps {
  initialTab: SettingsTab;
  settings: AppSettings;
  models: CustomModelEntry[];
  memories: MemoryItem[];
  assistants: AssistantPersona[];
  taskCount: number;
  archivedTasks?: TaskItem[];
  onRestoreArchivedTask?: (taskId: string) => void;
  onDeleteTask?: (taskId: string) => void;
  usage: UsageSummary;
  onUpdateSettings: (next: AppSettings) => void;
  onModelsChanged: (nextModels: CustomModelEntry[], selectModelId?: string) => void;
  onDetectLocalModels: () => Promise<void>;
  onAddMemory: (content: string, category: MemoryItem['category']) => Promise<void>;
  onToggleMemory: (id: string, enabled: boolean) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
  onImportBackupDone: () => Promise<void>;
  onResetAllData: () => Promise<void>;
  onShowToast: (msg: string) => void;
  onClose: () => void;
}

interface NavMeta {
  id: SettingsTab;
  label: string;
  section: '设置' | '功能' | '数据与安全';
  icon: React.ReactNode;
  badge?: string;
  keywords: string;
}

const NAV_LIST: NavMeta[] = [
  {
    id: 'general',
    label: '通用',
    section: '设置',
    icon: <Settings className="w-4 h-4" />,
    keywords: '语言 字体大小 链接 锁屏 休眠 开机 自启动 代理 技能 常规 权限',
  },
  {
    id: 'profile',
    label: '个人主页',
    section: '设置',
    icon: <User className="w-4 h-4" />,
    keywords: '账号 昵称 头像 个人',
  },
  {
    id: 'usage',
    label: '用量统计',
    section: '设置',
    icon: <BarChart3 className="w-4 h-4" />,
    keywords: '用量 token 统计 消耗 请求 账单',
  },
  {
    id: 'appearance',
    label: '外观',
    section: '设置',
    icon: <Palette className="w-4 h-4" />,
    keywords: '主题 深色 浅色 字体 视觉 外观',
  },
  {
    id: 'shortcuts',
    label: '快捷键',
    section: '设置',
    icon: <Keyboard className="w-4 h-4" />,
    keywords: '快捷键 热键 ctrl 键盘',
  },
  {
    id: 'personalize',
    label: '个性化',
    section: '功能',
    icon: <Sliders className="w-4 h-4" />,
    keywords: '个性 风格 提示词 system prompt 温度 temperature',
  },
  {
    id: 'memory',
    label: '记忆与进化',
    section: '功能',
    icon: <Lightbulb className="w-4 h-4" />,
    keywords: '记忆 进化 上下文 偏好',
  },
  {
    id: 'agent',
    label: '智能体',
    section: '功能',
    icon: <Bot className="w-4 h-4" />,
    keywords: '智能体 agent 权限 工作区 目录',
  },
  {
    id: 'models',
    label: '模型',
    section: '功能',
    icon: <Boxes className="w-4 h-4" />,
    keywords: '模型 api key baseurl deepseek openai ollama 演示 通义千问 网关 服务商',
  },
  {
    id: 'assistant',
    label: '助理',
    section: '功能',
    icon: <Sparkles className="w-4 h-4" />,
    keywords: '助理 角色 预设',
  },
  {
    id: 'sandbox',
    label: '预览沙箱',
    section: '功能',
    icon: <FileCode2 className="w-4 h-4" />,
    keywords: '预览 沙箱 iframe html svg 脚本',
  },
  {
    id: 'system',
    label: '系统与运行状态',
    section: '功能',
    icon: <Activity className="w-4 h-4" />,
    keywords: '系统 运行环境 后端 状态 电源 node electron',
  },
  {
    id: 'chatflow',
    label: '对话流',
    section: '功能',
    icon: <MessageSquareText className="w-4 h-4" />,
    keywords: '对话 流式 深度思考 回车 发送 滚动 通知',
  },
  {
    id: 'migration',
    label: '电脑数据迁移',
    section: '数据与安全',
    icon: <ArrowLeftRight className="w-4 h-4" />,
    keywords: '数据 迁移 导入 导出 备份 重置 目录',
  },
];

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}> = ({ checked, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={() => onChange(!checked)}
    className={`relative w-10 h-[22px] rounded-full transition-colors duration-200 shrink-0 cursor-pointer active:scale-[0.96] ${
      checked ? 'bg-[var(--accent-mint)]' : 'bg-[#3a3a3f]'
    }`}
  >
    <span
      className={`block w-[18px] h-[18px] rounded-full bg-white shadow-sm transition-transform duration-200 ${
        checked ? 'translate-x-[20px]' : 'translate-x-[2px]'
      }`}
    />
  </button>
);

const NativeSelect: React.FC<{
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (val: string) => void;
  widthClass?: string;
}> = ({ value, options, onChange, widthClass = 'w-[144px]' }) => (
  <DarkSelect
    size="sm"
    value={value}
    options={options}
    onChange={onChange}
    className={`${widthClass} shrink-0`}
  />
);

const SettingGroup: React.FC<{
  title: string;
  rightMeta?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, rightMeta, children }) => (
  <div>
    <div className="flex items-center justify-between mb-2 px-0.5">
      <span className="text-[12px] font-medium text-[var(--text-muted)]">{title}</span>
      {rightMeta}
    </div>
    <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)]">
      {children}
    </div>
  </div>
);

const SettingRow: React.FC<{
  title: string;
  desc?: string;
  control: React.ReactNode;
}> = ({ title, desc, control }) => (
  <div className="px-4 py-3.5 flex items-center justify-between gap-6">
    <div className="min-w-0 flex-1">
      <div className="text-[13.5px] text-[var(--text-primary)] font-normal leading-snug">
        {title}
      </div>
      {desc && (
        <div className="text-[12px] text-[var(--text-muted)] mt-1 leading-relaxed">{desc}</div>
      )}
    </div>
    <div className="shrink-0">{control}</div>
  </div>
);

export const SettingsModal: React.FC<SettingsModalProps> = ({
  initialTab,
  settings,
  models,
  memories,
  assistants,
  taskCount,
  archivedTasks = [],
  onRestoreArchivedTask,
  onDeleteTask,
  usage,
  onUpdateSettings,
  onModelsChanged,
  onDetectLocalModels,
  onAddMemory,
  onToggleMemory,
  onDeleteMemory,
  onImportBackupDone,
  onResetAllData,
  onShowToast,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [sysStatus, setSysStatus] = useState<SystemStatus | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [newMemoryText, setNewMemoryText] = useState('');
  const [newMemoryCat, setNewMemoryCat] = useState<MemoryItem['category']>('偏好');
  const [projectMem, setProjectMem] = useState<ProjectMemoryInfo | null>(null);
  const [projectMemDraft, setProjectMemDraft] = useState('');
  const [savingProjectMem, setSavingProjectMem] = useState(false);
  const [importingBackup, setImportingBackup] = useState(false);
  const [backendLogs, setBackendLogs] = useState<
    Array<{ ts: string; level: 'INFO' | 'WARN' | 'ERROR'; scope: string; message: string; meta?: Record<string, unknown> }>
  >([]);
  const [logFilePath, setLogFilePath] = useState('');
  const [loadingLogs, setLoadingLogs] = useState(false);

  const loadBackendLogs = async () => {
    setLoadingLogs(true);
    try {
      const res = await bridge.getBackendLogs(100);
      setBackendLogs(res.entries || []);
      setLogFilePath(res.logFilePath || '');
    } catch {
      setBackendLogs([]);
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'migration') {
      loadBackendLogs();
    } else if (activeTab === 'memory') {
      bridge
        .getProjectMemory(settings.workspaceDir)
        .then((info) => {
          setProjectMem(info);
          setProjectMemDraft(info.content || '');
        })
        .catch(() => {});
    }
  }, [activeTab, settings.workspaceDir]);

  const prefs = settings.preferences;

  useEffect(() => {
    bridge.getSystemStatus().then(setSysStatus);
  }, []);

  const refreshSystemStatus = () => {
    bridge.getSystemStatus().then(setSysStatus);
  };

  const updatePref = <K extends keyof UserPreferences>(key: K, value: UserPreferences[K]) => {
    onUpdateSettings({
      ...settings,
      preferences: { ...prefs, [key]: value },
    });
  };

  const handlePowerSaveChange = async (
    preventSleep: boolean,
    lockScreenMode: 'keep-awake' | 'system'
  ) => {
    onUpdateSettings({
      ...settings,
      preferences: { ...prefs, preventSleep, lockScreenMode },
    });
    const res = await bridge.setPowerSave({ enabled: preventSleep, lockScreenMode });
    refreshSystemStatus();
    if (preventSleep && res.active) {
      onShowToast(
        lockScreenMode === 'keep-awake'
          ? '已开启系统电源保活（熄屏保持唤醒）'
          : '已开启后台进程防挂起保活'
      );
    } else if (!preventSleep) {
      onShowToast('已释放系统防休眠电源锁');
    }
  };

  const handleAutoLaunchChange = async (enabled: boolean) => {
    const res = await bridge.setAutoLaunch(enabled);
    updatePref('autoLaunch', res.enabled);
    refreshSystemStatus();
    onShowToast(res.message);
  };

  const handleProxyChange = async (
    mode: 'direct' | 'system' | 'custom',
    customUrl?: string
  ) => {
    const targetUrl = customUrl ?? prefs.customProxyUrl;
    onUpdateSettings({
      ...settings,
      preferences: { ...prefs, networkProxy: mode, customProxyUrl: targetUrl },
    });
    if (mode !== 'custom' || targetUrl.trim()) {
      const res = await bridge.setProxy({ mode, customProxyUrl: targetUrl });
      onShowToast(res.message);
    }
  };

  const filteredNav = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return NAV_LIST;
    return NAV_LIST.filter(
      (n) => n.label.toLowerCase().includes(q) || n.keywords.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const sections: Array<'设置' | '功能' | '数据与安全'> = ['设置', '功能', '数据与安全'];
  const currentTabMeta = NAV_LIST.find((n) => n.id === activeTab);

  const handlePickWorkspace = async () => {
    const folder = await bridge.pickFolder();
    if (folder) {
      onUpdateSettings({ ...settings, workspaceDir: folder });
      onShowToast('工作区目录已更新');
    }
  };

  const handleExportBackup = async () => {
    const saved = await bridge.exportBackup();
    if (saved) {
      onShowToast(`已导出完整数据库备份：${saved}`);
    }
  };

  const handleImportBackup = async () => {
    setImportingBackup(true);
    try {
      const res = await bridge.pickAndImportBackup();
      if (res && res.ok) {
        await onImportBackupDone();
        onShowToast(
          `已导入备份：${res.importedTasks} 条任务、${res.importedMemories} 条记忆、${res.importedSkills} 个技能、${res.importedMcp} 个 MCP、${res.importedModels} 个模型`
        );
      }
    } catch (err: unknown) {
      onShowToast(err instanceof Error ? err.message : '导入备份失败，请确认 JSON 格式有效');
    } finally {
      setImportingBackup(false);
    }
  };

  const renderRightContent = () => {
    switch (activeTab) {
      case 'general':
        return (
          <div className="space-y-6">
            <SettingGroup title="常规">
              <SettingRow
                title="语言"
                control={
                  <NativeSelect
                    value={prefs.language}
                    onChange={(v) => {
                      updatePref('language', v as 'zh-CN' | 'en-US');
                      onShowToast('界面语言偏好已保存');
                    }}
                    options={[
                      { value: 'zh-CN', label: '简体中文' },
                      { value: 'en-US', label: 'English' },
                    ]}
                  />
                }
              />

              <SettingRow
                title="字体大小"
                desc={`第 5、6 档仅适用于对话区域。（当前 ${FONT_SIZE_MAP[prefs.fontSizeStep] || 14}px）`}
                control={
                  <div className="w-[216px]">
                    <div className="relative flex items-center h-6">
                      <div className="pointer-events-none absolute inset-x-1.5 flex items-center justify-between">
                        {[1, 2, 3, 4, 5, 6].map((step) => (
                          <span
                            key={step}
                            className={`w-1.5 h-1.5 rounded-full ${
                              step <= prefs.fontSizeStep
                                ? 'bg-[var(--text-secondary)]'
                                : 'bg-[var(--border-strong)]'
                            }`}
                          />
                        ))}
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={6}
                        step={1}
                        value={prefs.fontSizeStep}
                        onChange={(e) => updatePref('fontSizeStep', Number(e.target.value))}
                        aria-label="字体大小"
                        className="wb-range relative z-10 w-full"
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] mt-1">
                      <span>小</span>
                      <span className="-ml-16 text-[var(--text-secondary)]">默认</span>
                      <span>大</span>
                    </div>
                  </div>
                }
              />

              <SettingRow
                title="链接打开方式"
                desc="设置 WorkBuddy 对话中外部链接的默认打开策略。"
                control={
                  <NativeSelect
                    value={prefs.linkOpenMode}
                    onChange={(v) => {
                      updatePref('linkOpenMode', v as 'builtin' | 'browser');
                      onShowToast(
                        v === 'browser' ? '外部链接将通过系统默认浏览器打开' : '已切换为内置打开'
                      );
                    }}
                    options={[
                      { value: 'builtin', label: '内置打开' },
                      { value: 'browser', label: '默认浏览器' },
                    ]}
                  />
                }
              />
            </SettingGroup>

            <SettingGroup
              title="权限与系统集成"
              rightMeta={
                sysStatus ? (
                  <span
                    className={`text-[11px] flex items-center gap-1.5 ${
                      sysStatus.powerSaveActive
                        ? 'text-[var(--accent-mint)]'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        sysStatus.powerSaveActive
                          ? 'bg-[var(--accent-mint)]'
                          : 'bg-[var(--border-strong)]'
                      }`}
                    />
                    {sysStatus.powerSaveActive ? '系统电源保活运行中' : '系统电源未锁定'}
                  </span>
                ) : null
              }
            >
              <SettingRow
                title="允许锁屏运行"
                desc="调用系统 PowerSaveBlocker，保障远程控制与长耗时 Agent 推理不中断。"
                control={
                  <NativeSelect
                    widthClass="w-[156px]"
                    value={prefs.lockScreenMode}
                    onChange={(v) =>
                      handlePowerSaveChange(prefs.preventSleep, v as 'keep-awake' | 'system')
                    }
                    options={[
                      { value: 'keep-awake', label: '熄屏后保持唤醒' },
                      { value: 'system', label: '仅防进程挂起' },
                    ]}
                  />
                }
              />

              <SettingRow
                title="运行时防止系统休眠"
                desc="在 WorkBuddy 运行期间向操作系统申请防休眠电源锁。"
                control={
                  <ToggleSwitch
                    checked={prefs.preventSleep}
                    onChange={(v) => handlePowerSaveChange(v, prefs.lockScreenMode)}
                    ariaLabel="运行时防止系统休眠"
                  />
                }
              />

              <SettingRow
                title="开机自动启动"
                desc="开启后将写入系统登录启动项，登录桌面后自动启动 WorkBuddy。"
                control={
                  <ToggleSwitch
                    checked={prefs.autoLaunch}
                    onChange={handleAutoLaunchChange}
                    ariaLabel="开机自动启动"
                  />
                }
              />

              <div className="px-4 py-3.5 space-y-3">
                <div className="flex items-center justify-between gap-6">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] text-[var(--text-primary)] font-normal leading-snug">
                      网络代理
                    </div>
                    <div className="text-[12px] text-[var(--text-muted)] mt-1 leading-relaxed">
                      实时作用于 Electron 会话与全部大模型 API 请求，修改后立即生效。
                    </div>
                  </div>
                  <NativeSelect
                    value={prefs.networkProxy}
                    onChange={(v) =>
                      handleProxyChange(v as 'direct' | 'system' | 'custom')
                    }
                    options={[
                      { value: 'direct', label: '直接连接' },
                      { value: 'system', label: '跟随系统代理' },
                      { value: 'custom', label: '自定义代理' },
                    ]}
                  />
                </div>

                {prefs.networkProxy === 'custom' && (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      value={prefs.customProxyUrl}
                      onChange={(e) => updatePref('customProxyUrl', e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          handleProxyChange('custom', prefs.customProxyUrl);
                        }
                      }}
                      placeholder="例如 http://127.0.0.1:7890 或 socks5://127.0.0.1:1080"
                      className="flex-1 h-8 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12px] font-mono text-[var(--text-primary)] placeholder-[var(--text-muted)]"
                    />
                    <button
                      type="button"
                      onClick={() => handleProxyChange('custom', prefs.customProxyUrl)}
                      className="h-8 px-3 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12px] font-semibold transition-colors active:scale-[0.96] shrink-0"
                    >
                      应用代理
                    </button>
                  </div>
                )}
              </div>
            </SettingGroup>
          </div>
        );

      case 'models':
        return (
          <ModelSettingsPane
            models={models}
            settings={settings}
            modelsJsonPath={sysStatus?.modelsJsonPath}
            onModelsChanged={onModelsChanged}
            onUpdateSettings={onUpdateSettings}
            onDetectLocalModels={onDetectLocalModels}
            onShowToast={onShowToast}
          />
        );

      case 'sandbox':
        return (
          <div className="space-y-6">
            <SettingGroup title="HTML / SVG 产物隔离预览沙箱">
              <SettingRow
                title="自动展开网页产物预览"
                desc="当 AI 输出完整 HTML 或 SVG 页面时，自动在右侧打开实时预览面板。"
                control={
                  <ToggleSwitch
                    checked={prefs.browserAutoPreview ?? true}
                    onChange={(v) => updatePref('browserAutoPreview', v)}
                    ariaLabel="自动展开网页产物预览"
                  />
                }
              />
              <SettingRow
                title="允许预览沙箱执行脚本"
                desc="允许右侧隔离 iframe 运行本地动画与图表脚本，始终隔离宿主窗口权限。"
                control={
                  <ToggleSwitch
                    checked={prefs.browserSandboxScripts ?? true}
                    onChange={(v) => updatePref('browserSandboxScripts', v)}
                    ariaLabel="允许预览沙箱执行脚本"
                  />
                }
              />
            </SettingGroup>
          </div>
        );

      case 'system':
        return (
          <div className="space-y-6">
            <SettingGroup title="桌面端与本地后端运行状态">
              <SettingRow
                title="设备主机名"
                control={
                  <span className="text-[12.5px] font-mono text-[var(--text-secondary)]">
                    {sysStatus?.hostname || 'Local-Desktop'}
                  </span>
                }
              />
              <SettingRow
                title="运行环境"
                control={
                  <span className="text-[12.5px] font-mono text-[var(--text-secondary)] tabular-nums">
                    {sysStatus
                      ? `${sysStatus.platform} (${sysStatus.arch || 'x64'}) · Electron ${sysStatus.electronVersion || ''}`
                      : '读取中...'}
                  </span>
                }
              />
              <SettingRow
                title="Node.js 引擎版本"
                control={
                  <span className="text-[12.5px] font-mono text-[var(--text-secondary)] tabular-nums">
                    v{sysStatus?.nodeVersion || '22'}
                  </span>
                }
              />
              <SettingRow
                title="电源防休眠状态"
                control={
                  <span
                    className={`text-[12px] ${
                      sysStatus?.powerSaveActive
                        ? 'text-[var(--accent-mint)]'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {sysStatus?.powerSaveActive
                      ? `已激活 (${sysStatus.powerSaveMode})`
                      : '未激活'}
                  </span>
                }
              />
            </SettingGroup>
          </div>
        );

      case 'assistant':
        return (
          <SettingGroup title={`已配置专属助理 (${assistants.length})`}>
            {assistants.map((ast) => (
              <SettingRow
                key={ast.id}
                title={ast.name}
                desc={ast.tagline}
                control={
                  <span className="px-2 py-0.5 rounded bg-[var(--surface-input)] text-[11px] text-[var(--text-secondary)]">
                    {ast.builtIn ? '内置角色' : '自定义'}
                  </span>
                }
              />
            ))}
          </SettingGroup>
        );

      case 'personalize':
        return (
          <div className="space-y-6">
            <SettingGroup title="回复风格与推理参数">
              <div className="px-4 py-3.5 space-y-2">
                <div className="text-[13.5px] text-[var(--text-primary)]">全局自定义指令</div>
                <div className="text-[12px] text-[var(--text-muted)]">
                  自动附加到每次对话的系统提示词末尾（例如指定回答语气、代码规范或常用技术栈）。
                </div>
                <textarea
                  rows={4}
                  value={prefs.customSystemPrompt}
                  onChange={(e) => updatePref('customSystemPrompt', e.target.value)}
                  placeholder="例如：回答请直接给出可执行代码与关键结论，减少寒暄；默认优先使用 TypeScript。"
                  className="w-full mt-1 p-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)] placeholder-[var(--text-muted)] leading-relaxed resize-none"
                />
              </div>

              <SettingRow
                title="采样温度 (Temperature)"
                desc={`数值越低回答越严谨确定，越高越具发散创意。（当前 ${prefs.temperature.toFixed(1)}）`}
                control={
                  <div className="w-[180px] flex items-center gap-3">
                    <input
                      type="range"
                      min={0}
                      max={1.2}
                      step={0.1}
                      value={prefs.temperature}
                      onChange={(e) => updatePref('temperature', Number(e.target.value))}
                      aria-label="采样温度"
                      className="wb-range flex-1"
                    />
                    <span className="text-[12px] font-mono text-[var(--text-secondary)] w-7 text-right tabular-nums">
                      {prefs.temperature.toFixed(1)}
                    </span>
                  </div>
                }
              />
            </SettingGroup>
          </div>
        );

      case 'appearance':
        return (
          <div className="space-y-6">
            <SettingGroup title="主题模式">
              <div className="p-4 grid grid-cols-3 gap-3">
                {(
                  [
                    {
                      id: 'dark',
                      label: '深色炭黑',
                      desc: '低眩光专注模式',
                      icon: <Moon className="w-4 h-4" />,
                      previewBg: 'bg-[#121213]',
                    },
                    {
                      id: 'light',
                      label: '纯净浅色',
                      desc: '日间高可读性',
                      icon: <Sun className="w-4 h-4" />,
                      previewBg: 'bg-[#f4f4f6]',
                    },
                    {
                      id: 'system',
                      label: '跟随系统',
                      desc: '自动匹配 OS 主题',
                      icon: <Monitor className="w-4 h-4" />,
                      previewBg: 'bg-gradient-to-r from-[#121213] 50% to-[#f4f4f6] 50%',
                    },
                  ] as Array<{
                    id: ThemeMode;
                    label: string;
                    desc: string;
                    icon: React.ReactNode;
                    previewBg: string;
                  }>
                ).map((item) => {
                  const active = prefs.theme === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        updatePref('theme', item.id);
                        onShowToast(`已切换为${item.label}`);
                      }}
                      className={`p-3 rounded-xl border text-left transition-colors active:scale-[0.98] ${
                        active
                          ? 'border-[var(--accent-mint)] bg-[var(--accent-mint-soft)]'
                          : 'border-[var(--border-subtle)] bg-[var(--surface-canvas)]/50 hover:bg-white/[0.04]'
                      }`}
                    >
                      <div
                        className={`h-11 rounded-lg border border-white/10 mb-2.5 ${item.previewBg}`}
                      />
                      <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)]">
                        {item.icon}
                        <span>{item.label}</span>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{item.desc}</div>
                    </button>
                  );
                })}
              </div>
            </SettingGroup>

            <SettingGroup title="实时排版预览">
              <div className="p-4">
                <p
                  className="text-[var(--text-primary)] leading-relaxed"
                  style={{ fontSize: `${FONT_SIZE_MAP[prefs.fontSizeStep] || 14}px` }}
                >
                  WorkBuddy 会在右侧画布中以当前设定的 {FONT_SIZE_MAP[prefs.fontSizeStep] || 14}px
                  字号渲染对话正文与深度思考流，兼顾长时间阅读舒适度。
                </p>
              </div>
            </SettingGroup>
          </div>
        );

      case 'chatflow':
        return (
          <div className="space-y-6">
            <SettingGroup title="交互与思考流">
              <SettingRow
                title="默认开启深度思考"
                desc="与输入栏「思考强度」双向同步：关闭即切换为「关闭」，开启切换为「高」。"
                control={
                  <ToggleSwitch
                    checked={prefs.thinkingIntensity !== 'off'}
                    onChange={(v) =>
                      onUpdateSettings({
                        ...settings,
                        preferences: {
                          ...prefs,
                          deepThinkingEnabled: v,
                          thinkingIntensity: v
                            ? prefs.thinkingIntensity === 'off'
                              ? 'high'
                              : prefs.thinkingIntensity
                            : 'off',
                        },
                      })
                    }
                    ariaLabel="默认开启深度思考"
                  />
                }
              />
              <SettingRow
                title="思考过程默认展开"
                desc="开启后流式生成期间自动展开深度思考卡片，实时观测推理路径。"
                control={
                  <ToggleSwitch
                    checked={prefs.autoExpandThinking}
                    onChange={(v) => updatePref('autoExpandThinking', v)}
                    ariaLabel="思考过程默认展开"
                  />
                }
              />
              <SettingRow
                title="回车键直接发送消息"
                desc="开启后按 Enter 发送、Shift+Enter 换行；关闭后需按 Ctrl+Enter 发送。"
                control={
                  <ToggleSwitch
                    checked={prefs.sendOnEnter}
                    onChange={(v) => updatePref('sendOnEnter', v)}
                    ariaLabel="回车键直接发送消息"
                  />
                }
              />
              <SettingRow
                title="流式输出自动跟随底部"
                desc="向上翻阅历史记录时会自动暂停跟随，避免打断阅读。"
                control={
                  <ToggleSwitch
                    checked={prefs.autoScrollOnStream}
                    onChange={(v) => updatePref('autoScrollOnStream', v)}
                    ariaLabel="流式输出自动跟随底部"
                  />
                }
              />
              <SettingRow
                title="后台任务完成时发送系统通知"
                desc="当窗口在后台或正在查看其他任务时，AI 完成长推理后弹出操作系统通知。"
                control={
                  <ToggleSwitch
                    checked={prefs.notifyOnComplete}
                    onChange={(v) => updatePref('notifyOnComplete', v)}
                    ariaLabel="后台任务完成时发送系统通知"
                  />
                }
              />
            </SettingGroup>
          </div>
        );

      case 'migration':
        return (
          <div className="space-y-6">
            <SettingGroup title="SQLite 本地数据库与服务">
              <SettingRow
                title="SQLite 数据库文件"
                desc={sysStatus?.dbPath || '%USERPROFILE%\\.workbuddy-studio\\workbuddy.db'}
                control={
                  <button
                    type="button"
                    onClick={async () => {
                      const dir = await bridge.openDataDir();
                      onShowToast(dir ? `已打开数据目录：${dir}` : '仅桌面端支持打开目录');
                    }}
                    className="h-8 px-3 rounded-lg bg-[var(--surface-input)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-primary)] flex items-center gap-1.5 active:scale-[0.96]"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>打开目录</span>
                  </button>
                }
              />
              <SettingRow
                title="本地后端 HTTP/SSE 地址"
                desc="由 Electron 主进程自动托管，也可执行 npm run server 独立运行。"
                control={
                  <span className="text-[12px] font-mono text-[var(--accent-mint)]">
                    {sysStatus?.backendUrl || 'http://127.0.0.1:18789'}
                  </span>
                }
              />
            </SettingGroup>

            <SettingGroup title="备份、迁移与清理">
              <SettingRow
                title="导出完整数据快照 (.json)"
                desc={`导出当前 SQLite 中的 ${taskCount} 条任务、记忆、助理、自定义技能、MCP 与模型配置。`}
                control={
                  <button
                    type="button"
                    onClick={handleExportBackup}
                    className="h-8 px-3.5 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12px] font-semibold flex items-center gap-1.5 active:scale-[0.96]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>导出备份</span>
                  </button>
                }
              />

              <SettingRow
                title="从备份快照导入恢复 (.json)"
                desc="合并导入之前导出的备份 JSON（历史会话、长期记忆、自定义技能、MCP 服务器与模型配置）。"
                control={
                  <button
                    type="button"
                    onClick={handleImportBackup}
                    disabled={importingBackup}
                    className="h-8 px-3.5 rounded-lg bg-[var(--surface-input)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-primary)] flex items-center gap-1.5 active:scale-[0.96] disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{importingBackup ? '导入中...' : '导入恢复'}</span>
                  </button>
                }
              />

              <SettingRow
                title="清空本地历史数据"
                desc="清空所有任务对话、分组、记忆、定时任务与 Token 统计（保留 models.json 模型配置）。"
                control={
                  confirmReset ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmReset(false)}
                        className="h-8 px-2.5 rounded-lg text-[12px] text-[var(--text-secondary)] hover:bg-white/[0.06]"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setConfirmReset(false);
                          await onResetAllData();
                          onShowToast('已清空 SQLite 历史数据');
                        }}
                        className="h-8 px-3 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-500/30 text-[12px] text-red-300 font-medium active:scale-[0.96]"
                      >
                        确认清空
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmReset(true)}
                      className="h-8 px-3 rounded-lg bg-[var(--surface-input)] hover:bg-red-500/15 border border-[var(--border-subtle)] text-[12px] text-[var(--text-secondary)] hover:text-red-300 flex items-center gap-1.5 transition-colors active:scale-[0.96]"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>清空历史</span>
                    </button>
                  )
                }
              />
            </SettingGroup>

            <SettingGroup title={`已归档任务 (${archivedTasks.length})`}>
              {archivedTasks.length === 0 ? (
                <div className="px-4 py-6 text-center text-[12px] text-[var(--text-muted)]">
                  暂无已归档任务。在左侧栏任务菜单中点击「归档任务」即可收纳不常用的历史会话。
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)] max-h-56 overflow-y-auto">
                  {archivedTasks.map((tItem) => (
                    <div
                      key={tItem.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                          {tItem.title}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                          {tItem.messages.length} 条消息 · 更新于{' '}
                          {new Date(tItem.updatedAt).toLocaleString('zh-CN')}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {onRestoreArchivedTask && (
                          <button
                            type="button"
                            onClick={() => onRestoreArchivedTask(tItem.id)}
                            className="h-7 px-2.5 rounded-lg bg-[var(--surface-input)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[11.5px] text-[var(--text-primary)] transition-colors"
                          >
                            还原
                          </button>
                        )}
                        {onDeleteTask && (
                          <button
                            type="button"
                            onClick={() => onDeleteTask(tItem.id)}
                            title="彻底删除"
                            className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--accent-danger)] hover:bg-red-500/10 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </SettingGroup>

            <SettingGroup
              title="后端运行诊断日志 (backend.log)"
              rightMeta={
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={loadBackendLogs}
                    className="text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    {loadingLogs ? '刷新中...' : '刷新'}
                  </button>
                  {logFilePath && (
                    <button
                      type="button"
                      onClick={() => bridge.revealLocalPath(logFilePath)}
                      className="text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      定位文件
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await bridge.clearBackendLogs();
                      setBackendLogs([]);
                      onShowToast('已清空后端诊断日志');
                    }}
                    className="text-[11.5px] text-[var(--text-muted)] hover:text-[var(--accent-danger)]"
                  >
                    清空
                  </button>
                </div>
              }
            >
              <div className="p-3">
                {backendLogs.length === 0 ? (
                  <div className="py-4 text-center text-[12px] text-[var(--text-muted)]">
                    暂无日志记录（发起对话后将自动记录每轮模型请求、finish_reason 与 Token 耗时）
                  </div>
                ) : (
                  <div className="max-h-56 overflow-y-auto space-y-1.5 font-mono text-[11px]">
                    {backendLogs.map((entry, idx) => (
                      <div
                        key={`${entry.ts}-${idx}`}
                        className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-hairline)] leading-relaxed"
                      >
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[var(--text-muted)] tabular-nums">
                            {entry.ts ? entry.ts.slice(11, 19) : '--:--:--'}
                          </span>
                          <span
                            className={`px-1 rounded text-[10px] ${
                              entry.level === 'ERROR'
                                ? 'bg-red-500/20 text-red-300'
                                : entry.level === 'WARN'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-white/[0.06] text-[var(--text-secondary)]'
                            }`}
                          >
                            {entry.level}
                          </span>
                          <span className="text-[var(--accent-mint)]">[{entry.scope}]</span>
                          <span className="text-[var(--text-primary)]">{entry.message}</span>
                        </div>
                        {entry.meta && (
                          <div className="text-[10.5px] text-[var(--text-muted)] mt-0.5 break-all">
                            {JSON.stringify(entry.meta)}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </SettingGroup>
          </div>
        );

      case 'shortcuts':
        return (
          <SettingGroup title="全局与编辑快捷键">
            {[
              { name: '打开设置中心', keys: 'Ctrl + ,' },
              { name: '全局搜索任务', keys: 'Ctrl + K' },
              { name: '新建对话任务', keys: 'Ctrl + N' },
              { name: '折叠 / 展开左侧栏', keys: 'Ctrl + B' },
              { name: '切换目标 / 计划模式', keys: 'Shift + Tab' },
              { name: '引用本地文件上下文', keys: '@' },
              { name: '调用内置技能指令', keys: '/' },
              { name: '关闭弹层或弹窗', keys: 'Esc' },
            ].map((item) => (
              <SettingRow
                key={item.name}
                title={item.name}
                control={
                  <kbd className="px-2.5 py-1 rounded-md bg-[var(--surface-input)] border border-[var(--border-subtle)] text-[11.5px] font-mono text-[var(--text-secondary)]">
                    {item.keys}
                  </kbd>
                }
              />
            ))}
          </SettingGroup>
        );

      case 'profile':
        return (
          <SettingGroup title="本机用户资料">
            <div className="p-4 flex items-center gap-4">
              <CuteUserAvatar size="lg" />
              <div className="flex-1 space-y-2">
                <label className="block text-[12px] text-[var(--text-secondary)]">显示昵称</label>
                <input
                  value={settings.userName}
                  onChange={(e) => onUpdateSettings({ ...settings, userName: e.target.value })}
                  className="w-64 h-8 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)]"
                />
              </div>
            </div>
          </SettingGroup>
        );

      case 'usage':
        return (
          <div className="space-y-6">
            <SettingGroup title="真实 Token 消耗统计（来自 SQLite usage_logs）">
              <div className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
                <div className="p-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-hairline)]">
                  <div className="text-[11px] text-[var(--text-muted)]">累计请求</div>
                  <div className="text-[18px] font-semibold mt-1">{usage.totalRequests}</div>
                </div>
                <div className="p-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-hairline)]">
                  <div className="text-[11px] text-[var(--text-muted)]">今日 Token</div>
                  <div className="text-[18px] font-semibold mt-1">
                    {usage.todayTokens.toLocaleString()}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-hairline)]">
                  <div className="text-[11px] text-[var(--text-muted)]">输入 Token</div>
                  <div className="text-[18px] font-semibold mt-1">
                    {usage.totalPromptTokens.toLocaleString()}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-hairline)]">
                  <div className="text-[11px] text-[var(--text-muted)]">输出 Token</div>
                  <div className="text-[18px] font-semibold mt-1">
                    {usage.totalCompletionTokens.toLocaleString()}
                  </div>
                </div>
              </div>
            </SettingGroup>

            <SettingGroup title="按模型分布">
              {usage.byModel.length === 0 ? (
                <div className="py-8 text-center text-[12.5px] text-[var(--text-muted)]">
                  暂无调用记录，完成首次真实对话后自动统计。
                </div>
              ) : (
                usage.byModel.map((row) => (
                  <div
                    key={row.model}
                    className="px-4 py-3 flex items-center justify-between gap-4 text-[12.5px] tabular-nums"
                  >
                    <div className="min-w-0">
                      <div className="text-[var(--text-primary)] font-medium truncate">
                        {row.model}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        {row.requests} 次请求 · 输入 {row.promptTokens.toLocaleString()} / 输出{' '}
                        {row.completionTokens.toLocaleString()}
                      </div>
                    </div>
                    <div className="text-[13px] font-semibold text-[var(--text-primary)] shrink-0">
                      {row.totalTokens.toLocaleString()} tokens
                    </div>
                  </div>
                ))
              )}
            </SettingGroup>
          </div>
        );

      case 'memory': {
        const handleAddMemory = async () => {
          const text = newMemoryText.trim();
          if (!text) return;
          await onAddMemory(text, newMemoryCat);
          setNewMemoryText('');
          onShowToast('已写入 SQLite 长期记忆');
        };

        return (
          <div className="space-y-5">
            <SettingGroup
              title={`项目级记忆 (${projectMem?.fileName || 'WORKBUDDY.md'})`}
              rightMeta={
                <span className="text-[11px] font-mono text-[var(--text-muted)] truncate max-w-[260px]">
                  {!settings.workspaceDir
                    ? '无项目模式（未绑定目录）'
                    : projectMem?.exists
                    ? projectMem.filePath
                    : '尚未在工作区创建'}
                </span>
              }
            >
              <div className="p-3.5 space-y-2.5">
                <p className="text-[12px] text-[var(--text-muted)] leading-relaxed">
                  每次在当前工作区对话时自动读取 <code className="font-mono">WORKBUDDY.md</code>（兼容 <code className="font-mono">CODEBUDDY.md / AGENTS.md</code>）作为项目架构与规范上下文；也可在对话中输入 <code className="font-mono">/init</code> 自动生成。
                </p>
                <textarea
                  rows={5}
                  value={projectMemDraft}
                  disabled={!settings.workspaceDir}
                  onChange={(e) => setProjectMemDraft(e.target.value)}
                  placeholder={
                    settings.workspaceDir
                      ? '记录本项目的技术栈、构建命令、目录规范或业务背景...'
                      : '当前处于「无项目」模式，请先在对话输入栏左下角选择一个本地项目文件夹后再编辑项目级记忆...'
                  }
                  className="w-full p-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12px] font-mono text-[var(--text-primary)] placeholder-[var(--text-muted)] leading-relaxed resize-none disabled:opacity-55"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={savingProjectMem || !settings.workspaceDir}
                    onClick={async () => {
                      setSavingProjectMem(true);
                      try {
                        const saved = await bridge.saveProjectMemory(
                          settings.workspaceDir || '',
                          projectMemDraft
                        );
                        setProjectMem(saved);
                        onShowToast(`已保存项目记忆到 ${saved.fileName}`);
                      } catch (err: unknown) {
                        onShowToast(err instanceof Error ? err.message : '保存失败');
                      } finally {
                        setSavingProjectMem(false);
                      }
                    }}
                    className="h-8 px-3.5 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12px] font-semibold flex items-center gap-1.5 active:scale-[0.96] disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingProjectMem ? '保存中...' : '保存项目记忆'}</span>
                  </button>
                </div>
              </div>
            </SettingGroup>

            <SettingGroup title="新增全局长期记忆">
              <div className="p-3.5 flex items-center gap-2">
                <DarkSelect
                  size="sm"
                  value={newMemoryCat}
                  onChange={(v) => setNewMemoryCat(v as MemoryItem['category'])}
                  className="w-[88px] shrink-0"
                  options={[
                    { value: '偏好', label: '偏好' },
                    { value: '项目', label: '项目' },
                    { value: '规范', label: '规范' },
                  ]}
                />
                <input
                  value={newMemoryText}
                  onChange={(e) => setNewMemoryText(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddMemory()}
                  placeholder="输入希望 WorkBuddy 长期记住的习惯或项目背景，回车添加"
                  className="flex-1 h-8 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)] placeholder-[var(--text-muted)]"
                />
                <button
                  type="button"
                  onClick={handleAddMemory}
                  disabled={!newMemoryText.trim()}
                  className="h-8 px-3 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12px] font-semibold flex items-center gap-1 active:scale-[0.96] disabled:opacity-45 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>添加</span>
                </button>
              </div>
            </SettingGroup>

            <SettingGroup
              title={`已保存记忆 (${memories.filter((m) => m.enabled).length}/${memories.length} 条生效)`}
            >
              {memories.length === 0 ? (
                <div className="py-8 text-center text-[12.5px] text-[var(--text-muted)]">
                  暂无长期记忆条目，上方添加后会自动注入到每次 AI 对话上下文。
                </div>
              ) : (
                memories.map((item) => (
                  <div
                    key={item.id}
                    className="group px-4 py-3 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0 flex-1 flex items-start gap-2.5">
                      <span className="mt-0.5 px-1.5 py-[1px] rounded bg-[var(--surface-input)] text-[10.5px] text-[var(--text-secondary)] shrink-0">
                        {item.category}
                      </span>
                      <span
                        className={`text-[13px] leading-relaxed ${
                          item.enabled
                            ? 'text-[var(--text-primary)]'
                            : 'text-[var(--text-muted)] line-through'
                        }`}
                      >
                        {item.content}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <ToggleSwitch
                        checked={item.enabled}
                        onChange={(next) => onToggleMemory(item.id, next)}
                        ariaLabel="切换记忆生效状态"
                      />
                      <button
                        type="button"
                        onClick={() => onDeleteMemory(item.id)}
                        title="删除记忆"
                        className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--text-muted)] opacity-0 group-hover:opacity-100 hover:text-[var(--accent-danger)] transition-opacity"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </SettingGroup>
          </div>
        );
      }

      case 'agent':
        return (
          <SettingGroup title="智能体与工作区上下文">
            <SettingRow
              title="本地工作区根目录"
              desc="在输入框键入 @ 时自动扫描此目录中的源码与文档。"
              control={
                <button
                  type="button"
                  onClick={handlePickWorkspace}
                  className="h-8 px-3 rounded-lg bg-[var(--surface-input)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-primary)] flex items-center gap-1.5 active:scale-[0.96]"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>{settings.workspaceDir ? '更改目录' : '选择目录'}</span>
                </button>
              }
            />
            {settings.workspaceDir && (
              <div className="px-4 py-2.5 text-[12px] font-mono text-[var(--text-secondary)] truncate">
                当前路径：{settings.workspaceDir}
              </div>
            )}
          </SettingGroup>
        );

      default:
        return (
          <SettingGroup title={currentTabMeta?.label || '设置'}>
            <div className="p-6 text-center space-y-2">
              <div className="text-[14px] font-medium text-[var(--text-primary)]">
                {currentTabMeta?.label} 已就绪
              </div>
              <p className="text-[12.5px] text-[var(--text-muted)] max-w-sm mx-auto leading-relaxed">
                所有偏好项均保存在本地磁盘中（{sysStatus?.userDataPath || '本地目录'}），修改即时生效。
              </p>
            </div>
          </SettingGroup>
        );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-[860px] max-w-[94vw] h-[650px] max-h-[88vh] rounded-2xl bg-[var(--surface-sidebar)] text-[var(--text-primary)] overflow-hidden flex"
        style={{ boxShadow: 'var(--shadow-modal)' }}
      >
        {/* Left Settings Sidebar */}
        <aside className="w-[218px] shrink-0 bg-[var(--surface-sidebar)] border-r border-[var(--border-hairline)] flex flex-col py-3 pl-3 pr-2 select-none">
          <div className="relative mb-3 pr-1">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索设置项"
              className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[var(--surface-input)] border border-[var(--border-hairline)] text-[12.5px] text-[var(--text-primary)] placeholder-[var(--text-muted)]"
            />
          </div>

          <div className="flex-1 overflow-y-auto space-y-4 pr-1.5">
            {sections.map((section) => {
              const items = filteredNav.filter((n) => n.section === section);
              if (items.length === 0) return null;
              return (
                <div key={section}>
                  <div className="px-2.5 mb-1 text-[11px] font-medium text-[var(--text-muted)]">
                    {section}
                  </div>
                  <div className="space-y-0.5">
                    {items.map((item) => {
                      const active = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setActiveTab(item.id)}
                          className={`w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 text-[13px] transition-colors active:scale-[0.98] ${
                            active
                              ? 'bg-[var(--surface-selected)] text-[var(--text-primary)] font-medium'
                              : 'text-[var(--text-secondary)] hover:bg-white/[0.045] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <span className="shrink-0 opacity-85">{item.icon}</span>
                          <span className="truncate">{item.label}</span>
                          {item.badge && (
                            <span className="ml-0.5 px-1.5 py-[1px] rounded text-[10px] bg-white/[0.07] text-[var(--text-muted)]">
                              {item.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Right Detail Pane with clean anchored Header */}
        <section className="flex-1 min-w-0 bg-[var(--surface-canvas)]/65 flex flex-col">
          <div className="h-13 shrink-0 px-7 border-b border-[var(--border-hairline)] flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-[var(--text-primary)] tracking-tight">
              {currentTabMeta?.label || '设置'}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭设置"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.07] transition-colors active:scale-[0.95]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-7 py-5">{renderRightContent()}</div>
        </section>
      </div>
    </div>
  );
};
