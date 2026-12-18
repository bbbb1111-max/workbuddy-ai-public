import React, { useEffect, useState } from 'react';
import {
  PanelLeft,
  Search,
  Settings,
  Minus,
  Square,
  Copy,
  X,
} from 'lucide-react';
import type { SettingsTab, SystemStatus } from '../types';
import { bridge } from '../services/bridge';
import { t, type AppLanguage } from '../utils/i18n';

interface TitleBarProps {
  language: AppLanguage;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onToggleArtifactPanel: () => void;
  onOpenSearch: () => void;
  onOpenSettingsTab: (tab: SettingsTab) => void;
  onNewTask: () => void;
  onShowToast: (msg: string) => void;
}

type MenuId = 'edit' | 'window' | 'help' | 'about' | null;

interface MenuItemDef {
  label: string;
  shortcut?: string;
  divider?: boolean;
  action: () => void;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  language,
  sidebarOpen,
  onToggleSidebar,
  onToggleArtifactPanel,
  onOpenSearch,
  onOpenSettingsTab,
  onNewTask,
  onShowToast,
}) => {
  const [maximized, setMaximized] = useState(false);
  const [openMenu, setOpenMenu] = useState<MenuId>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [sysInfo, setSysInfo] = useState<SystemStatus | null>(null);

  useEffect(() => {
    bridge.isMaximized().then(setMaximized);
    return bridge.onWindowStateChange(setMaximized);
  }, []);

  const handleOpenAbout = () => {
    setOpenMenu(null);
    bridge.getSystemStatus().then(setSysInfo);
    setAboutOpen(true);
  };

  const menus: Record<Exclude<MenuId, null | 'about'>, MenuItemDef[]> = {
    edit: [
      { label: '新建任务', shortcut: 'Ctrl+N', action: onNewTask },
      { label: '全局搜索任务', shortcut: 'Ctrl+K', divider: true, action: onOpenSearch },
      { label: '撤销', shortcut: 'Ctrl+Z', action: () => bridge.editAction('undo') },
      { label: '重做', shortcut: 'Ctrl+Y', action: () => bridge.editAction('redo') },
      { label: '剪切', shortcut: 'Ctrl+X', divider: true, action: () => bridge.editAction('cut') },
      { label: '复制', shortcut: 'Ctrl+C', action: () => bridge.editAction('copy') },
      { label: '粘贴', shortcut: 'Ctrl+V', action: () => bridge.editAction('paste') },
      { label: '全选', shortcut: 'Ctrl+A', action: () => bridge.editAction('selectAll') },
    ],
    window: [
      {
        label: sidebarOpen ? '隐藏左侧边栏' : '显示左侧边栏',
        shortcut: 'Ctrl+B',
        action: onToggleSidebar,
      },
      { label: '切换右侧产物预览面板', action: onToggleArtifactPanel },
      { label: '重新加载窗口', shortcut: 'Ctrl+R', divider: true, action: () => bridge.reloadWindow() },
      { label: '切换开发者工具 (DevTools)', action: () => bridge.toggleDevTools() },
      { label: '最小化', divider: true, action: () => bridge.minimize() },
      { label: maximized ? '还原窗口' : '最大化窗口', action: () => bridge.maximizeToggle() },
    ],
    help: [
      { label: '快捷键速查表', action: () => onOpenSettingsTab('shortcuts') },
      { label: '打开本地数据目录', action: () => bridge.openDataDir().then((d) => d && onShowToast(`已打开目录：${d}`)) },
      { label: '打开 models.json 配置', action: () => bridge.revealModelsFile() },
      { label: '打开 mcp.json 配置', action: () => bridge.revealMcpFile() },
      { label: '查看后端运行诊断日志', divider: true, action: () => onOpenSettingsTab('migration') },
    ],
  };

  return (
    <>
      <header className="app-drag h-9 shrink-0 flex items-center justify-between bg-[var(--surface-sidebar)] border-b border-[var(--border-hairline)] px-2.5 select-none text-[12px] text-[var(--text-secondary)] relative z-30">
        {/* Left utility icons & real desktop dropdown menu bar */}
        <div className="app-no-drag flex items-center gap-0.5">
          <button
            type="button"
            onClick={onToggleSidebar}
            title={sidebarOpen ? '收起侧边栏 (Ctrl+B)' : '展开侧边栏 (Ctrl+B)'}
            className="w-7 h-7 rounded-md flex items-center justify-center hover:bg-white/[0.06] hover:text-[var(--text-primary)] transition-colors active:scale-[0.96]"
          >
            <PanelLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onOpenSearch}
            title="全局搜索任务 (Ctrl+K)"
            className="w-7 h-7 rounded-md flex items-center justify-center hover:bg-white/[0.06] hover:text-[var(--text-primary)] transition-colors active:scale-[0.96]"
          >
            <Search className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onOpenSettingsTab('general')}
            title="偏好与模型设置 (Ctrl+,)"
            className="w-7 h-7 rounded-md flex items-center justify-center hover:bg-white/[0.06] hover:text-[var(--text-primary)] transition-colors active:scale-[0.96]"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>

          <nav className="hidden sm:flex items-center gap-0.5 ml-2 text-[12px] relative">
            {(
              [
                { id: 'edit', label: t(language, 'menuEdit') },
                { id: 'window', label: t(language, 'menuWindow') },
                { id: 'help', label: t(language, 'menuHelp') },
              ] as const
            ).map((m) => (
              <div key={m.id} className="relative">
                <button
                  type="button"
                  onClick={() => setOpenMenu((cur) => (cur === m.id ? null : m.id))}
                  onMouseEnter={() => openMenu && setOpenMenu(m.id)}
                  className={`px-2 py-1 rounded-md transition-colors ${
                    openMenu === m.id
                      ? 'bg-[var(--surface-selected)] text-[var(--text-primary)]'
                      : 'hover:bg-white/[0.06] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {m.label}
                </button>

                {openMenu === m.id && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setOpenMenu(null)} />
                    <div
                      className="animate-popover-in absolute left-0 top-full mt-1 w-56 rounded-xl bg-[var(--surface-popover)] p-1.5 z-40 text-[var(--text-primary)]"
                      style={{ boxShadow: 'var(--shadow-popover)' }}
                    >
                      {menus[m.id].map((item) => (
                        <React.Fragment key={item.label}>
                          {item.divider && (
                            <div className="h-px bg-[var(--border-hairline)] my-1 mx-1.5" />
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenu(null);
                              item.action();
                            }}
                            className="w-full h-7 px-2.5 rounded-lg flex items-center justify-between text-[12px] hover:bg-white/[0.07] transition-colors text-left"
                          >
                            <span>{item.label}</span>
                            {item.shortcut && (
                              <span className="text-[10.5px] font-mono text-[var(--text-muted)]">
                                {item.shortcut}
                              </span>
                            )}
                          </button>
                        </React.Fragment>
                      ))}
                    </div>
                  </>
                )}
              </div>
            ))}

            <button
              type="button"
              onClick={handleOpenAbout}
              className="px-2 py-1 rounded-md hover:bg-white/[0.06] hover:text-[var(--text-primary)] transition-colors"
            >
              {t(language, 'menuAbout')}
            </button>
          </nav>
        </div>

        {/* Right native window controls */}
        <div className="app-no-drag flex items-center h-full -mr-2.5">
          <button
            type="button"
            onClick={() => bridge.minimize()}
            aria-label="最小化"
            className="h-full w-11 flex items-center justify-center hover:bg-white/[0.07] hover:text-[var(--text-primary)] transition-colors"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => bridge.maximizeToggle()}
            aria-label="最大化"
            className="h-full w-11 flex items-center justify-center hover:bg-white/[0.07] hover:text-[var(--text-primary)] transition-colors"
          >
            {maximized ? <Copy className="w-3 h-3" /> : <Square className="w-3 h-3" />}
          </button>
          <button
            type="button"
            onClick={() => bridge.close()}
            aria-label="关闭"
            className="h-full w-11 flex items-center justify-center hover:bg-[#c42b1c] hover:text-white transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* About WorkBuddy Modal */}
      {aboutOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/65 backdrop-blur-[2px] p-4"
          onClick={() => setAboutOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-modal-in w-[380px] rounded-2xl bg-[var(--surface-popover)] p-6 text-center text-[var(--text-primary)]"
            style={{ boxShadow: 'var(--shadow-modal)' }}
          >
            <div className="w-14 h-14 rounded-2xl bg-[#1f1f23] border border-white/[0.1] mx-auto flex items-center justify-center mb-3.5">
              <svg viewBox="0 0 36 36" className="w-10 h-10" fill="none">
                <rect x="6" y="10" width="24" height="17" rx="7" fill="#2c2c32" stroke="#71717a" strokeWidth="1.2" />
                <rect x="10" y="14" width="16" height="10" rx="4.5" fill="#141418" />
                <path d="M13.5 19.5 Q15 17.5 16.5 19.5" stroke="#fbc65c" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M19.5 19.5 Q21 17.5 22.5 19.5" stroke="#fbc65c" strokeWidth="1.8" strokeLinecap="round" />
                <circle cx="18" cy="6.5" r="2" fill="#10b981" />
              </svg>
            </div>
            <h3 className="text-[16px] font-semibold">WorkBuddy Desktop</h3>
            <div className="text-[12px] text-[var(--text-muted)] mt-1 tabular-nums">
              版本 v{sysInfo?.appVersion || '1.0.0'} · 桌面端 AI Agent 工作台
            </div>

            <div className="mt-4 p-3 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] text-left text-[11.5px] font-mono text-[var(--text-secondary)] space-y-1 tabular-nums">
              <div>Platform: {sysInfo?.platform || 'win32'} ({sysInfo?.arch || 'x64'})</div>
              <div>Electron: {sysInfo?.electronVersion || '36'}</div>
              <div>Node.js: v{sysInfo?.nodeVersion || '22'}</div>
            </div>

            <button
              type="button"
              onClick={() => setAboutOpen(false)}
              className="mt-5 h-8 px-6 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12.5px] font-semibold transition-colors active:scale-[0.96]"
            >
              关闭
            </button>
          </div>
        </div>
      )}
    </>
  );
};
