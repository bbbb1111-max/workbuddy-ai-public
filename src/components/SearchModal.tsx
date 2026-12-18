import React, { useEffect, useState } from 'react';
import { Search, MessageSquare, X, Loader2 } from 'lucide-react';
import type { TaskItem } from '../types';
import { bridge } from '../services/bridge';

interface SearchModalProps {
  tasks: TaskItem[];
  onSelect: (taskId: string) => void;
  onClose: () => void;
}

interface SearchHit {
  id: string;
  title: string;
  snippet: string;
  updatedAt: number;
}

export const SearchModal: React.FC<SearchModalProps> = ({ tasks, onSelect, onClose }) => {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [remoteHits, setRemoteHits] = useState<SearchHit[] | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setRemoteHits(null);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await bridge.searchTasks(q);
        if (!cancelled) {
          setRemoteHits(res.results || []);
        }
      } catch {
        if (!cancelled) {
          setRemoteHits(null);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const displayList: SearchHit[] = (() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return tasks.map((t) => ({
        id: t.id,
        title: t.title,
        snippet: t.messages[0]?.content || '',
        updatedAt: t.updatedAt,
      }));
    }
    if (remoteHits !== null) {
      return remoteHits;
    }
    return tasks
      .filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.messages.some(
            (m) =>
              m.content.toLowerCase().includes(q) ||
              (m.thinking || '').toLowerCase().includes(q)
          )
      )
      .map((t) => ({
        id: t.id,
        title: t.title,
        snippet: t.messages[0]?.content || '',
        updatedAt: t.updatedAt,
      }));
  })();

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] bg-black/65 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="animate-modal-in w-full max-w-lg rounded-2xl bg-[var(--surface-popover)] overflow-hidden"
        style={{ boxShadow: 'var(--shadow-modal)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-[var(--border-hairline)] flex items-center gap-2.5">
          {searching ? (
            <Loader2 className="w-4 h-4 text-[var(--accent-mint)] animate-spin shrink-0" />
          ) : (
            <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
          )}
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
            placeholder="SQLite 全文检索历史任务、对话正文与思考过程..."
            className="flex-1 bg-transparent text-[14px] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.06]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-0.5">
          {displayList.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-[var(--text-muted)]">
              未找到匹配的任务
            </div>
          ) : (
            displayList.map((task) => (
              <button
                key={task.id}
                type="button"
                onClick={() => {
                  onSelect(task.id);
                  onClose();
                }}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/[0.06] text-left transition-colors active:scale-[0.99]"
              >
                <MessageSquare className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] text-[var(--text-primary)] truncate">
                    {task.title}
                  </div>
                  {task.snippet && (
                    <div className="text-[11.5px] text-[var(--text-muted)] truncate mt-0.5">
                      {task.snippet}
                    </div>
                  )}
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
