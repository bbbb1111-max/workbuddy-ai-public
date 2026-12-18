import React, { useEffect, useState } from 'react';
import { X, FolderPlus, Folder, Star, Trash2, Pin, ShieldCheck } from 'lucide-react';
import type { TaskGroup } from '../types';
import { bridge } from '../services/bridge';

interface GroupModalProps {
  mode: 'create' | 'edit';
  initialGroup?: TaskGroup | null;
  initialFolder?: string;
  onSave: (payload: {
    name: string;
    folders: string[];
    primaryFolder: string | null;
    pinned: boolean;
  }) => Promise<void> | void;
  onClose: () => void;
  onShowToast: (msg: string) => void;
}

const getBaseName = (p: string) => {
  const cleaned = p.trim().replace(/[/\\]+$/, '');
  const parts = cleaned.split(/[/\\]/).filter(Boolean);
  return parts[parts.length - 1] || cleaned;
};

const normKey = (p: string) => (p.trim().replace(/[/\\]+$/, '') || p.trim()).toLowerCase();

export const GroupModal: React.FC<GroupModalProps> = ({
  mode,
  initialGroup,
  initialFolder,
  onSave,
  onClose,
  onShowToast,
}) => {
  const [name, setName] = useState(
    initialGroup?.name || (initialFolder ? getBaseName(initialFolder) : '')
  );
  const [folders, setFolders] = useState<string[]>(() => {
    if (initialGroup?.folders && initialGroup.folders.length > 0) {
      return [...initialGroup.folders];
    }
    if (initialFolder?.trim()) {
      return [initialFolder.trim().replace(/[/\\]+$/, '') || initialFolder.trim()];
    }
    return [];
  });
  const [primaryFolder, setPrimaryFolder] = useState<string | null>(() => {
    if (initialGroup?.primaryFolder) return initialGroup.primaryFolder;
    if (initialGroup?.folders?.[0]) return initialGroup.folders[0];
    if (initialFolder?.trim()) {
      return initialFolder.trim().replace(/[/\\]+$/, '') || initialFolder.trim();
    }
    return null;
  });
  const [pinned, setPinned] = useState(Boolean(initialGroup?.pinned));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleAddFolder = async () => {
    if (folders.length >= 16) {
      onShowToast('单个分组最多支持关联 16 个本地文件夹');
      return;
    }
    const picked = await bridge.pickFolder();
    if (!picked) return;
    const cleaned = picked.trim().replace(/[/\\]+$/, '') || picked.trim();
    if (!cleaned) return;
    if (folders.some((f) => normKey(f) === normKey(cleaned))) {
      onShowToast('该本地文件夹已在当前分组的关联列表中');
      return;
    }
    const next = [...folders, cleaned];
    setFolders(next);
    if (!primaryFolder) {
      setPrimaryFolder(cleaned);
    }
    if (!name.trim()) {
      setName(getBaseName(cleaned));
    }
  };

  const handleRemoveFolder = (folder: string) => {
    const key = normKey(folder);
    const next = folders.filter((f) => normKey(f) !== key);
    setFolders(next);
    if (primaryFolder && normKey(primaryFolder) === key) {
      setPrimaryFolder(next[0] || null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      onShowToast('请输入分组名称');
      return;
    }
    setSaving(true);
    try {
      await onSave({
        name: trimmed,
        folders,
        primaryFolder: primaryFolder || folders[0] || null,
        pinned,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="animate-popover-in w-full max-w-[496px] rounded-[16px] bg-[var(--surface-popover)] border border-[var(--border-subtle)] overflow-hidden"
        style={{ boxShadow: 'var(--shadow-popover)' }}
      >
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
              {mode === 'create' ? '新建分组' : '编辑分组'}
            </h2>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
              按项目或工作事项归类任务，并可关联最多 16 个本地文件夹作为 Agent 上下文目录。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.06] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
          {/* Group Name */}
          <div>
            <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1.5">
              分组名称
            </label>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：前端重构、Q4 周报、资料调研..."
              className="w-full h-9 px-3 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-subtle)] focus:border-[var(--border-strong)] text-[13px] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none"
            />
          </div>

          {/* Local Folders Association */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                关联本地文件夹（{folders.length} / 16，可选）
              </span>
              <button
                type="button"
                disabled={folders.length >= 16}
                onClick={handleAddFolder}
                className="h-7 px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-[12px] text-[var(--text-primary)] flex items-center gap-1.5 transition-colors active:scale-[0.97] disabled:opacity-40"
              >
                <FolderPlus className="w-3.5 h-3.5 text-[var(--accent-mint)]" />
                <span>添加文件夹</span>
              </button>
            </div>

            {folders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface-canvas)]/50 px-4 py-5 text-center">
                <div className="text-[12.5px] text-[var(--text-secondary)]">
                  暂未关联本地文件夹（纯主题分组）
                </div>
                <div className="text-[11.5px] text-[var(--text-muted)] mt-1">
                  点击右上角「添加文件夹」可将项目目录绑定到该分组；未绑定也可直接归类任务。
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] max-h-[210px] overflow-y-auto">
                {folders.map((folder) => {
                  const isPrimary =
                    Boolean(primaryFolder) && normKey(primaryFolder!) === normKey(folder);
                  return (
                    <div
                      key={folder}
                      className="px-3 py-2.5 flex items-center justify-between gap-2.5 hover:bg-white/[0.02]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <Folder
                          className={`w-4 h-4 shrink-0 ${
                            isPrimary ? 'text-[var(--accent-mint)]' : 'text-[var(--text-muted)]'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                              {getBaseName(folder)}
                            </span>
                            {isPrimary && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded bg-[var(--accent-mint-soft)] text-[10px] font-medium text-[var(--accent-mint)] shrink-0">
                                <Star className="w-2.5 h-2.5 fill-current" />
                                主要
                              </span>
                            )}
                          </div>
                          <div
                            title={folder}
                            className="text-[11px] font-mono text-[var(--text-muted)] truncate mt-0.5"
                          >
                            {folder}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {!isPrimary && (
                          <button
                            type="button"
                            onClick={() => setPrimaryFolder(folder)}
                            className="h-6 px-2 rounded-md text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.07] transition-colors"
                          >
                            设为主要
                          </button>
                        )}
                        <button
                          type="button"
                          title="解除文件夹关联（不会删除本地文件）"
                          onClick={() => handleRemoveFolder(folder)}
                          className="w-6 h-6 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--accent-danger)] hover:bg-red-500/10 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-2 flex items-start gap-1.5 text-[11px] text-[var(--text-muted)] leading-relaxed">
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent-mint)] shrink-0 mt-0.5" />
              <span>
                解除关联或删除分组不会删除电脑本地的原始文件。设为「主要」的文件夹将作为组内任务的默认工作区，其余关联目录自动授权 Agent 读取与检索。
              </span>
            </div>
          </div>

          {/* Pin Toggle */}
          <div className="px-3.5 py-2.5 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[12.5px] text-[var(--text-primary)]">
              <Pin className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
              <span>置顶该分组到左侧顶部「置顶」区</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={pinned}
              onClick={() => setPinned((v) => !v)}
              className={`relative w-9 h-[20px] rounded-full transition-colors cursor-pointer shrink-0 ${
                pinned ? 'bg-[var(--accent-mint)]' : 'bg-[#3a3a3f]'
              }`}
            >
              <span
                className={`block w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${
                  pinned ? 'translate-x-[18px]' : 'translate-x-[2px]'
                }`}
              />
            </button>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--border-hairline)] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3.5 rounded-lg text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06] transition-colors"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving || !name.trim()}
            className="h-8 px-4 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12.5px] font-semibold transition-colors active:scale-[0.97] disabled:opacity-45"
          >
            {saving ? '保存中...' : mode === 'create' ? '创建分组' : '保存修改'}
          </button>
        </div>
      </form>
    </div>
  );
};
