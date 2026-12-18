import React, { useState } from 'react';
import {
  Radar,
  FileJson,
  FolderOpen,
  Settings,
  Palette,
  Lightbulb,
  BarChart3,
  ChevronRight,
  Check,
  Sun,
  Moon,
  Monitor,
  Plus,
} from 'lucide-react';
import type { SettingsTab, ThemeMode, UsageSummary } from '../types';
import { bridge } from '../services/bridge';

interface UserProfilePopoverProps {
  userName: string;
  backendOnline: boolean;
  modelCount: number;
  usage: UsageSummary;
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  onDetectLocalModels: () => void;
  onOpenSettingsTab: (tab: SettingsTab) => void;
  onShowToast: (msg: string) => void;
  onClose: () => void;
}

export const CuteUserAvatar: React.FC<{ size?: 'sm' | 'lg' }> = ({ size = 'sm' }) => {
  const dim = size === 'lg' ? 'w-10 h-10' : 'w-7 h-7';
  return (
    <div
      className={`${dim} rounded-full bg-[#f4f4f5] flex items-center justify-center shrink-0 ring-1 ring-black/10 overflow-hidden`}
    >
      <svg viewBox="0 0 36 36" className="w-full h-full" fill="none">
        <circle cx="18" cy="18" r="18" fill="#f7f7f8" />
        <path
          d="M11 16 C10 10.5 13 8 15.5 11.5 C17 10.5 19.5 10.5 21 11.5 C23.5 8 26.5 10.5 25 16 C27.2 18.5 26.5 24 23 25.5 C20 26.8 16 26.8 13 25.5 C9.5 24 8.8 18.5 11 16 Z"
          fill="#ffffff"
          stroke="#27272a"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <circle cx="15" cy="18" r="1.15" fill="#27272a" />
        <circle cx="21" cy="18" r="1.15" fill="#27272a" />
        <path d="M16.8 20.5 Q18 21.8 19.2 20.5" stroke="#27272a" strokeWidth="1.3" strokeLinecap="round" />
        <circle cx="12.8" cy="19.8" r="1.4" fill="#fca5a5" opacity="0.65" />
        <circle cx="23.2" cy="19.8" r="1.4" fill="#fca5a5" opacity="0.65" />
      </svg>
    </div>
  );
};

function formatTokenCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export const UserProfilePopover: React.FC<UserProfilePopoverProps> = ({
  userName,
  backendOnline,
  modelCount,
  usage,
  theme,
  onChangeTheme,
  onDetectLocalModels,
  onOpenSettingsTab,
  onShowToast,
  onClose,
}) => {
  const [showThemeSubmenu, setShowThemeSubmenu] = useState(false);

  const openTab = (tab: SettingsTab) => {
    onClose();
    onOpenSettingsTab(tab);
  };

  return (
    <>
      <div className="fixed inset-0 z-30" onClick={onClose} />
      <div
        className="animate-popover-in absolute left-2.5 bottom-12 z-40 w-[278px] rounded-[14px] bg-[var(--surface-popover)] text-[var(--text-primary)] select-none"
        style={{ boxShadow: 'var(--shadow-popover)' }}
      >
        {/* Header: OS User + Real Backend Connection Badge */}
        <button
          type="button"
          onClick={() => openTab('profile')}
          className="w-full px-4 py-3.5 flex items-center gap-3 hover:bg-white/[0.03] rounded-t-[14px] transition-colors text-left"
        >
          <CuteUserAvatar size="lg" />
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-semibold tracking-tight truncate">
              {userName || '本地用户'}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  backendOnline ? 'bg-[var(--accent-mint)]' : 'bg-[var(--accent-danger)]'
                }`}
              />
              <span>
                {backendOnline
                  ? `SQLite 后端在线 · ${modelCount} 个模型`
                  : '本地后端未连接'}
              </span>
            </div>
          </div>
        </button>

        <div className="h-px bg-[var(--border-hairline)] mx-3" />

        {/* Real SQLite Token Usage Overview */}
        <div className="px-4 py-3.5">
          <div className="grid grid-cols-2 gap-3 mb-3">
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">今日 Token</div>
              <div className="text-[15px] font-semibold mt-0.5 tabular-nums">
                {formatTokenCount(usage.todayTokens)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">累计 Token</div>
              <div className="text-[15px] font-semibold mt-0.5 tabular-nums">
                {formatTokenCount(usage.totalTokens)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => openTab('usage')}
              className="h-8 rounded-lg border border-[var(--border-subtle)] bg-white/[0.03] hover:bg-white/[0.07] text-[12px] font-medium text-[var(--text-primary)] transition-colors active:scale-[0.97]"
            >
              用量明细
            </button>
            <button
              type="button"
              onClick={() => openTab('models')}
              className="h-8 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12px] font-semibold transition-colors active:scale-[0.97] flex items-center justify-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>接入模型</span>
            </button>
          </div>
        </div>

        <div className="h-px bg-[var(--border-hairline)] mx-3" />

        {/* Real Local Tools Shortcuts */}
        <div className="p-1.5 space-y-0.5">
          <button
            type="button"
            onClick={() => {
              onClose();
              onDetectLocalModels();
            }}
            className="w-full px-2.5 py-2 rounded-lg flex items-center justify-between text-[12.5px] hover:bg-white/[0.06] transition-colors active:scale-[0.98]"
          >
            <span className="flex items-center gap-2.5">
              <Radar className="w-4 h-4 text-[var(--text-secondary)]" />
              <span>探测本机 Ollama / 环境变量</span>
            </span>
          </button>

          <button
            type="button"
            onClick={async () => {
              onClose();
              const p = await bridge.revealModelsFile();
              if (p) onShowToast(`已定位 ${p}`);
            }}
            className="w-full px-2.5 py-2 rounded-lg flex items-center justify-between text-[12.5px] hover:bg-white/[0.06] transition-colors active:scale-[0.98]"
          >
            <span className="flex items-center gap-2.5">
              <FileJson className="w-4 h-4 text-[var(--text-secondary)]" />
              <span>定位 models.json</span>
            </span>
          </button>

          <button
            type="button"
            onClick={async () => {
              onClose();
              const d = await bridge.openDataDir();
              if (d) onShowToast(`已打开数据目录：${d}`);
            }}
            className="w-full px-2.5 py-2 rounded-lg flex items-center justify-between text-[12.5px] hover:bg-white/[0.06] transition-colors active:scale-[0.98]"
          >
            <span className="flex items-center gap-2.5">
              <FolderOpen className="w-4 h-4 text-[var(--text-secondary)]" />
              <span>打开 SQLite 数据目录</span>
            </span>
          </button>
        </div>

        <div className="h-px bg-[var(--border-hairline)] mx-3" />

        {/* Settings & Appearance */}
        <div className="p-1.5 space-y-0.5">
          <button
            type="button"
            onClick={() => openTab('general')}
            className="w-full px-2.5 py-2 rounded-lg flex items-center justify-between text-[12.5px] hover:bg-white/[0.06] transition-colors active:scale-[0.98]"
          >
            <span className="flex items-center gap-2.5">
              <Settings className="w-4 h-4 text-[var(--text-secondary)]" />
              <span>设置</span>
            </span>
            <span className="text-[11px] text-[var(--text-muted)] font-mono">Ctrl+,</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowThemeSubmenu((v) => !v)}
              className="w-full px-2.5 py-2 rounded-lg flex items-center justify-between text-[12.5px] hover:bg-white/[0.06] transition-colors active:scale-[0.98]"
            >
              <span className="flex items-center gap-2.5">
                <Palette className="w-4 h-4 text-[var(--text-secondary)]" />
                <span>外观</span>
              </span>
              <ChevronRight
                className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform ${
                  showThemeSubmenu ? 'rotate-90' : ''
                }`}
              />
            </button>

            {showThemeSubmenu && (
              <div className="mx-2 my-1 p-1 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-hairline)] grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'dark', label: '深色', icon: <Moon className="w-3 h-3" /> },
                    { id: 'light', label: '浅色', icon: <Sun className="w-3 h-3" /> },
                    { id: 'system', label: '系统', icon: <Monitor className="w-3 h-3" /> },
                  ] as const
                ).map((item) => {
                  const active = theme === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onChangeTheme(item.id);
                        onShowToast(`已切换为${item.label}外观`);
                      }}
                      className={`py-1.5 rounded-md text-[11.5px] flex items-center justify-center gap-1 transition-colors ${
                        active
                          ? 'bg-[var(--surface-selected)] text-[var(--text-primary)] font-medium'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                      {active && <Check className="w-2.5 h-2.5 text-[var(--accent-mint)]" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => openTab('memory')}
            className="w-full px-2.5 py-2 rounded-lg flex items-center justify-between text-[12.5px] hover:bg-white/[0.06] transition-colors active:scale-[0.98]"
          >
            <span className="flex items-center gap-2.5">
              <Lightbulb className="w-4 h-4 text-[var(--text-secondary)]" />
              <span>记忆与进化</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => openTab('usage')}
            className="w-full px-2.5 py-2 rounded-lg flex items-center justify-between text-[12.5px] hover:bg-white/[0.06] transition-colors active:scale-[0.98]"
          >
            <span className="flex items-center gap-2.5">
              <BarChart3 className="w-4 h-4 text-[var(--text-secondary)]" />
              <span>Token 用量统计</span>
            </span>
            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
              {usage.totalRequests} 次
            </span>
          </button>
        </div>
      </div>
    </>
  );
};
