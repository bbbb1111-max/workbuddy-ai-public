import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Check,
  Eye,
  Paperclip,
  Terminal,
  AlertCircle,
  ThumbsUp,
  ThumbsDown,
  Volume2,
  VolumeX,
  GitBranch,
  Share2,
  MoreHorizontal,
  FileText,
  FileCode2,
  Sparkles,
  Loader2,
  ShieldAlert,
  XCircle,
  CheckCircle2,
  FolderSearch,
  FilePenLine,
  Search,
  Pencil,
  Trash2,
  Play,
} from 'lucide-react';
import type { ArtifactItem, Message, ToolCallRecord } from '../types';
import { formatDuration } from '../utils/artifacts';

interface MessageItemProps {
  message: Message;
  totalTaskArtifacts: number;
  onToggleThinking: (messageId: string) => void;
  onPreviewCode: (code: string, language: 'html' | 'svg') => void;
  onOpenArtifact: (artifact: ArtifactItem) => void;
  onOpenAllArtifacts: () => void;
  onApproveTool: (callId: string, approved: boolean) => void;
  onSaveAsMemory: (messageText: string) => void;
  onEditUserMessage: (messageId: string, newText: string) => void;
  onDeleteMessage: (messageId: string) => void;
  onOpenLink: (url: string) => void;
  onFeedback: (messageId: string, value: 'up' | 'down') => void;
  onRegenerate: (messageId: string) => void;
  onContinue: () => void;
  onOpenSettings: () => void;
  onShowToast: (msg: string) => void;
}

const ToolCallTimeline: React.FC<{
  calls: ToolCallRecord[];
  isStreaming?: boolean;
  onApprove: (callId: string, approved: boolean) => void;
}> = ({ calls, isStreaming, onApprove }) => {
  const [groupOpen, setGroupOpen] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderToolIcon = (name: string) => {
    if (name === 'list_workspace_files') return <FolderSearch className="w-3.5 h-3.5" />;
    if (name === 'search_in_files' || name === 'search_knowledge_base') return <Search className="w-3.5 h-3.5" />;
    if (name === 'write_local_file' || name === 'edit_local_file' || name === 'manage_files')
      return <FilePenLine className="w-3.5 h-3.5" />;
    if (name === 'run_terminal_command') return <Terminal className="w-3.5 h-3.5" />;
    if (name === 'update_task_plan' || name === 'save_memory') return <Sparkles className="w-3.5 h-3.5" />;
    return <FileText className="w-3.5 h-3.5" />;
  };

  const pendingCalls = calls.filter((c) => c.status === 'pending_approval');
  const otherCalls = calls.filter((c) => c.status !== 'pending_approval');
  const shouldGroup = otherCalls.length >= 2;
  const runningCall = otherCalls.find((c) => c.status === 'running');
  const errorCount = otherCalls.filter((c) => c.status === 'error' || c.status === 'rejected').length;
  const totalMs = otherCalls.reduce((sum, c) => sum + (c.durationMs || 0), 0);

  const renderSingleCall = (tc: ToolCallRecord, compact = false) => {
    const isOpen = Boolean(expandedIds[tc.callId]);
    const isPending = tc.status === 'pending_approval';
    return (
      <div
        key={tc.callId}
        className={`rounded-xl border overflow-hidden transition-colors ${
          isPending
            ? 'bg-[#211e16] border-amber-500/35'
            : compact
            ? 'bg-[var(--surface-canvas)]/60 border-[var(--border-hairline)]'
            : 'bg-[var(--surface-card)] border-[var(--border-hairline)]'
        }`}
      >
        <div className={`${compact ? 'px-3 py-2' : 'px-3.5 py-2.5'} flex items-center justify-between gap-3`}>
          <button
            type="button"
            onClick={() => tc.output && toggleExpand(tc.callId)}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
          >
            <span className="shrink-0">
              {tc.status === 'running' ? (
                <Loader2 className="w-3.5 h-3.5 text-[var(--accent-mint)] animate-spin" />
              ) : tc.status === 'pending_approval' ? (
                <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
              ) : tc.status === 'completed' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent-mint)]" />
              ) : (
                <XCircle className="w-3.5 h-3.5 text-[var(--accent-danger)]" />
              )}
            </span>

            <span className="text-[var(--text-muted)] shrink-0">{renderToolIcon(tc.name)}</span>
            <span className="text-[12.5px] text-[var(--text-primary)] truncate font-medium">
              {tc.summary}
            </span>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            {typeof tc.durationMs === 'number' && (
              <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                {tc.durationMs} ms
              </span>
            )}
            {tc.output && (
              <button
                type="button"
                onClick={() => toggleExpand(tc.callId)}
                className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center gap-0.5"
              >
                <span>{isOpen ? '收起' : '输出'}</span>
                {isOpen ? (
                  <ChevronDown className="w-3 h-3" />
                ) : (
                  <ChevronRight className="w-3 h-3" />
                )}
              </button>
            )}
          </div>
        </div>

        {isPending && (
          <div className="px-3.5 pb-3 pt-1 border-t border-amber-500/15 space-y-2.5">
            <div className="text-[12px] text-amber-200/90">
              当前为「执行前询问」模式，请确认是否授权以下操作：
            </div>
            <pre className="p-2.5 rounded-lg bg-black/35 text-[11.5px] font-mono text-[var(--text-primary)] overflow-x-auto">
              {tc.name === 'run_terminal_command'
                ? String(tc.args.command || '')
                : JSON.stringify(tc.args, null, 2)}
            </pre>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => onApprove(tc.callId, false)}
                className="h-7 px-3 rounded-lg border border-[var(--border-subtle)] bg-white/[0.04] hover:bg-white/[0.08] text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors active:scale-[0.96]"
              >
                拒绝
              </button>
              <button
                type="button"
                onClick={() => onApprove(tc.callId, true)}
                className="h-7 px-3.5 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12px] font-semibold transition-colors active:scale-[0.96]"
              >
                允许执行
              </button>
            </div>
          </div>
        )}

        {isOpen && tc.output && (
          <pre className="px-3.5 py-2.5 border-t border-[var(--border-hairline)] bg-black/25 text-[11.5px] font-mono text-[var(--text-secondary)] max-h-44 overflow-auto whitespace-pre-wrap break-all">
            {tc.output}
          </pre>
        )}
      </div>
    );
  };

  return (
    <div className="my-1.5 space-y-2">
      {/* Pending approvals are ALWAYS surfaced prominently outside collapsed group */}
      {pendingCalls.map((tc) => renderSingleCall(tc, false))}

      {otherCalls.length > 0 &&
        (shouldGroup ? (
          <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden">
            <button
              type="button"
              onClick={() => setGroupOpen((v) => !v)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.025] transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                {runningCall || isStreaming ? (
                  <Loader2 className="w-3.5 h-3.5 text-[var(--accent-mint)] animate-spin shrink-0" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent-mint)] shrink-0" />
                )}
                <span className="text-[12.5px] text-[var(--text-primary)] truncate">
                  {runningCall
                    ? `正在执行（${otherCalls.length} 步）· ${runningCall.summary}`
                    : `已执行 ${otherCalls.length} 项工作区操作${
                        errorCount > 0 ? `（${errorCount} 项异常）` : ''
                      }`}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0 text-[11.5px] text-[var(--text-muted)] tabular-nums">
                {totalMs > 0 && (
                  <span>{totalMs >= 1000 ? `${(totalMs / 1000).toFixed(1)}s` : `${totalMs}ms`}</span>
                )}
                <span className="inline-flex items-center gap-0.5 text-[var(--text-secondary)]">
                  <span>{groupOpen ? '收起' : '步骤'}</span>
                  {groupOpen ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                </span>
              </div>
            </button>

            {groupOpen && (
              <div className="px-2.5 pb-2.5 pt-1 border-t border-[var(--border-hairline)] space-y-1.5">
                {otherCalls.map((tc) => renderSingleCall(tc, true))}
              </div>
            )}
          </div>
        ) : (
          otherCalls.map((tc) => renderSingleCall(tc, false))
        ))}
    </div>
  );
};

function renderThinkingWithCodeBadges(text: string): React.ReactNode {
  // Cap huge thinking streams in DOM so 100k+ char reasoning never lags Electron UI
  const MAX_RENDER_CHARS = 12000;
  const display =
    text.length > MAX_RENDER_CHARS
      ? `${text.slice(0, 3500)}\n\n……（思考过程较长，共 ${(text.length / 1000).toFixed(
          1
        )}k 字，已折叠中间内容以保持界面流畅）……\n\n${text.slice(text.length - 8000)}`
      : text;

  const parts = display.split(/(`[^`\n]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={idx}
          className="mx-0.5 px-1.5 py-[1px] rounded bg-[var(--surface-input)] text-[var(--text-primary)] font-mono text-[12px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const ArtifactFileIcon: React.FC<{ language: ArtifactItem['language'] }> = ({ language }) => {
  if (language === 'markdown') {
    return (
      <div className="w-8 h-8 rounded-lg bg-[#2b6cb0] text-white flex items-center justify-center shrink-0">
        <FileText className="w-4 h-4" />
      </div>
    );
  }
  return (
    <div className="w-8 h-8 rounded-lg bg-[#1f2937] text-[#34d399] border border-white/10 flex items-center justify-center shrink-0">
      <FileCode2 className="w-4 h-4" />
    </div>
  );
};

const CodeBlock: React.FC<{
  language: string;
  code: string;
  onPreview?: () => void;
}> = ({ language, code, onPreview }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const canPreview = language === 'html' || language === 'svg';

  return (
    <div className="my-3 rounded-xl overflow-hidden bg-[#161618] border border-[var(--border-hairline)]">
      <div className="flex items-center justify-between px-3.5 py-2 bg-[#1c1c1f] border-b border-[var(--border-hairline)] text-[11.5px] text-[var(--text-secondary)]">
        <span className="font-mono uppercase tracking-wider">{language || 'text'}</span>
        <div className="flex items-center gap-1.5">
          {canPreview && onPreview && (
            <button
              type="button"
              onClick={onPreview}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/[0.08] hover:bg-white/[0.14] text-[var(--text-primary)] transition-colors active:scale-[0.96]"
            >
              <Eye className="w-3 h-3" />
              <span>实时预览</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1 px-2 py-1 rounded-md hover:bg-white/[0.07] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors active:scale-[0.96]"
          >
            {copied ? (
              <>
                <Check className="w-3 h-3 text-[var(--accent-mint)]" />
                <span className="text-[var(--accent-mint)]">已复制</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>复制</span>
              </>
            )}
          </button>
        </div>
      </div>
      <pre className="p-3.5 overflow-x-auto text-[12.5px] leading-relaxed font-mono text-[var(--text-primary)]/90 max-h-[340px]">
        <code>{code}</code>
      </pre>
    </div>
  );
};

export const MessageItem: React.FC<MessageItemProps> = ({
  message,
  totalTaskArtifacts,
  onToggleThinking,
  onPreviewCode,
  onOpenArtifact,
  onOpenAllArtifacts,
  onApproveTool,
  onSaveAsMemory,
  onEditUserMessage,
  onDeleteMessage,
  onOpenLink,
  onFeedback,
  onRegenerate,
  onContinue,
  onOpenSettings,
  onShowToast,
}) => {
  const thinkScrollRef = useRef<HTMLDivElement>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [editingUserMsg, setEditingUserMsg] = useState(false);
  const [userEditDraft, setUserEditDraft] = useState(message.content);

  useEffect(() => {
    if (message.isStreaming && message.thinkingExpanded && thinkScrollRef.current) {
      thinkScrollRef.current.scrollTop = thinkScrollRef.current.scrollHeight;
    }
  }, [message.thinking, message.isStreaming, message.thinkingExpanded]);

  useEffect(() => {
    return () => {
      if (speaking && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [speaking]);

  if (message.role === 'user') {
    const commitEdit = () => {
      const cleaned = userEditDraft.trim();
      if (!cleaned) return;
      setEditingUserMsg(false);
      onEditUserMessage(message.id, cleaned);
    };

    return (
      <div className="group flex flex-col items-end gap-1.5">
        {(message.skillCommand || (message.contextFiles && message.contextFiles.length > 0)) && (
          <div className="flex flex-wrap justify-end gap-1.5 max-w-[78%]">
            {message.skillCommand && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--surface-card)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] font-mono">
                <Terminal className="w-3 h-3" />
                {message.skillCommand}
              </span>
            )}
            {message.contextFiles?.map((f, idx) => (
              <span
                key={idx}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--surface-card)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]"
              >
                <Paperclip className="w-3 h-3" />
                @{f.name}
              </span>
            ))}
          </div>
        )}

        {editingUserMsg ? (
          <div className="w-full max-w-[78%] rounded-2xl bg-[var(--surface-card)] border border-[var(--border-strong)] p-3 space-y-2.5">
            <textarea
              autoFocus
              rows={3}
              value={userEditDraft}
              onChange={(e) => setUserEditDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setEditingUserMsg(false);
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) commitEdit();
              }}
              className="w-full bg-transparent text-[var(--text-primary)] leading-relaxed resize-none focus:outline-none"
              style={{ fontSize: 'var(--chat-font-size)' }}
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingUserMsg(false)}
                className="h-7 px-3 rounded-lg text-[12px] text-[var(--text-secondary)] hover:bg-white/[0.06] transition-colors"
              >
                取消
              </button>
              <button
                type="button"
                onClick={commitEdit}
                className="h-7 px-3.5 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12px] font-semibold transition-colors active:scale-[0.96]"
              >
                保存并重发
              </button>
            </div>
          </div>
        ) : (
          <>
            <div
              className="max-w-[78%] rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] px-4 py-3 leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap"
              style={{ fontSize: 'var(--chat-font-size)' }}
            >
              {message.content}
            </div>

            <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity text-[var(--text-muted)]">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(message.content).catch(() => {});
                  onShowToast('已复制提问内容');
                }}
                title="复制"
                className="w-6 h-6 rounded flex items-center justify-center hover:bg-white/[0.06] hover:text-[var(--text-primary)] transition-colors"
              >
                <Copy className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setUserEditDraft(message.content);
                  setEditingUserMsg(true);
                }}
                title="编辑并重新发送"
                className="w-6 h-6 rounded flex items-center justify-center hover:bg-white/[0.06] hover:text-[var(--text-primary)] transition-colors"
              >
                <Pencil className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onDeleteMessage(message.id)}
                title="删除此条消息"
                className="w-6 h-6 rounded flex items-center justify-center hover:bg-white/[0.06] hover:text-[var(--accent-danger)] transition-colors"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  const hasThinking = Boolean(message.thinking && message.thinking.trim().length > 0);
  const expanded = message.thinkingExpanded ?? true;
  const delivered = message.deliveredArtifacts || [];

  const handleCopyMessage = () => {
    navigator.clipboard.writeText(message.content || '').catch(() => {});
    setCopiedAll(true);
    onShowToast('回复内容已复制');
    setTimeout(() => setCopiedAll(false), 1800);
  };

  const handleSpeak = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onShowToast('当前环境不支持语音朗读');
      return;
    }
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    const plain = (message.content || '').replace(/```[\s\S]*?```/g, '代码片段已略过').replace(/[#*`>-]/g, '');
    const utter = new SpeechSynthesisUtterance(plain.slice(0, 1000));
    utter.lang = 'zh-CN';
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utter);
  };

  return (
    <div className="flex flex-col gap-2.5">
      {/* Assistant identity header */}
      <div className="flex items-center gap-2.5">
        <div className="w-6 h-6 rounded-full bg-[#242428] border border-[var(--border-subtle)] flex items-center justify-center shrink-0">
          <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none">
            <rect x="4" y="6" width="16" height="12" rx="5" fill="#1b1b1e" stroke="#d4d4d8" strokeWidth="1.4" />
            <path d="M8.5 12 Q9.5 10.6 10.5 12" stroke="#f5c96b" strokeWidth="1.5" strokeLinecap="round" />
            <path d="M13.5 12 Q14.5 10.6 15.5 12" stroke="#f5c96b" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </div>
        <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">WorkBuddy</span>
      </div>

      {/* Elapsed time */}
      <div className="text-[12px] text-[var(--text-muted)] tabular-nums">
        {message.isStreaming
          ? `处理中 ${formatDuration(message.durationSec)}`
          : `已处理 ${formatDuration(message.durationSec)}`}
      </div>

      {/* Collapsible Deep Thinking */}
      {hasThinking && (
        <div className="mt-0.5">
          <button
            type="button"
            onClick={() => onToggleThinking(message.id)}
            className="inline-flex items-center gap-1.5 text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors py-0.5 select-none"
          >
            <span>
              {message.isStreaming && !message.content
                ? '深度思考中'
                : `深度思考${
                    (message.thinking?.length || 0) >= 1000
                      ? ` · ${((message.thinking?.length || 0) / 1000).toFixed(1)}k 字`
                      : ''
                  }`}
            </span>
            {expanded ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>

          {expanded && (
            <div className="mt-2">
              <div className="border-t border-[var(--border-hairline)] pt-3">
                <div
                  ref={thinkScrollRef}
                  className="border-l-2 border-white/[0.12] pl-4 pr-2 max-h-[240px] overflow-y-auto text-[13px] leading-[1.78] text-[var(--text-secondary)] whitespace-pre-wrap break-words"
                >
                  {renderThinkingWithCodeBadges(message.thinking || '')}
                  {message.isStreaming && !message.content && (
                    <span className="inline-block w-1.5 h-3.5 ml-1 bg-[var(--text-secondary)] align-middle animate-pulse" />
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Local Agent Tool Calls Timeline & Interactive Approval Cards */}
      {message.toolCalls && message.toolCalls.length > 0 && (
        <ToolCallTimeline
          calls={message.toolCalls}
          isStreaming={message.isStreaming}
          onApprove={onApproveTool}
        />
      )}

      {/* Main Markdown Answer */}
      {message.content && (
        <div className="wb-prose mt-0.5">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              a({ href, children, ...rest }) {
                return (
                  <a
                    href={href}
                    onClick={(e) => {
                      if (href && (href.startsWith('http://') || href.startsWith('https://'))) {
                        e.preventDefault();
                        onOpenLink(href);
                      }
                    }}
                    {...rest}
                  >
                    {children}
                  </a>
                );
              },
              code({ className, children, ...rest }) {
                const match = /language-(\w+)/.exec(className || '');
                const rawCode = String(children).replace(/\n$/, '');
                const isBlock = Boolean(match) || rawCode.includes('\n');

                if (isBlock) {
                  const lang = (match?.[1] || 'text').toLowerCase();
                  return (
                    <CodeBlock
                      language={lang}
                      code={rawCode}
                      onPreview={
                        lang === 'html' || lang === 'svg'
                          ? () => onPreviewCode(rawCode, lang)
                          : undefined
                      }
                    />
                  );
                }

                // Inline artifact pill ONLY when a real matching delivered artifact exists
                const lower = rawCode.toLowerCase();
                const matchedArt = delivered.find((a) => a.title.toLowerCase() === lower);
                if (matchedArt) {
                  return (
                    <button
                      type="button"
                      onClick={() => onOpenArtifact(matchedArt)}
                      className="inline-flex items-center gap-1.5 mx-0.5 px-2 py-[1px] rounded-md bg-[#1d2c3d]/70 hover:bg-[#23374d] text-[#7cc4ff] text-[12.5px] align-baseline transition-colors cursor-pointer"
                    >
                      <span className="inline-block w-2 h-2 rounded-[2px] bg-[#10b981]" />
                      <span>{rawCode}</span>
                    </button>
                  );
                }

                return (
                  <code
                    className="px-1.5 py-[1px] rounded bg-[var(--surface-input)] text-[var(--text-primary)] font-mono text-[0.9em]"
                    {...rest}
                  >
                    {children}
                  </code>
                );
              },
            }}
          >
            {message.content}
          </ReactMarkdown>
          {message.isStreaming && (
            <span className="inline-block w-1.5 h-4 ml-0.5 bg-[var(--text-primary)] align-middle animate-pulse" />
          )}
        </div>
      )}

      {/* Side-by-side Delivered Artifact Cards (matching screenshot 1) */}
      {!message.isStreaming && delivered.length > 0 && (
        <div className="mt-2 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-[660px]">
            {delivered.map((art) => (
              <button
                key={art.id}
                type="button"
                onClick={() => onOpenArtifact(art)}
                className="group flex items-center gap-3 p-3 rounded-xl bg-[var(--surface-card)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-hairline)] text-left transition-colors active:scale-[0.985]"
              >
                <ArtifactFileIcon language={art.language} />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                    {art.title}
                  </div>
                  <div className="text-[11.5px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                    本地磁盘 ·{' '}
                    {art.byteSize
                      ? `${Math.max(1, Math.round(art.byteSize / 1024))} KB`
                      : '可预览'}
                  </div>
                </div>
              </button>
            ))}
          </div>

          {totalTaskArtifacts > 0 && (
            <button
              type="button"
              onClick={onOpenAllArtifacts}
              className="inline-flex items-center gap-1 text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-4 decoration-white/20 hover:decoration-white/50 transition-colors"
            >
              <span>查看所有产物 ({totalTaskArtifacts})</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Live streaming hint line */}
      {message.isStreaming && (
        <div className="flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)] pt-1">
          <span className="w-[2px] h-3.5 bg-[var(--text-muted)] rounded-full animate-pulse" />
          <span>{message.statusText || '找到线头了，顺着拉一拉'}</span>
        </div>
      )}

      {/* Friendly Continue Banner if output was truncated (finishReason=length) or tool turn stopped early */}
      {!message.isStreaming &&
        !message.error &&
        (message.finishReason === 'length' ||
          (delivered.length === 0 &&
            (((message.toolCalls?.length || 0) > 0 && (message.content?.trim().length || 0) < 160) ||
              (hasThinking && !message.content?.trim())))) && (
          <div className="mt-2 px-3.5 py-2.5 rounded-xl bg-[var(--surface-card)] border border-[var(--border-subtle)] flex items-center justify-between gap-3">
            <span className="text-[12.5px] text-[var(--text-secondary)]">
              {message.finishReason === 'length'
                ? '模型输出仍触及最大 Token 上限而截断，点击「继续完成」无缝续写，或在模型设置中调大单次输出上限。'
                : hasThinking && !message.content?.trim()
                ? '思考阶段耗尽了单次输出 Token 上限（未吐出正文），点击「继续完成」或调大模型的最大输出上限。'
                : '该轮在工具操作后尚未输出完整结果，点击可接着当前进度继续完成。'}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              {(message.finishReason === 'length' || (hasThinking && !message.content?.trim())) && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="h-7 px-2.5 rounded-lg bg-[var(--surface-input)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors active:scale-[0.96]"
                >
                  调大上限
                </button>
              )}
              <button
                type="button"
                onClick={onContinue}
                className="h-7 px-3 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12px] font-semibold flex items-center gap-1.5 transition-colors active:scale-[0.96]"
              >
                <Play className="w-3 h-3" />
                <span>继续完成</span>
              </button>
            </div>
          </div>
        )}

      {/* Message Footer Action Toolbar */}
      {!message.isStreaming &&
        !message.error &&
        (message.content || hasThinking || (message.toolCalls?.length || 0) > 0) && (
        <div className="mt-1.5 pt-1 flex items-center justify-between gap-3 flex-wrap text-[var(--text-muted)]">
          <div className="flex items-center gap-0.5 relative">
            <button
              type="button"
              onClick={handleCopyMessage}
              title="复制全文"
              className="w-7 h-7 rounded-md flex items-center justify-center hover:bg-white/[0.06] hover:text-[var(--text-primary)] transition-colors active:scale-[0.95]"
            >
              {copiedAll ? (
                <Check className="w-3.5 h-3.5 text-[var(--accent-mint)]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => onFeedback(message.id, 'up')}
              title="回答有帮助"
              className={`w-7 h-7 rounded-md flex items-center justify-center hover:bg-white/[0.06] transition-colors active:scale-[0.95] ${
                message.feedback === 'up'
                  ? 'text-[var(--accent-mint)]'
                  : 'hover:text-[var(--text-primary)]'
              }`}
            >
              <ThumbsUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onFeedback(message.id, 'down')}
              title="需要改进"
              className={`w-7 h-7 rounded-md flex items-center justify-center hover:bg-white/[0.06] transition-colors active:scale-[0.95] ${
                message.feedback === 'down'
                  ? 'text-[var(--accent-danger)]'
                  : 'hover:text-[var(--text-primary)]'
              }`}
            >
              <ThumbsDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleSpeak}
              title={speaking ? '停止朗读' : '语音朗读'}
              className={`w-7 h-7 rounded-md flex items-center justify-center hover:bg-white/[0.06] transition-colors active:scale-[0.95] ${
                speaking
                  ? 'text-[var(--accent-mint)]'
                  : 'hover:text-[var(--text-primary)]'
              }`}
            >
              {speaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => onRegenerate(message.id)}
              title="重新生成此回复"
              className="w-7 h-7 rounded-md flex items-center justify-center hover:bg-white/[0.06] hover:text-[var(--text-primary)] transition-colors active:scale-[0.95]"
            >
              <GitBranch className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleCopyMessage}
              title="分享 / 导出 Markdown"
              className="w-7 h-7 rounded-md flex items-center justify-center hover:bg-white/[0.06] hover:text-[var(--text-primary)] transition-colors active:scale-[0.95]"
            >
              <Share2 className="w-3.5 h-3.5" />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowMoreMenu((v) => !v)}
                title="更多操作"
                className="w-7 h-7 rounded-md flex items-center justify-center hover:bg-white/[0.06] hover:text-[var(--text-primary)] transition-colors active:scale-[0.95]"
              >
                <MoreHorizontal className="w-3.5 h-3.5" />
              </button>

              {showMoreMenu && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setShowMoreMenu(false)} />
                  <div
                    className="animate-popover-in absolute left-0 bottom-full mb-1.5 w-40 rounded-xl bg-[var(--surface-popover)] p-1 z-30"
                    style={{ boxShadow: 'var(--shadow-popover)' }}
                  >
                    {hasThinking && (
                      <button
                        type="button"
                        onClick={() => {
                          onToggleThinking(message.id);
                          setShowMoreMenu(false);
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg text-[12px] text-[var(--text-primary)] hover:bg-white/[0.06] text-left"
                      >
                        {expanded ? '收起深度思考' : '展开深度思考'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onSaveAsMemory(message.content);
                        setShowMoreMenu(false);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-[12px] text-[var(--text-primary)] hover:bg-white/[0.06] text-left"
                    >
                      提炼为长期记忆
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenAllArtifacts();
                        setShowMoreMenu(false);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-[12px] text-[var(--text-primary)] hover:bg-white/[0.06] text-left"
                    >
                      查看任务产物面板
                    </button>
                    <div className="h-px bg-[var(--border-hairline)] my-1 mx-1" />
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteMessage(message.id);
                        setShowMoreMenu(false);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-[12px] text-[var(--accent-danger)] hover:bg-red-500/10 text-left"
                    >
                      删除此条回复
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Real Token usage & model tag right beside toolbar */}
            <div className="ml-2 flex items-center gap-3 text-[12px] text-[var(--text-muted)] select-none tabular-nums">
              {typeof message.totalTokens === 'number' && message.totalTokens > 0 && (
                <span
                  title={`输入 ${message.promptTokens || 0} / 输出 ${message.completionTokens || 0} tokens`}
                  className="inline-flex items-center gap-1"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{message.totalTokens.toLocaleString()} tokens</span>
                </span>
              )}
              {message.model && (
                <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                  <span>✦</span>
                  <span>{message.model}</span>
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Error card */}
      {message.error && (
        <div className="mt-1 p-3.5 rounded-xl bg-red-500/10 border border-red-500/20 flex items-start justify-between gap-3 text-[12.5px] text-red-300">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
            <span>{message.error}</span>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="shrink-0 px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-200 transition-colors"
          >
            检查模型设置
          </button>
        </div>
      )}
    </div>
  );
};
