import React, { useMemo, useState } from 'react';
import {
  PlusCircle,
  Bot,
  Puzzle,
  Clock,
  BookOpen,
  LayoutGrid,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  Bell,
  Activity,
  Trash2,
  FolderPlus,
  Loader2,
  Plus,
  Settings,
  Sparkles,
  MoreHorizontal,
  Pin,
  PinOff,
  Pencil,
  FolderInput,
  Download,
  Archive,
  Eye,
  EyeOff,
  ArrowUpDown,
  SlidersHorizontal,
  Check,
  ExternalLink,
} from 'lucide-react';
import type {
  AppNotification,
  NavTab,
  SettingsTab,
  TaskGroup,
  TaskItem,
  ThemeMode,
  UsageSummary,
} from '../types';
import { formatTimeLabel } from '../utils/artifacts';
import { t, type AppLanguage } from '../utils/i18n';
import { bridge } from '../services/bridge';
import { CuteUserAvatar, UserProfilePopover } from './UserProfilePopover';

interface SidebarProps {
  language: AppLanguage;
  activeNav: NavTab;
  onSelectNav: (nav: NavTab) => void;
  tasks: TaskItem[];
  groups: TaskGroup[];
  activeTaskId: string;
  hideOtherSectionsInRecent: boolean;
  onToggleHideOtherSectionsInRecent: () => void;
  sidebarSectionOrder: 'recent-first' | 'groups-first';
  onToggleSidebarSectionOrder: () => void;
  hideEmptyGroups: boolean;
  onToggleHideEmptyGroups: () => void;
  notifications: AppNotification[];
  onMarkAllNotificationsRead: () => void;
  onClearNotifications: () => void;
  onSelectNotification: (n: AppNotification) => void;
  onSelectTask: (taskId: string) => void;
  onNewTask: (groupId?: string | null) => void;
  onDeleteTask: (taskId: string) => void;
  onArchiveTask: (taskId: string) => void;
  onRenameTask: (taskId: string, title: string) => void;
  onTogglePinTask: (taskId: string) => void;
  onMoveTaskToGroup: (taskId: string, groupId: string | null) => void;
  onExportTaskMarkdown: (taskId: string) => void;
  onOpenCreateGroup: (assignTaskId?: string) => void;
  onOpenEditGroup: (group: TaskGroup) => void;
  onRenameGroup: (groupId: string, name: string) => void;
  onTogglePinGroup: (groupId: string) => void;
  onReorderGroups: (orderedIds: string[]) => void;
  onDeleteGroup: (groupId: string) => void;
  onToggleGroup: (groupId: string) => void;
  onOpenSettingsTab: (tab: SettingsTab) => void;
  onDetectLocalModels: () => void;
  userName: string;
  backendOnline: boolean;
  modelCount: number;
  usage: UsageSummary;
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  onShowToast: (msg: string) => void;
}

type ContextMenuState =
  | { kind: 'task'; taskId: string; x: number; y: number }
  | { kind: 'group'; groupId: string; x: number; y: number }
  | null;

type DragPayload =
  | { kind: 'task'; id: string }
  | { kind: 'group'; id: string }
  | null;

const getPathBaseName = (p?: string | null) => {
  if (!p) return '';
  const cleaned = p.trim().replace(/[/\\]+$/, '');
  const parts = cleaned.split(/[/\\]/).filter(Boolean);
  return parts[parts.length - 1] || cleaned;
};

export const Sidebar: React.FC<SidebarProps> = ({
  language,
  activeNav,
  onSelectNav,
  tasks,
  groups,
  activeTaskId,
  hideOtherSectionsInRecent,
  onToggleHideOtherSectionsInRecent,
  sidebarSectionOrder,
  onToggleSidebarSectionOrder,
  hideEmptyGroups,
  onToggleHideEmptyGroups,
  notifications,
  onMarkAllNotificationsRead,
  onClearNotifications,
  onSelectNotification,
  onSelectTask,
  onNewTask,
  onDeleteTask,
  onArchiveTask,
  onRenameTask,
  onTogglePinTask,
  onMoveTaskToGroup,
  onExportTaskMarkdown,
  onOpenCreateGroup,
  onOpenEditGroup,
  onRenameGroup,
  onTogglePinGroup,
  onReorderGroups,
  onDeleteGroup,
  onToggleGroup,
  onOpenSettingsTab,
  onDetectLocalModels,
  userName,
  backendOnline,
  modelCount,
  usage,
  theme,
  onChangeTheme,
  onShowToast,
}) => {
  const [pinnedSectionCollapsed, setPinnedSectionCollapsed] = useState(false);
  const [recentSectionCollapsed, setRecentSectionCollapsed] = useState(false);
  const [groupsSectionCollapsed, setGroupsSectionCollapsed] = useState(false);
  const [showAllRecent, setShowAllRecent] = useState(false);
  const [expandedGroupLists, setExpandedGroupLists] = useState<Record<string, boolean>>({});
  const [showDiscoverMenu, setShowDiscoverMenu] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showNotifyPopover, setShowNotifyPopover] = useState(false);

  const unreadNotifyCount = notifications.filter((n) => !n.read).length;

  const [ctxMenu, setCtxMenu] = useState<ContextMenuState>(null);
  const [showMoveSub, setShowMoveSub] = useState(false);

  const [renamingTaskId, setRenamingTaskId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [groupRenameDraft, setGroupRenameDraft] = useState('');

  // Real drag-and-drop state
  const [dragItem, setDragItem] = useState<DragPayload>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);

  const groupMap = useMemo(() => {
    const map = new Map<string, TaskGroup>();
    for (const g of groups) map.set(g.id, g);
    return map;
  }, [groups]);

  // Only non-archived tasks appear in the sidebar (archived tasks can be restored in Settings)
  const activeTasks = useMemo(() => tasks.filter((item) => !item.archived), [tasks]);

  // 1. Pinned section: BOTH pinned groups AND pinned tasks (never renders empty!)
  const pinnedGroups = useMemo(
    () =>
      groups
        .filter((g) => g.pinned)
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0)),
    [groups]
  );

  const pinnedTasks = useMemo(
    () =>
      activeTasks
        .filter((item) => item.pinned)
        .sort((a, b) => (a.pinOrder || 0) - (b.pinOrder || 0) || b.updatedAt - a.updatedAt),
    [activeTasks]
  );

  const hasPinnedItems = pinnedGroups.length > 0 || pinnedTasks.length > 0;

  // 2. Recent section: TRUE time-ordered stream of ALL active tasks (including grouped & pinned tasks!).
  // Users can toggle "隐藏其他分区的任务" to hide tasks already shown in Pinned or Groups.
  const recentTasks = useMemo(() => {
    const base = hideOtherSectionsInRecent
      ? activeTasks.filter((item) => !item.pinned && !item.groupId)
      : activeTasks;
    return [...base].sort((a, b) => b.updatedAt - a.updatedAt);
  }, [activeTasks, hideOtherSectionsInRecent]);

  const visibleRecent = showAllRecent ? recentTasks : recentTasks.slice(0, 6);

  // 3. Groups section: non-pinned groups ordered by sortOrder (pinned groups live in Pinned section)
  const unpinnedGroups = useMemo(() => {
    const sorted = groups
      .filter((g) => !g.pinned)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0));
    if (!hideEmptyGroups) return sorted;
    return sorted.filter((g) => activeTasks.some((item) => item.groupId === g.id));
  }, [groups, hideEmptyGroups, activeTasks]);

  const emptyGroupCount = useMemo(
    () =>
      groups.filter((g) => !g.pinned && !activeTasks.some((item) => item.groupId === g.id)).length,
    [groups, activeTasks]
  );

  const openTaskContextMenu = (e: React.MouseEvent, taskId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setShowMoveSub(false);
    const x = Math.min(e.clientX, window.innerWidth - 224);
    const y = Math.min(e.clientY, window.innerHeight - 310);
    setCtxMenu({ kind: 'task', taskId, x, y });
  };

  const openGroupContextMenu = (e: React.MouseEvent, groupId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const x = Math.min(e.clientX, window.innerWidth - 224);
    const y = Math.min(e.clientY, window.innerHeight - 260);
    setCtxMenu({ kind: 'group', groupId, x, y });
  };

  const commitTaskRename = (taskId: string) => {
    const trimmed = renameDraft.trim();
    if (trimmed) onRenameTask(taskId, trimmed);
    setRenamingTaskId(null);
  };

  const commitGroupRename = (groupId: string) => {
    const trimmed = groupRenameDraft.trim();
    if (trimmed) onRenameGroup(groupId, trimmed);
    setRenamingGroupId(null);
  };

  const handleDropOnGroup = (targetGroupId: string) => {
    if (!dragItem) return;
    if (dragItem.kind === 'task') {
      const task = tasks.find((x) => x.id === dragItem.id);
      if (task && task.groupId !== targetGroupId) {
        onMoveTaskToGroup(task.id, targetGroupId);
      }
    } else if (dragItem.kind === 'group' && dragItem.id !== targetGroupId) {
      const ordered = [...groups]
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0))
        .map((g) => g.id);
      const fromIdx = ordered.indexOf(dragItem.id);
      const toIdx = ordered.indexOf(targetGroupId);
      if (fromIdx !== -1 && toIdx !== -1) {
        ordered.splice(fromIdx, 1);
        ordered.splice(toIdx, 0, dragItem.id);
        onReorderGroups(ordered);
      }
    }
    setDragItem(null);
    setDragOverTarget(null);
  };

  const handleDropOnPinnedHeader = () => {
    if (!dragItem) return;
    if (dragItem.kind === 'task') {
      const task = tasks.find((x) => x.id === dragItem.id);
      if (task && !task.pinned) onTogglePinTask(task.id);
    } else if (dragItem.kind === 'group') {
      const grp = groups.find((g) => g.id === dragItem.id);
      if (grp && !grp.pinned) onTogglePinGroup(grp.id);
    }
    setDragItem(null);
    setDragOverTarget(null);
  };

  const handleDropOnRecentHeader = () => {
    if (!dragItem) return;
    if (dragItem.kind === 'task') {
      const task = tasks.find((x) => x.id === dragItem.id);
      if (task?.groupId) {
        onMoveTaskToGroup(task.id, null);
      }
    }
    setDragItem(null);
    setDragOverTarget(null);
  };

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ReactNode;
    badge?: string;
    onClick?: () => void;
  }> = [
    {
      id: 'chat',
      label: t(language, 'newTask'),
      icon: <PlusCircle className="w-[15px] h-[15px]" />,
      onClick: () => {
        onSelectNav('chat');
        onNewTask(null);
      },
    },
    {
      id: 'assistant',
      label: t(language, 'assistant'),
      icon: <Bot className="w-[15px] h-[15px]" />,
      badge: 'BETA',
    },
    {
      id: 'skills',
      label: t(language, 'skills'),
      icon: <Puzzle className="w-[15px] h-[15px]" />,
    },
    {
      id: 'schedule',
      label: t(language, 'schedule'),
      icon: <Clock className="w-[15px] h-[15px]" />,
    },
    {
      id: 'knowledge',
      label: t(language, 'knowledge'),
      icon: <BookOpen className="w-[15px] h-[15px]" />,
    },
    {
      id: 'discover',
      label: t(language, 'discover'),
      icon: <LayoutGrid className="w-[15px] h-[15px]" />,
    },
  ];

  const renderTaskRow = (
    task: TaskItem,
    opts?: { compact?: boolean; section?: 'pinned' | 'recent' | 'group' }
  ) => {
    const compact = Boolean(opts?.compact);
    const section = opts?.section || 'recent';
    const selected = activeNav === 'chat' && activeTaskId === task.id;
    const timeStr = formatTimeLabel(task.updatedAt);
    const ownerGroup = task.groupId ? groupMap.get(task.groupId) : undefined;
    const showGroupTag =
      ownerGroup && (section === 'recent' || section === 'pinned');

    if (renamingTaskId === task.id) {
      return (
        <div key={`${section}-${task.id}`} className="px-1 py-0.5">
          <input
            autoFocus
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
            onBlur={() => commitTaskRename(task.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitTaskRename(task.id);
              if (e.key === 'Escape') setRenamingTaskId(null);
            }}
            className="w-full h-7 px-2 rounded-md bg-[var(--surface-input)] border border-[var(--border-strong)] text-[12.5px] text-[var(--text-primary)]"
          />
        </div>
      );
    }

    return (
      <div
        key={`${section}-${task.id}`}
        draggable
        onDragStart={(e) => {
          setDragItem({ kind: 'task', id: task.id });
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', task.id);
        }}
        onDragEnd={() => {
          setDragItem(null);
          setDragOverTarget(null);
        }}
        onClick={() => {
          onSelectNav('chat');
          onSelectTask(task.id);
        }}
        onContextMenu={(e) => openTaskContextMenu(e, task.id)}
        title={
          ownerGroup
            ? `${task.title}\n所属分组：${ownerGroup.name}${
                ownerGroup.primaryFolder ? `\n目录：${ownerGroup.primaryFolder}` : ''
              }`
            : task.workspaceDir
            ? `${task.title}\n项目目录：${task.workspaceDir}`
            : task.title
        }
        className={`group ${
          compact ? 'h-[31px]' : 'h-[34px]'
        } flex items-center justify-between gap-1.5 px-2.5 rounded-lg cursor-pointer transition-colors ${
          dragItem?.kind === 'task' && dragItem.id === task.id ? 'opacity-45' : ''
        } ${
          selected
            ? 'bg-[var(--surface-selected)] text-[var(--text-primary)] font-medium'
            : compact
            ? 'text-[var(--text-secondary)] hover:bg-white/[0.045] hover:text-[var(--text-primary)]'
            : 'text-[var(--text-primary)]/85 hover:bg-white/[0.045]'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          {task.pinned && section !== 'group' && (
            <Pin className="w-3 h-3 text-[var(--text-muted)] shrink-0 rotate-45" />
          )}
          <span className={`truncate ${compact ? 'text-[12.5px]' : 'text-[13px]'}`}>
            {task.title}
          </span>
          {showGroupTag && (
            <span className="shrink-0 max-w-[62px] truncate px-1.5 py-[1px] rounded bg-white/[0.05] text-[10px] text-[var(--text-muted)]">
              {ownerGroup.name}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {task.status === 'running' ? (
            <Loader2 className="w-3.5 h-3.5 text-[var(--accent-mint)] animate-spin" />
          ) : task.status === 'unread' ? (
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-mint)] group-hover:hidden" />
          ) : timeStr ? (
            <span className="text-[11px] text-[var(--text-muted)] group-hover:hidden tabular-nums">
              {timeStr}
            </span>
          ) : null}

          <button
            type="button"
            title="任务操作"
            onClick={(e) => openTaskContextMenu(e, task.id)}
            className="hidden group-hover:flex items-center justify-center w-6 h-6 rounded hover:bg-white/[0.09] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
          >
            <MoreHorizontal className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  const renderGroupBlock = (group: TaskGroup, inPinnedSection = false) => {
    const groupTasks = activeTasks
      .filter((item) => item.groupId === group.id)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const showAllInGroup = Boolean(expandedGroupLists[group.id]);
    const visibleGroupTasks = showAllInGroup ? groupTasks : groupTasks.slice(0, 5);
    const isDropOver = dragOverTarget === `group:${group.id}`;
    const folderCount = group.folders?.length || 0;
    const primaryLabel = getPathBaseName(group.primaryFolder);

    return (
      <div
        key={group.id}
        onDragOver={(e) => {
          if (!dragItem) return;
          if (dragItem.kind === 'group' && dragItem.id === group.id) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          setDragOverTarget(`group:${group.id}`);
        }}
        onDragLeave={() => {
          if (dragOverTarget === `group:${group.id}`) setDragOverTarget(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          handleDropOnGroup(group.id);
        }}
        className={`rounded-lg transition-colors ${
          isDropOver
            ? 'ring-1 ring-[var(--accent-mint)] bg-[var(--accent-mint-soft)]'
            : ''
        }`}
      >
        {renamingGroupId === group.id ? (
          <div className="px-1 py-0.5">
            <input
              autoFocus
              value={groupRenameDraft}
              onChange={(e) => setGroupRenameDraft(e.target.value)}
              onBlur={() => commitGroupRename(group.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitGroupRename(group.id);
                if (e.key === 'Escape') setRenamingGroupId(null);
              }}
              className="w-full h-7 px-2 rounded-md bg-[var(--surface-input)] border border-[var(--border-strong)] text-[12.5px] text-[var(--text-primary)]"
            />
          </div>
        ) : (
          <div
            draggable
            onDragStart={(e) => {
              setDragItem({ kind: 'group', id: group.id });
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', group.id);
            }}
            onDragEnd={() => {
              setDragItem(null);
              setDragOverTarget(null);
            }}
            onClick={() => onToggleGroup(group.id)}
            onContextMenu={(e) => openGroupContextMenu(e, group.id)}
            title={
              folderCount > 0
                ? `${group.name}（关联 ${folderCount} 个本地文件夹）\n主要目录：${
                    group.primaryFolder || group.folders[0]
                  }${
                    folderCount > 1
                      ? `\n其他目录：\n${group.folders
                          .filter((f) => f !== (group.primaryFolder || group.folders[0]))
                          .join('\n')}`
                      : ''
                  }`
                : `${group.name}（未关联本地文件夹，可拖拽任务至此分组）`
            }
            className="group h-[32px] flex items-center justify-between gap-1 px-2 rounded-lg cursor-pointer text-[var(--text-primary)]/90 hover:bg-white/[0.045] transition-colors"
          >
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              {group.collapsed ? (
                <ChevronRight className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
              ) : (
                <ChevronDown className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
              )}
              {group.collapsed ? (
                <Folder
                  className={`w-3.5 h-3.5 shrink-0 ${
                    folderCount > 0 ? 'text-[var(--accent-mint)]/85' : 'text-[var(--text-secondary)]'
                  }`}
                />
              ) : (
                <FolderOpen
                  className={`w-3.5 h-3.5 shrink-0 ${
                    folderCount > 0 ? 'text-[var(--accent-mint)]/85' : 'text-[var(--text-secondary)]'
                  }`}
                />
              )}
              <span className="truncate text-[13px] font-medium">{group.name}</span>
              {inPinnedSection && (
                <Pin className="w-2.5 h-2.5 text-[var(--text-muted)] shrink-0 rotate-45" />
              )}
              {folderCount > 0 && primaryLabel && primaryLabel.toLowerCase() !== group.name.toLowerCase() && (
                <span className="shrink-0 max-w-[54px] truncate text-[10px] font-mono text-[var(--text-muted)]">
                  {folderCount > 1 ? `${folderCount}目录` : primaryLabel}
                </span>
              )}
              {folderCount > 1 && primaryLabel.toLowerCase() === group.name.toLowerCase() && (
                <span className="shrink-0 text-[10px] font-mono text-[var(--text-muted)]">
                  +{folderCount - 1}
                </span>
              )}
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              {groupTasks.length > 0 && (
                <span className="text-[11px] text-[var(--text-muted)] group-hover:hidden tabular-nums pr-1">
                  {groupTasks.length}
                </span>
              )}
              <button
                type="button"
                title="在此分组新建任务"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectNav('chat');
                  onNewTask(group.id);
                }}
                className="hidden group-hover:flex items-center justify-center w-6 h-6 rounded hover:bg-white/[0.09] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="分组管理"
                onClick={(e) => openGroupContextMenu(e, group.id)}
                className="hidden group-hover:flex items-center justify-center w-6 h-6 rounded hover:bg-white/[0.09] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
              >
                <MoreHorizontal className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {!group.collapsed && (
          <div className="mt-0.5 pl-4 space-y-0.5">
            {groupTasks.length === 0 ? (
              <div className="px-2.5 py-1.5 text-[11px] text-[var(--text-muted)]/75">
                拖入任务至此，或点 + 新建
              </div>
            ) : (
              <>
                {visibleGroupTasks.map((item) =>
                  renderTaskRow(item, { compact: true, section: 'group' })
                )}
                {groupTasks.length > 5 && (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedGroupLists((prev) => ({ ...prev, [group.id]: !prev[group.id] }))
                    }
                    className="px-2.5 py-1 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors tabular-nums"
                  >
                    {showAllInGroup ? '收起' : `查看更多 (${groupTasks.length})`}
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    );
  };

  const recentSectionNode = (
    <div key="section-recent">
      <div
        onDragOver={(e) => {
          if (dragItem?.kind === 'task') {
            const dragged = tasks.find((x) => x.id === dragItem.id);
            if (dragged?.groupId) {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              setDragOverTarget('recent-header');
            }
          }
        }}
        onDragLeave={() => {
          if (dragOverTarget === 'recent-header') setDragOverTarget(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          handleDropOnRecentHeader();
        }}
        className={`px-2 mb-1.5 h-6 rounded-md flex items-center justify-between transition-colors ${
          dragOverTarget === 'recent-header'
            ? 'bg-[var(--accent-mint-soft)] ring-1 ring-[var(--accent-mint)]'
            : ''
        }`}
      >
        <button
          type="button"
          onClick={() => setRecentSectionCollapsed((v) => !v)}
          className="flex items-center gap-1 text-[11.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
        >
          {recentSectionCollapsed ? (
            <ChevronRight className="w-3 h-3" />
          ) : (
            <ChevronDown className="w-3 h-3" />
          )}
          <span>{t(language, 'recent')}</span>
          <span className="text-[10.5px] opacity-75 tabular-nums">({recentTasks.length})</span>
          {dragOverTarget === 'recent-header' && (
            <span className="ml-1 text-[10.5px] text-[var(--accent-mint)]">松开移出分组</span>
          )}
        </button>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onToggleHideOtherSectionsInRecent}
            title={
              hideOtherSectionsInRecent
                ? '已隐藏其他分区的任务（点击恢复显示全部最近任务）'
                : '隐藏其他分区的任务（隐藏已在置顶或分组中展示的任务）'
            }
            className={`p-1 rounded transition-colors ${
              hideOtherSectionsInRecent
                ? 'text-[var(--accent-mint)] bg-[var(--accent-mint-soft)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.07]'
            }`}
          >
            {hideOtherSectionsInRecent ? (
              <EyeOff className="w-3 h-3" />
            ) : (
              <Eye className="w-3 h-3" />
            )}
          </button>
          <button
            type="button"
            onClick={onToggleSidebarSectionOrder}
            title="上下互换「最近」与「分组」顺序"
            className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.07] transition-colors"
          >
            <ArrowUpDown className="w-3 h-3" />
          </button>
        </div>
      </div>

      {!recentSectionCollapsed && (
        <>
          {visibleRecent.length === 0 ? (
            <div className="px-2.5 py-2 text-[11.5px] text-[var(--text-muted)]">
              {hideOtherSectionsInRecent ? '暂无未归类任务' : '暂无最近任务'}
            </div>
          ) : (
            <div className="space-y-0.5">
              {visibleRecent.map((item) => renderTaskRow(item, { compact: false, section: 'recent' }))}
            </div>
          )}

          {recentTasks.length > 6 && (
            <button
              type="button"
              onClick={() => setShowAllRecent((v) => !v)}
              className="mt-1 px-2.5 py-1 text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors tabular-nums"
            >
              {showAllRecent ? '收起列表' : `查看更多 (${recentTasks.length})`}
            </button>
          )}
        </>
      )}
    </div>
  );

  const groupsSectionNode = (
    <div key="section-groups">
      <div className="px-2 mb-1.5 h-6 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setGroupsSectionCollapsed((v) => !v)}
          className="flex items-center gap-1 text-[11.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
        >
          {groupsSectionCollapsed ? (
            <ChevronRight className="w-3 h-3" />
          ) : (
            <ChevronDown className="w-3 h-3" />
          )}
          <span>{t(language, 'groups')}</span>
          <span className="text-[10.5px] opacity-75 tabular-nums">({unpinnedGroups.length})</span>
        </button>

        <div className="flex items-center gap-0.5">
          {(emptyGroupCount > 0 || hideEmptyGroups) && (
            <button
              type="button"
              onClick={onToggleHideEmptyGroups}
              title={hideEmptyGroups ? '显示空分组' : `隐藏空分组 (${emptyGroupCount})`}
              className={`p-1 rounded transition-colors ${
                hideEmptyGroups
                  ? 'text-[var(--accent-mint)] bg-[var(--accent-mint-soft)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.07]'
              }`}
            >
              <SlidersHorizontal className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenCreateGroup()}
            title="新建项目分组（可关联最多 16 个本地文件夹）"
            className="p-1 rounded hover:bg-white/[0.07] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!groupsSectionCollapsed && (
        <div className="space-y-1">
          {unpinnedGroups.length === 0 ? (
            <button
              type="button"
              onClick={() => onOpenCreateGroup()}
              className="w-full px-2.5 py-2 rounded-lg border border-dashed border-[var(--border-hairline)] hover:border-[var(--border-subtle)] text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-secondary)] transition-colors text-left flex items-center gap-1.5"
            >
              <FolderPlus className="w-3.5 h-3.5 shrink-0" />
              <span>新建分组并关联本地文件夹...</span>
            </button>
          ) : (
            unpinnedGroups.map((group) => renderGroupBlock(group, false))
          )}
        </div>
      )}
    </div>
  );

  const ctxTask =
    ctxMenu?.kind === 'task' ? tasks.find((item) => item.id === ctxMenu.taskId) || null : null;
  const ctxGroup =
    ctxMenu?.kind === 'group' ? groups.find((g) => g.id === ctxMenu.groupId) || null : null;
  const ctxTaskFolder =
    ctxTask?.workspaceDir ||
    (ctxTask?.groupId ? groupMap.get(ctxTask.groupId)?.primaryFolder : null) ||
    null;

  return (
    <aside className="relative w-[248px] shrink-0 h-full bg-[var(--surface-sidebar)] border-r border-[var(--border-hairline)] flex flex-col select-none">
      {/* Brand header */}
      <div className="px-4 pt-3.5 pb-3 flex items-start justify-between">
        <div>
          <div className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)] leading-tight">
            WorkBuddy
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
            AI Agent 工作台
          </div>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setShowDiscoverMenu((v) => !v)}
            className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.1] border border-[var(--border-hairline)] text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors active:scale-[0.96]"
          >
            <span>{t(language, 'discoverApps')}</span>
            <ChevronDown className="w-3 h-3" />
          </button>

          {showDiscoverMenu && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setShowDiscoverMenu(false)} />
              <div
                className="animate-popover-in absolute right-0 mt-1.5 w-44 rounded-xl bg-[var(--surface-popover)] p-1.5 z-30"
                style={{ boxShadow: 'var(--shadow-popover)' }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setShowDiscoverMenu(false);
                    onSelectNav('discover');
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-[12px] text-[var(--text-primary)] hover:bg-white/[0.06] transition-colors text-left"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  <span>探索模板广场</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowDiscoverMenu(false);
                    onSelectNav('skills');
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-[12px] text-[var(--text-primary)] hover:bg-white/[0.06] transition-colors text-left"
                >
                  <Puzzle className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  <span>专家技能连接器</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowDiscoverMenu(false);
                    onOpenSettingsTab('models');
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-[12px] text-[var(--text-primary)] hover:bg-white/[0.06] transition-colors text-left"
                >
                  <Settings className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  <span>模型与 API 设置</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Primary navigation */}
      <nav className="px-2.5 space-y-0.5">
        {navItems.map((item) => {
          const isActive = item.id !== 'chat' && activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick ?? (() => onSelectNav(item.id))}
              className={`w-full h-[34px] flex items-center gap-2.5 px-2.5 rounded-lg text-[13px] transition-colors active:scale-[0.98] ${
                isActive
                  ? 'bg-[var(--surface-selected)] text-[var(--text-primary)] font-medium'
                  : 'text-[var(--text-primary)]/90 hover:bg-white/[0.05]'
              }`}
            >
              <span className="text-[var(--text-secondary)] shrink-0">{item.icon}</span>
              <span className="truncate">{item.label}</span>
              {item.badge && (
                <span className="ml-0.5 px-1.5 py-[1px] rounded text-[9px] font-medium tracking-wider bg-white/[0.07] text-[var(--text-muted)] border border-[var(--border-hairline)]">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Scrollable Three Sections: Pinned + (Recent <-> Groups swappable) */}
      <div className="flex-1 overflow-y-auto px-2.5 mt-4 space-y-4 pb-4">
        {/* Independent Pinned Section (only rendered when non-empty) */}
        {hasPinnedItems && (
          <div>
            <div
              onDragOver={(e) => {
                if (dragItem) {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setDragOverTarget('pinned-header');
                }
              }}
              onDragLeave={() => {
                if (dragOverTarget === 'pinned-header') setDragOverTarget(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                handleDropOnPinnedHeader();
              }}
              className={`px-2 mb-1.5 h-6 rounded-md flex items-center justify-between transition-colors ${
                dragOverTarget === 'pinned-header'
                  ? 'bg-[var(--accent-mint-soft)] ring-1 ring-[var(--accent-mint)]'
                  : ''
              }`}
            >
              <button
                type="button"
                onClick={() => setPinnedSectionCollapsed((v) => !v)}
                className="flex items-center gap-1 text-[11.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
              >
                {pinnedSectionCollapsed ? (
                  <ChevronRight className="w-3 h-3" />
                ) : (
                  <ChevronDown className="w-3 h-3" />
                )}
                <span>{t(language, 'pinned')}</span>
                <span className="text-[10.5px] opacity-75 tabular-nums">
                  ({pinnedGroups.length + pinnedTasks.length})
                </span>
              </button>
            </div>

            {!pinnedSectionCollapsed && (
              <div className="space-y-1">
                {pinnedGroups.map((g) => renderGroupBlock(g, true))}
                {pinnedTasks.length > 0 && (
                  <div className="space-y-0.5">
                    {pinnedTasks.map((item) =>
                      renderTaskRow(item, { compact: false, section: 'pinned' })
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {sidebarSectionOrder === 'groups-first' ? (
          <>
            {groupsSectionNode}
            {recentSectionNode}
          </>
        ) : (
          <>
            {recentSectionNode}
            {groupsSectionNode}
          </>
        )}
      </div>

      {/* Right-click / Overflow Context Menu for Tasks & Groups */}
      {ctxMenu && (ctxTask || ctxGroup) && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setCtxMenu(null)} />
          <div
            className="animate-popover-in fixed z-50 w-52 rounded-xl bg-[var(--surface-popover)] border border-white/[0.08] p-1.5 text-[12.5px] text-[var(--text-primary)]"
            style={{
              left: ctxMenu.x,
              top: ctxMenu.y,
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            {ctxTask && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onTogglePinTask(ctxTask.id);
                    setCtxMenu(null);
                  }}
                  className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-white/[0.06] transition-colors text-left"
                >
                  {ctxTask.pinned ? (
                    <>
                      <PinOff className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                      <span>取消置顶</span>
                    </>
                  ) : (
                    <>
                      <Pin className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                      <span>置顶任务</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setRenamingTaskId(ctxTask.id);
                    setRenameDraft(ctxTask.title);
                    setCtxMenu(null);
                  }}
                  className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-white/[0.06] transition-colors text-left"
                >
                  <Pencil className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  <span>重命名</span>
                </button>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowMoveSub((v) => !v)}
                    className="w-full h-8 px-2.5 rounded-lg flex items-center justify-between hover:bg-white/[0.06] transition-colors text-left"
                  >
                    <span className="flex items-center gap-2.5">
                      <FolderInput className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                      <span>移动到分组</span>
                    </span>
                    <ChevronRight
                      className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform ${
                        showMoveSub ? 'rotate-90' : ''
                      }`}
                    />
                  </button>

                  {showMoveSub && (
                    <div className="mx-1 my-1 p-1 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-hairline)] space-y-0.5 max-h-44 overflow-y-auto">
                      <button
                        type="button"
                        onClick={() => {
                          setCtxMenu(null);
                          onOpenCreateGroup(ctxTask.id);
                        }}
                        className="w-full px-2 py-1.5 rounded text-[12px] text-[var(--accent-mint)] hover:bg-white/[0.06] text-left flex items-center gap-1.5"
                      >
                        <FolderPlus className="w-3 h-3 shrink-0" />
                        <span>新建分组并移入...</span>
                      </button>

                      {ctxTask.groupId && (
                        <button
                          type="button"
                          onClick={() => {
                            onMoveTaskToGroup(ctxTask.id, null);
                            setCtxMenu(null);
                          }}
                          className="w-full px-2 py-1.5 rounded text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06] text-left truncate"
                        >
                          移出当前分组
                        </button>
                      )}

                      {groups.map((g) => {
                        const isCurrent = ctxTask.groupId === g.id;
                        return (
                          <button
                            key={g.id}
                            type="button"
                            disabled={isCurrent}
                            onClick={() => {
                              onMoveTaskToGroup(ctxTask.id, g.id);
                              setCtxMenu(null);
                            }}
                            className="w-full px-2 py-1.5 rounded text-[12px] text-[var(--text-primary)] hover:bg-white/[0.06] disabled:opacity-50 text-left flex items-center justify-between gap-2"
                          >
                            <span className="truncate">{g.name}</span>
                            {isCurrent && (
                              <Check className="w-3 h-3 text-[var(--accent-mint)] shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {ctxTaskFolder && (
                  <button
                    type="button"
                    onClick={() => {
                      bridge.openLocalPath(ctxTaskFolder);
                      setCtxMenu(null);
                    }}
                    className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-white/[0.06] transition-colors text-left"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                    <span>打开项目文件夹</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onExportTaskMarkdown(ctxTask.id);
                    setCtxMenu(null);
                  }}
                  className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-white/[0.06] transition-colors text-left"
                >
                  <Download className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  <span>导出为 Markdown</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onArchiveTask(ctxTask.id);
                    setCtxMenu(null);
                  }}
                  className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-white/[0.06] transition-colors text-left"
                >
                  <Archive className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  <span>归档任务</span>
                </button>

                {activeTasks.length > 1 && (
                  <>
                    <div className="h-px bg-[var(--border-hairline)] my-1 mx-1.5" />
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteTask(ctxTask.id);
                        setCtxMenu(null);
                      }}
                      className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 text-[var(--accent-danger)] hover:bg-red-500/10 transition-colors text-left"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>删除任务</span>
                    </button>
                  </>
                )}
              </>
            )}

            {ctxGroup && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onSelectNav('chat');
                    onNewTask(ctxGroup.id);
                    setCtxMenu(null);
                  }}
                  className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-white/[0.06] transition-colors text-left"
                >
                  <Plus className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  <span>在分组中新建任务</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenEditGroup(ctxGroup);
                    setCtxMenu(null);
                  }}
                  className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-white/[0.06] transition-colors text-left"
                >
                  <Folder className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  <span>编辑分组与关联文件夹</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onTogglePinGroup(ctxGroup.id);
                    setCtxMenu(null);
                  }}
                  className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-white/[0.06] transition-colors text-left"
                >
                  {ctxGroup.pinned ? (
                    <>
                      <PinOff className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                      <span>取消置顶分组</span>
                    </>
                  ) : (
                    <>
                      <Pin className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                      <span>置顶分组</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRenamingGroupId(ctxGroup.id);
                    setGroupRenameDraft(ctxGroup.name);
                    setCtxMenu(null);
                  }}
                  className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-white/[0.06] transition-colors text-left"
                >
                  <Pencil className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  <span>重命名分组</span>
                </button>
                {ctxGroup.primaryFolder && (
                  <button
                    type="button"
                    onClick={() => {
                      bridge.openLocalPath(ctxGroup.primaryFolder!);
                      setCtxMenu(null);
                    }}
                    className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-white/[0.06] transition-colors text-left"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                    <span>打开主要文件夹</span>
                  </button>
                )}
                <div className="h-px bg-[var(--border-hairline)] my-1 mx-1.5" />
                <button
                  type="button"
                  onClick={() => {
                    onDeleteGroup(ctxGroup.id);
                    setCtxMenu(null);
                  }}
                  className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 text-[var(--accent-danger)] hover:bg-red-500/10 transition-colors text-left"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>删除分组（保留任务）</span>
                </button>
              </>
            )}
          </div>
        </>
      )}

      {/* Bottom User Profile Popover */}
      {showProfileMenu && (
        <UserProfilePopover
          userName={userName}
          backendOnline={backendOnline}
          modelCount={modelCount}
          usage={usage}
          theme={theme}
          onChangeTheme={onChangeTheme}
          onDetectLocalModels={onDetectLocalModels}
          onOpenSettingsTab={onOpenSettingsTab}
          onShowToast={onShowToast}
          onClose={() => setShowProfileMenu(false)}
        />
      )}

      {/* Notification Center Popover */}
      {showNotifyPopover && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setShowNotifyPopover(false)} />
          <div
            className="animate-popover-in absolute left-2.5 bottom-12 z-40 w-[296px] rounded-[14px] bg-[var(--surface-popover)] text-[var(--text-primary)] overflow-hidden"
            style={{ boxShadow: 'var(--shadow-popover)' }}
          >
            <div className="px-3.5 py-2.5 border-b border-[var(--border-hairline)] flex items-center justify-between">
              <span className="text-[13px] font-medium">{t(language, 'notificationsTitle')}</span>
              <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                {unreadNotifyCount > 0 && (
                  <button
                    type="button"
                    onClick={onMarkAllNotificationsRead}
                    className="hover:text-[var(--text-primary)] transition-colors"
                  >
                    {t(language, 'markAllRead')}
                  </button>
                )}
                {notifications.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearNotifications}
                    className="hover:text-[var(--accent-danger)] transition-colors"
                  >
                    {t(language, 'clearAll')}
                  </button>
                )}
              </div>
            </div>

            <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-hairline)]">
              {notifications.length === 0 ? (
                <div className="py-8 text-center text-[12px] text-[var(--text-muted)]">
                  {t(language, 'noNotifications')}
                </div>
              ) : (
                notifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      onSelectNotification(n);
                      setShowNotifyPopover(false);
                    }}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-white/[0.04] transition-colors flex items-start gap-2.5"
                  >
                    <span
                      className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${
                        n.read ? 'bg-transparent' : 'bg-[var(--accent-mint)]'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                        {n.title}
                      </div>
                      <div className="text-[11.5px] text-[var(--text-muted)] line-clamp-2 mt-0.5">
                        {n.body}
                      </div>
                      <div className="text-[10.5px] text-[var(--text-muted)]/70 mt-1 tabular-nums">
                        {formatTimeLabel(n.createdAt)}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </>
      )}

      {/* Bottom User & System Status Bar */}
      <div className="h-12 shrink-0 px-3 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            setShowNotifyPopover(false);
            setShowProfileMenu((v) => !v);
          }}
          className="flex items-center gap-2 min-w-0 px-1.5 py-1 rounded-lg hover:bg-white/[0.06] transition-colors active:scale-[0.97]"
        >
          <CuteUserAvatar size="sm" />
          <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
            {userName}
          </span>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            title="通知中心"
            onClick={() => {
              setShowProfileMenu(false);
              setShowNotifyPopover((v) => !v);
            }}
            className={`relative w-7 h-7 rounded-md flex items-center justify-center transition-colors active:scale-[0.95] ${
              showNotifyPopover
                ? 'bg-[var(--surface-selected)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06]'
            }`}
          >
            <Bell className="w-[15px] h-[15px]" />
            {unreadNotifyCount > 0 && (
              <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[var(--accent-mint)]" />
            )}
          </button>
          <button
            type="button"
            title={
              backendOnline
                ? `SQLite 本地后端在线 · 已接入 ${modelCount} 个模型（点击查看运行状态）`
                : '本地后端服务离线（点击查看诊断）'
            }
            onClick={() => onOpenSettingsTab('system')}
            className="relative w-7 h-7 rounded-md flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06] transition-colors active:scale-[0.95]"
          >
            <Activity className="w-[15px] h-[15px]" />
            <span
              className={`absolute bottom-1 right-1 w-1.5 h-1.5 rounded-full ${
                backendOnline ? 'bg-[var(--accent-mint)]' : 'bg-[var(--accent-danger)]'
              }`}
            />
          </button>
        </div>
      </div>
    </aside>
  );
};
