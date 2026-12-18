import React from 'react';
import { AlertTriangle, Copy, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  errorStack: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '', errorStack: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || '界面渲染发生意外错误',
      errorStack: error?.stack || '',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[WorkBuddy UI ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="h-screen w-screen bg-[#111112] text-[#ececec] flex items-center justify-center p-6">
        <div className="w-full max-w-lg rounded-2xl bg-[#1b1b1d] border border-white/[0.1] p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-500/10 border border-red-500/20 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-red-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[16px] font-semibold text-white">界面渲染异常已拦截</h2>
              <p className="text-[12.5px] text-zinc-400 mt-1 leading-relaxed">
                你的会话与本地 SQLite 数据库均已安全保存，点击下方按钮即可恢复工作台。
              </p>
            </div>
          </div>

          <pre className="p-3 rounded-xl bg-[#111112] border border-white/[0.06] text-[11.5px] font-mono text-red-300/90 max-h-40 overflow-auto whitespace-pre-wrap break-all">
            {this.state.errorMessage}
            {this.state.errorStack ? `\n\n${this.state.errorStack}` : ''}
          </pre>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard
                  .writeText(`${this.state.errorMessage}\n${this.state.errorStack}`)
                  .catch(() => {});
              }}
              className="h-8 px-3 rounded-lg bg-[#242428] hover:bg-[#2d2d32] border border-white/[0.08] text-[12.5px] text-zinc-200 flex items-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>复制报错信息</span>
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-8 px-4 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12.5px] font-semibold flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>重新加载界面</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
