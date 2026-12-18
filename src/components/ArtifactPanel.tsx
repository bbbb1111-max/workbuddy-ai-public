import React, { useEffect, useState } from 'react';
import {
  Eye,
  Code2,
  Copy,
  Check,
  Download,
  RefreshCw,
  X,
  Layers,
  Monitor,
  Smartphone,
  Maximize2,
  Minimize2,
  ExternalLink,
} from 'lucide-react';
import type { ArtifactItem } from '../types';
import { bridge } from '../services/bridge';

interface ArtifactPanelProps {
  artifacts: ArtifactItem[];
  selectedArtifactId: string | null;
  allowScripts?: boolean;
  onSelectArtifact: (id: string) => void;
  onClose: () => void;
  onShowToast: (msg: string) => void;
}

export const ArtifactPanel: React.FC<ArtifactPanelProps> = ({
  artifacts,
  selectedArtifactId,
  allowScripts = true,
  onSelectArtifact,
  onClose,
  onShowToast,
}) => {
  const [viewMode, setViewMode] = useState<'preview' | 'code'>('preview');
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [fullscreen, setFullscreen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [panelWidth, setPanelWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('wb:artifact-width'));
      if (saved >= 360 && saved <= 1100) return saved;
    } catch {
      // ignore
    }
    return 520;
  });
  const [resizing, setResizing] = useState(false);

  useEffect(() => {
    if (!resizing) return;
    const onMove = (e: MouseEvent) => {
      const maxW = Math.max(420, Math.floor(window.innerWidth * 0.72));
      const next = Math.min(maxW, Math.max(360, window.innerWidth - e.clientX));
      setPanelWidth(next);
    };
    const onUp = () => {
      setResizing(false);
      try {
        localStorage.setItem('wb:artifact-width', String(panelWidth));
      } catch {
        // ignore
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [resizing, panelWidth]);

  const activeArtifact =
    artifacts.find((a) => a.id === selectedArtifactId) || artifacts[artifacts.length - 1] || null;

  const handleCopy = () => {
    if (!activeArtifact) return;
    navigator.clipboard.writeText(activeArtifact.code).catch(() => {});
    setCopied(true);
    onShowToast('产物源码已复制到剪贴板');
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = async () => {
    if (!activeArtifact) return;
    const saved =
      activeArtifact.language === 'markdown'
        ? await bridge.saveMarkdownFile(activeArtifact.title, activeArtifact.code)
        : await bridge.saveHtmlArtifact(activeArtifact.title, activeArtifact.code);
    if (saved) {
      onShowToast(`已导出到本地：${saved}`);
    }
  };

  const containerClass = fullscreen
    ? 'fixed inset-4 z-50 rounded-2xl bg-[var(--surface-sidebar)] border border-[var(--border-subtle)] flex flex-col overflow-hidden'
    : 'relative h-full bg-[var(--surface-sidebar)] border-l border-[var(--border-hairline)] flex flex-col shrink-0';

  return (
    <>
      {fullscreen && (
        <div
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-[2px]"
          onClick={() => setFullscreen(false)}
        />
      )}

      <aside
        className={containerClass}
        style={
          fullscreen
            ? { boxShadow: 'var(--shadow-modal)' }
            : { width: `${panelWidth}px` }
        }
      >
        {/* Drag-to-resize handle on left edge */}
        {!fullscreen && (
          <div
            role="separator"
            aria-orientation="vertical"
            title="拖动调整预览宽度（双击重置）"
            onMouseDown={() => setResizing(true)}
            onDoubleClick={() => {
              setPanelWidth(520);
              try {
                localStorage.setItem('wb:artifact-width', '520');
              } catch {
                // ignore
              }
            }}
            className={`absolute left-0 top-0 bottom-0 w-1.5 -ml-[3px] z-20 cursor-col-resize transition-colors ${
              resizing ? 'bg-[var(--accent-mint)]/70' : 'hover:bg-white/20'
            }`}
          />
        )}
        {/* Header */}
        <div className="h-12 shrink-0 px-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
            <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
              {activeArtifact ? activeArtifact.title : '产物预览'}
            </span>
          </div>

          <div className="flex items-center gap-1">
            {activeArtifact && (
              <>
                <div className="flex items-center p-0.5 rounded-lg bg-white/[0.05] border border-[var(--border-hairline)] mr-1">
                  <button
                    type="button"
                    onClick={() => setViewMode('preview')}
                    className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11.5px] transition-colors ${
                      viewMode === 'preview'
                        ? 'bg-[var(--surface-selected)] text-[var(--text-primary)] font-medium'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Eye className="w-3 h-3" />
                    <span>预览</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('code')}
                    className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11.5px] transition-colors ${
                      viewMode === 'code'
                        ? 'bg-[var(--surface-selected)] text-[var(--text-primary)] font-medium'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Code2 className="w-3 h-3" />
                    <span>源码</span>
                  </button>
                </div>

                {viewMode === 'preview' && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setViewport((v) => (v === 'desktop' ? 'mobile' : 'desktop'))
                      }
                      title={viewport === 'desktop' ? '切换为手机视口 (390px)' : '切换为桌面视口'}
                      className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors active:scale-[0.95] ${
                        viewport === 'mobile'
                          ? 'bg-[var(--surface-selected)] text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06]'
                      }`}
                    >
                      {viewport === 'desktop' ? (
                        <Smartphone className="w-3.5 h-3.5" />
                      ) : (
                        <Monitor className="w-3.5 h-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setReloadKey((k) => k + 1)}
                      title="刷新预览"
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06] transition-colors active:scale-[0.95]"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={handleCopy}
                  title="复制源码"
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06] transition-colors active:scale-[0.95]"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-[var(--accent-mint)]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>

                {activeArtifact.filePath && (
                  <button
                    type="button"
                    onClick={() => bridge.openLocalPath(activeArtifact.filePath!)}
                    title={`用系统程序打开：${activeArtifact.filePath}`}
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06] transition-colors active:scale-[0.95]"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleDownload}
                  title="导出独立文件"
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06] transition-colors active:scale-[0.95]"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => setFullscreen((v) => !v)}
                  title={fullscreen ? '退出全屏预览' : '全屏预览'}
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06] transition-colors active:scale-[0.95]"
                >
                  {fullscreen ? (
                    <Minimize2 className="w-3.5 h-3.5" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setFullscreen(false);
                onClose();
              }}
              title="收起产物面板"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06] transition-colors active:scale-[0.95]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Multi-Artifact switcher */}
        {artifacts.length > 1 && (
          <div className="px-3 py-1.5 border-b border-[var(--border-hairline)] flex items-center gap-1.5 overflow-x-auto bg-[var(--surface-canvas)]/50">
            {artifacts.map((art) => (
              <button
                key={art.id}
                type="button"
                onClick={() => onSelectArtifact(art.id)}
                className={`px-2.5 py-1 rounded-md text-[11.5px] whitespace-nowrap transition-colors ${
                  activeArtifact?.id === art.id
                    ? 'bg-[var(--surface-selected)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-[var(--text-primary)]'
                }`}
              >
                {art.title}
              </button>
            ))}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 min-h-0 relative bg-[var(--surface-canvas)] flex items-center justify-center overflow-auto">
          {!activeArtifact ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-8">
              <div className="w-11 h-11 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] flex items-center justify-center mb-3">
                <Eye className="w-5 h-5 text-[var(--text-muted)]" />
              </div>
              <div className="text-[14px] font-medium text-[var(--text-primary)]">
                暂无可预览产物
              </div>
              <p className="text-[12.5px] text-[var(--text-muted)] mt-1.5 max-w-xs leading-relaxed">
                当 AI 输出 HTML / SVG 页面或文档交付件时，会自动汇集在此处供你即时交互预览。
              </p>
            </div>
          ) : viewMode === 'preview' &&
            (activeArtifact.language === 'html' || activeArtifact.language === 'svg') ? (
            <div
              className={
                viewport === 'mobile'
                  ? 'w-[390px] h-[min(740px,92%)] rounded-[24px] overflow-hidden border-[6px] border-[#26262a] shadow-2xl bg-[#111112] transition-transform'
                  : 'w-full h-full'
              }
            >
              <iframe
                key={`${activeArtifact.id}-${reloadKey}-${allowScripts ? 'js' : 'nojs'}`}
                title={activeArtifact.title}
                srcDoc={activeArtifact.code}
                sandbox={allowScripts ? 'allow-scripts allow-forms allow-modals' : 'allow-forms'}
                className={`w-full h-full border-0 bg-[#111112] ${
                  resizing ? 'pointer-events-none' : ''
                }`}
              />
            </div>
          ) : (
            <pre className="w-full h-full overflow-auto p-4 text-[12px] leading-relaxed font-mono text-[var(--text-secondary)] select-text">
              <code>{activeArtifact.code}</code>
            </pre>
          )}
        </div>
      </aside>
    </>
  );
};
