import React, { useState } from 'react';
import { ExternalLink, RefreshCw, X, Globe, ShieldCheck } from 'lucide-react';
import { bridge } from '../services/bridge';

interface LinkPreviewModalProps {
  url: string;
  onClose: () => void;
}

/**
 * Built-in link viewer when Settings -> General -> Link Open Mode is set to "内置打开".
 */
export const LinkPreviewModal: React.FC<LinkPreviewModalProps> = ({ url, onClose }) => {
  const [reloadKey, setReloadKey] = useState(0);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-5"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-[980px] max-w-[94vw] h-[720px] max-h-[88vh] rounded-2xl bg-[var(--surface-sidebar)] border border-[var(--border-subtle)] overflow-hidden flex flex-col"
        style={{ boxShadow: 'var(--shadow-modal)' }}
      >
        {/* Browser address bar */}
        <div className="h-11 shrink-0 px-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <Globe className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
            <div className="flex-1 min-w-0 px-2.5 py-1 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-hairline)] flex items-center gap-2">
              <ShieldCheck className="w-3 h-3 text-[var(--accent-mint)] shrink-0" />
              <span className="text-[12px] font-mono text-[var(--text-secondary)] truncate">
                {url}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              title="重新加载"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06] transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                bridge.openExternal(url);
                onClose();
              }}
              className="h-7 px-2.5 rounded-lg bg-[var(--surface-input)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[11.5px] text-[var(--text-primary)] flex items-center gap-1 transition-colors active:scale-[0.96]"
            >
              <ExternalLink className="w-3 h-3" />
              <span>系统浏览器打开</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭内置预览"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sandboxed web frame with fallback notice */}
        <div className="flex-1 min-h-0 relative bg-white">
          <iframe
            key={reloadKey}
            src={url}
            title={url}
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
            className="w-full h-full border-0"
          />
          <div className="pointer-events-none absolute bottom-3 right-3 px-2.5 py-1 rounded-lg bg-black/75 text-[11px] text-zinc-300">
            若目标站点禁止内嵌展示，请点击右上角「系统浏览器打开」
          </div>
        </div>
      </div>
    </div>
  );
};
