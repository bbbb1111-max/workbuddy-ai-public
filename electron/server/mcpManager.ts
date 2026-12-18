import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import type { OpenAIToolDefinition } from '../agentTools';
import type { DbMcpServer, DbMcpTransport, WorkBuddyDatabase } from './db';
import type { BackendLogger } from './logger';

export interface McpToolSchema {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpRuntimeStatus {
  id: string;
  name: string;
  enabled: boolean;
  transport: DbMcpTransport;
  scope: 'user' | 'project';
  connected: boolean;
  toolCount: number;
  tools: Array<{
    name: string;
    description: string;
    inputSchema?: Record<string, unknown>;
  }>;
  lastError?: string;
}

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

interface McpConnectionHandle {
  readonly config: DbMcpServer;
  connected: boolean;
  tools: McpToolSchema[];
  lastError?: string;
  connect(timeoutMs?: number): Promise<McpToolSchema[]>;
  callTool(toolName: string, args: Record<string, unknown>, timeoutMs?: number): Promise<string>;
  close(): void;
}

/**
 * Resolves Windows CLI commands (`npx`, `npm`, `pnpm`, `uvx`, `python`, etc.) cleanly so
 * `.exe` binaries spawn directly without a shell and `.cmd`/`.bat` shims spawn safely via shell
 * without triggering Windows `ENOENT` or Node 20+/22+ `EINVAL` (CVE-2024-27980).
 */
function resolveSpawnTarget(
  rawCommand: string,
  rawArgs: string[]
): { command: string; args: string[]; useShell: boolean } {
  const trimmed = rawCommand.trim();
  if (process.platform !== 'win32') {
    return { command: trimmed, args: rawArgs, useShell: false };
  }

  const quoteWinArg = (arg: string) => {
    if (!arg) return '""';
    if (!/[\s"&|<>^()]/.test(arg)) return arg;
    return `"${arg.replace(/"/g, '\\"')}"`;
  };

  if (/\.(cmd|bat)$/i.test(trimmed)) {
    return { command: quoteWinArg(trimmed), args: rawArgs.map(quoteWinArg), useShell: true };
  }
  if (/\.exe$/i.test(trimmed) || (path.isAbsolute(trimmed) && fs.existsSync(trimmed))) {
    return { command: trimmed, args: rawArgs, useShell: false };
  }

  const pathDirs = (process.env.PATH || process.env.Path || '')
    .split(path.delimiter)
    .map((p) => p.trim())
    .filter(Boolean);

  for (const dir of pathDirs) {
    const exeCandidate = path.join(dir, `${trimmed}.exe`);
    if (fs.existsSync(exeCandidate)) {
      return { command: exeCandidate, args: rawArgs, useShell: false };
    }
    const cmdCandidate = path.join(dir, `${trimmed}.cmd`);
    if (fs.existsSync(cmdCandidate)) {
      return { command: trimmed, args: rawArgs.map(quoteWinArg), useShell: true };
    }
    const batCandidate = path.join(dir, `${trimmed}.bat`);
    if (fs.existsSync(batCandidate)) {
      return { command: trimmed, args: rawArgs.map(quoteWinArg), useShell: true };
    }
  }

  return { command: trimmed, args: rawArgs, useShell: false };
}

/**
 * 1. Stdio JSON-RPC 2.0 MCP client (supports newline-delimited JSON & Content-Length framing).
 */
class StdioMcpConnection implements McpConnectionHandle {
  private child: ChildProcessWithoutNullStreams | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingRpc>();
  private buffer = Buffer.alloc(0);
  private stderrBuf = '';
  public connected = false;
  public tools: McpToolSchema[] = [];
  public lastError?: string;

  constructor(
    public readonly config: DbMcpServer,
    private readonly logger?: BackendLogger
  ) {}

  async connect(timeoutMs = 15000): Promise<McpToolSchema[]> {
    this.close();
    if (!this.config.command?.trim()) {
      throw new Error('MCP Stdio 服务缺少启动命令 (command)');
    }

    const resolved = resolveSpawnTarget(this.config.command, this.config.args || []);
    const child = spawn(resolved.command, resolved.args, {
      env: { ...process.env, ...(this.config.env || {}) },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      shell: resolved.useShell,
    });
    this.child = child;
    this.stderrBuf = '';

    child.stdout.on('data', (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.drainBuffer();
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (this.stderrBuf.length < 4096) {
        this.stderrBuf += chunk.toString('utf-8');
      }
    });

    child.on('error', (err) => {
      this.connected = false;
      this.lastError = err.message;
      this.rejectAllPending(new Error(`MCP 进程错误: ${err.message}`));
    });

    child.on('exit', (code) => {
      this.connected = false;
      const msg = this.stderrBuf.trim()
        ? `MCP 进程退出 (${code}): ${this.stderrBuf.trim().slice(0, 220)}`
        : `MCP 进程已退出 (code ${code ?? 'null'})`;
      this.rejectAllPending(new Error(msg));
    });

    const effectiveTimeout = this.config.timeout && this.config.timeout >= 3000 ? this.config.timeout : timeoutMs;

    try {
      await this.request(
        'initialize',
        {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'WorkBuddy-Desktop', version: '2.0.0' },
        },
        effectiveTimeout
      );
      this.notify('notifications/initialized', {});
      const listRes = (await this.request('tools/list', {}, effectiveTimeout)) as {
        tools?: Array<{ name?: string; description?: string; inputSchema?: Record<string, unknown> }>;
      };
      this.tools = (listRes?.tools || [])
        .filter((t) => Boolean(t?.name))
        .map((t) => ({
          name: String(t.name),
          description: String(t.description || ''),
          inputSchema:
            t.inputSchema && typeof t.inputSchema === 'object'
              ? t.inputSchema
              : { type: 'object', properties: {} },
        }));
      this.connected = true;
      this.lastError = undefined;
      this.logger?.info('mcp', `Connected stdio MCP "${this.config.name}"`, {
        toolCount: this.tools.length,
      });
      return this.tools;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.lastError = msg;
      this.close();
      throw new Error(msg);
    }
  }

  private drainBuffer() {
    while (this.buffer.length > 0) {
      const strPreview = this.buffer.subarray(0, Math.min(64, this.buffer.length)).toString('utf-8');
      if (strPreview.startsWith('Content-Length:')) {
        const headerEnd = this.buffer.indexOf('\r\n\r\n');
        if (headerEnd === -1) return;
        const header = this.buffer.subarray(0, headerEnd).toString('utf-8');
        const m = header.match(/Content-Length:\s*(\d+)/i);
        if (!m) {
          this.buffer = this.buffer.subarray(headerEnd + 4);
          continue;
        }
        const len = Number(m[1]);
        const bodyStart = headerEnd + 4;
        if (this.buffer.length < bodyStart + len) return;
        const bodyBuf = this.buffer.subarray(bodyStart, bodyStart + len);
        this.buffer = this.buffer.subarray(bodyStart + len);
        this.handleJsonMessage(bodyBuf.toString('utf-8'));
      } else {
        const nlIdx = this.buffer.indexOf('\n');
        if (nlIdx === -1) return;
        const line = this.buffer.subarray(0, nlIdx).toString('utf-8').trim();
        this.buffer = this.buffer.subarray(nlIdx + 1);
        if (line) this.handleJsonMessage(line);
      }
    }
  }

  private handleJsonMessage(raw: string) {
    try {
      const msg = JSON.parse(raw) as {
        id?: number;
        result?: unknown;
        error?: { code?: number; message?: string };
      };
      if (typeof msg.id === 'number') {
        const entry = this.pending.get(msg.id);
        if (entry) {
          clearTimeout(entry.timer);
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(msg.error.message || `MCP RPC Error ${msg.error.code}`));
          } else {
            entry.resolve(msg.result);
          }
        }
      }
    } catch {
      // Ignore non-JSON log lines
    }
  }

  private notify(method: string, params: Record<string, unknown>) {
    if (!this.child || this.child.killed) return;
    const payload = JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n';
    try {
      this.child.stdin.write(payload, 'utf-8');
    } catch {
      // ignore
    }
  }

  async request(method: string, params: Record<string, unknown>, timeoutMs = 20000): Promise<unknown> {
    if (!this.child || this.child.killed) {
      throw new Error('MCP 服务未连接');
    }
    const id = this.nextId++;
    const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';

    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP 请求 ${method} 超时 (${timeoutMs / 1000}s)`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.child!.stdin.write(payload, 'utf-8');
      } catch (err: unknown) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  async callTool(toolName: string, args: Record<string, unknown>, timeoutMs = 30000): Promise<string> {
    if (!this.connected) {
      await this.connect();
    }
    const res = (await this.request('tools/call', { name: toolName, arguments: args }, timeoutMs)) as {
      isError?: boolean;
      content?: Array<{ type?: string; text?: string }>;
    };
    const parts = Array.isArray(res?.content)
      ? res.content.map((c) => (c.type === 'text' && typeof c.text === 'string' ? c.text : JSON.stringify(c)))
      : [JSON.stringify(res)];
    const text = parts.join('\n').trim() || '(MCP 工具调用完成，无文本返回)';
    if (res?.isError) throw new Error(text);
    return text;
  }

  private rejectAllPending(err: Error) {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      this.pending.delete(id);
      entry.reject(err);
    }
  }

  close() {
    this.connected = false;
    this.rejectAllPending(new Error('MCP 连接已关闭'));
    if (this.child && !this.child.killed) {
      try {
        this.child.kill();
      } catch {
        // ignore
      }
    }
    this.child = null;
    this.buffer = Buffer.alloc(0);
  }
}

/**
 * 2. Standard HTTP+SSE JSON-RPC 2.0 MCP client (`type: "sse"`).
 * Opens GET event-stream -> receives `event: endpoint` -> POSTs JSON-RPC messages and reads responses over SSE.
 */
class SseMcpConnection implements McpConnectionHandle {
  private nextId = 1;
  private abortCtrl: AbortController | null = null;
  private postEndpoint: string | null = null;
  private pending = new Map<number, PendingRpc>();
  public connected = false;
  public tools: McpToolSchema[] = [];
  public lastError?: string;

  constructor(
    public readonly config: DbMcpServer,
    private readonly httpFetch: typeof fetch,
    private readonly logger?: BackendLogger
  ) {}

  async connect(timeoutMs = 15000): Promise<McpToolSchema[]> {
    this.close();
    const sseUrl = this.config.url?.trim() || '';
    if (!sseUrl) {
      throw new Error('MCP SSE 服务缺少 URL');
    }

    const ctrl = new AbortController();
    this.abortCtrl = ctrl;

    let resolveEndpoint!: (ep: string) => void;
    let rejectEndpoint!: (err: Error) => void;
    const endpointPromise = new Promise<string>((res, rej) => {
      resolveEndpoint = res;
      rejectEndpoint = rej;
    });

    const timer = setTimeout(() => {
      rejectEndpoint(new Error(`连接 MCP SSE 端点超时 (${timeoutMs / 1000}s)`));
    }, timeoutMs);

    try {
      const res = await this.httpFetch(sseUrl, {
        method: 'GET',
        headers: {
          Accept: 'text/event-stream',
          'Cache-Control': 'no-cache',
          ...(this.config.headers || {}),
        },
        signal: ctrl.signal,
      });

      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => '');
        throw new Error(`SSE HTTP ${res.status}: ${errText.slice(0, 180) || res.statusText}`);
      }

      // Background SSE reader loop
      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      (async () => {
        let buf = '';
        let currentEvent = 'message';
        let dataLines: string[] = [];

        const dispatchEvent = (evType: string, dataPayload: string) => {
          const trimmed = dataPayload.trim();
          if (!trimmed) return;
          if (evType === 'endpoint') {
            try {
              const resolvedUrl = new URL(trimmed.replace(/^["']|["']$/g, ''), sseUrl).toString();
              this.postEndpoint = resolvedUrl;
              resolveEndpoint(resolvedUrl);
            } catch (e) {
              rejectEndpoint(e instanceof Error ? e : new Error(String(e)));
            }
            return;
          }
          try {
            const msg = JSON.parse(trimmed) as {
              id?: number;
              result?: unknown;
              error?: { code?: number; message?: string };
            };
            if (typeof msg.id === 'number') {
              const pendingEntry = this.pending.get(msg.id);
              if (pendingEntry) {
                clearTimeout(pendingEntry.timer);
                this.pending.delete(msg.id);
                if (msg.error) {
                  pendingEntry.reject(
                    new Error(msg.error.message || `MCP SSE Error ${msg.error.code}`)
                  );
                } else {
                  pendingEntry.resolve(msg.result);
                }
              }
            }
          } catch {
            // ignore keepalive comments / non-JSON payloads
          }
        };

        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const lines = buf.split(/\r?\n/);
            buf = lines.pop() || '';
            for (const line of lines) {
              if (line === '') {
                if (dataLines.length > 0) {
                  dispatchEvent(currentEvent, dataLines.join('\n'));
                }
                currentEvent = 'message';
                dataLines = [];
              } else if (line.startsWith(':')) {
                continue;
              } else if (line.startsWith('event:')) {
                currentEvent = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trimStart());
              }
            }
          }
        } catch (err) {
          if (!ctrl.signal.aborted) {
            const msg = err instanceof Error ? err.message : String(err);
            this.lastError = msg;
          }
        } finally {
          this.connected = false;
          this.rejectAllPending(new Error('MCP SSE 流已断开'));
        }
      })();

      await endpointPromise;
      clearTimeout(timer);

      await this.request(
        'initialize',
        {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'WorkBuddy-Desktop', version: '2.0.0' },
        },
        timeoutMs
      );
      await this.notify('notifications/initialized', {}).catch(() => {});

      const listRes = (await this.request('tools/list', {}, timeoutMs)) as {
        tools?: Array<{ name?: string; description?: string; inputSchema?: Record<string, unknown> }>;
      };
      this.tools = (listRes?.tools || [])
        .filter((t) => Boolean(t?.name))
        .map((t) => ({
          name: String(t.name),
          description: String(t.description || ''),
          inputSchema:
            t.inputSchema && typeof t.inputSchema === 'object'
              ? t.inputSchema
              : { type: 'object', properties: {} },
        }));
      this.connected = true;
      this.lastError = undefined;
      this.logger?.info('mcp', `Connected SSE MCP "${this.config.name}"`, {
        toolCount: this.tools.length,
        postEndpoint: this.postEndpoint,
      });
      return this.tools;
    } catch (err: unknown) {
      clearTimeout(timer);
      const msg = err instanceof Error ? err.message : String(err);
      this.lastError = msg;
      this.close();
      throw new Error(msg);
    }
  }

  private async notify(method: string, params: Record<string, unknown>): Promise<void> {
    if (!this.postEndpoint) return;
    await this.httpFetch(this.postEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.config.headers || {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', method, params }),
    });
  }

  private async request(
    method: string,
    params: Record<string, unknown>,
    timeoutMs = 20000
  ): Promise<unknown> {
    if (!this.postEndpoint) {
      throw new Error('MCP SSE 消息端点尚未就绪');
    }
    const id = this.nextId++;

    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP SSE 请求 ${method} 超时 (${timeoutMs / 1000}s)`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });

      this.httpFetch(this.postEndpoint!, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.config.headers || {}),
        },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      })
        .then(async (res) => {
          if (!res.ok) {
            const txt = await res.text().catch(() => '');
            clearTimeout(timer);
            this.pending.delete(id);
            reject(new Error(`MCP SSE POST HTTP ${res.status}: ${txt.slice(0, 160)}`));
            return;
          }
          // If server also returns direct JSON-RPC response in POST body (hybrid servers), resolve directly
          const ctype = (res.headers.get('content-type') || '').toLowerCase();
          if (ctype.includes('application/json')) {
            const raw = await res.text().catch(() => '');
            if (raw.trim()) {
              try {
                const parsed = JSON.parse(raw) as {
                  id?: number;
                  result?: unknown;
                  error?: { code?: number; message?: string };
                };
                if (parsed.id === id && this.pending.has(id)) {
                  clearTimeout(timer);
                  this.pending.delete(id);
                  if (parsed.error) {
                    reject(new Error(parsed.error.message || `MCP Error ${parsed.error.code}`));
                  } else {
                    resolve(parsed.result);
                  }
                }
              } catch {
                // wait for SSE message event instead
              }
            }
          }
        })
        .catch((err) => {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(err instanceof Error ? err : new Error(String(err)));
        });
    });
  }

  async callTool(toolName: string, args: Record<string, unknown>, timeoutMs = 30000): Promise<string> {
    if (!this.connected) {
      await this.connect();
    }
    const res = (await this.request('tools/call', { name: toolName, arguments: args }, timeoutMs)) as {
      isError?: boolean;
      content?: Array<{ type?: string; text?: string }>;
    };
    const parts = Array.isArray(res?.content)
      ? res.content.map((c) => (c.type === 'text' && typeof c.text === 'string' ? c.text : JSON.stringify(c)))
      : [JSON.stringify(res)];
    const text = parts.join('\n').trim() || '(MCP 工具调用完成，无文本返回)';
    if (res?.isError) throw new Error(text);
    return text;
  }

  private rejectAllPending(err: Error) {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      this.pending.delete(id);
      entry.reject(err);
    }
  }

  close() {
    this.connected = false;
    this.postEndpoint = null;
    this.rejectAllPending(new Error('MCP SSE 连接已关闭'));
    if (this.abortCtrl) {
      this.abortCtrl.abort();
      this.abortCtrl = null;
    }
  }
}

/**
 * 3. Streamable HTTP JSON-RPC 2.0 MCP client (`type: "streamableHttp"`).
 */
class StreamableHttpMcpConnection implements McpConnectionHandle {
  private nextId = 1;
  private sessionId: string | null = null;
  public connected = false;
  public tools: McpToolSchema[] = [];
  public lastError?: string;

  constructor(
    public readonly config: DbMcpServer,
    private readonly httpFetch: typeof fetch,
    private readonly logger?: BackendLogger
  ) {}

  private async rpc(method: string, params: Record<string, unknown>, isNotification = false): Promise<unknown> {
    if (!this.config.url?.trim()) {
      throw new Error('MCP Streamable HTTP 服务缺少 URL');
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(this.config.headers || {}),
    };
    if (this.sessionId) {
      headers['Mcp-Session-Id'] = this.sessionId;
    }

    const bodyObj = isNotification
      ? { jsonrpc: '2.0', method, params }
      : { jsonrpc: '2.0', id: this.nextId++, method, params };

    const res = await this.httpFetch(this.config.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyObj),
    });

    const sid = res.headers.get('mcp-session-id');
    if (sid) this.sessionId = sid;

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}: ${errText.slice(0, 180) || res.statusText}`);
    }
    if (isNotification || res.status === 202 || res.status === 204) {
      return null;
    }

    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    const raw = await res.text();
    let msg: { result?: unknown; error?: { code?: number; message?: string } } | null = null;

    if (ctype.includes('text/event-stream')) {
      const lines = raw.split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const dataStr = trimmed.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') continue;
        try {
          const parsed = JSON.parse(dataStr);
          if (parsed && ('result' in parsed || 'error' in parsed)) {
            msg = parsed;
            break;
          }
        } catch {
          // ignore
        }
      }
    } else if (raw.trim()) {
      msg = JSON.parse(raw);
    }

    if (msg?.error) {
      throw new Error(msg.error.message || `MCP HTTP Error ${msg.error.code}`);
    }
    return msg?.result ?? null;
  }

  async connect(): Promise<McpToolSchema[]> {
    try {
      await this.rpc('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'WorkBuddy-Desktop', version: '2.0.0' },
      });
      await this.rpc('notifications/initialized', {}, true).catch(() => {});
      const listRes = (await this.rpc('tools/list', {})) as {
        tools?: Array<{ name?: string; description?: string; inputSchema?: Record<string, unknown> }>;
      };
      this.tools = (listRes?.tools || [])
        .filter((t) => Boolean(t?.name))
        .map((t) => ({
          name: String(t.name),
          description: String(t.description || ''),
          inputSchema:
            t.inputSchema && typeof t.inputSchema === 'object'
              ? t.inputSchema
              : { type: 'object', properties: {} },
        }));
      this.connected = true;
      this.lastError = undefined;
      this.logger?.info('mcp', `Connected StreamableHTTP MCP "${this.config.name}"`, {
        toolCount: this.tools.length,
      });
      return this.tools;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.connected = false;
      this.lastError = msg;
      throw new Error(msg);
    }
  }

  async callTool(toolName: string, args: Record<string, unknown>): Promise<string> {
    if (!this.connected) {
      await this.connect();
    }
    const res = (await this.rpc('tools/call', { name: toolName, arguments: args })) as {
      isError?: boolean;
      content?: Array<{ type?: string; text?: string }>;
    };
    const parts = Array.isArray(res?.content)
      ? res.content.map((c) => (c.type === 'text' && typeof c.text === 'string' ? c.text : JSON.stringify(c)))
      : [JSON.stringify(res)];
    const text = parts.join('\n').trim() || '(MCP 工具调用完成，无文本返回)';
    if (res?.isError) throw new Error(text);
    return text;
  }

  close() {
    this.connected = false;
    this.sessionId = null;
  }
}

export class McpManager {
  private connections = new Map<string, McpConnectionHandle>();
  private qualifiedMap = new Map<
    string,
    { serverId: string; serverName: string; toolName: string }
  >();

  constructor(
    private readonly db: WorkBuddyDatabase,
    private readonly httpFetch: typeof fetch,
    private readonly logger?: BackendLogger
  ) {}

  private sanitizeIdent(name: string): string {
    return name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 28) || 'srv';
  }

  public listAllServers(workspaceDir?: string): DbMcpServer[] {
    const userServers = this.db.listMcpServers();
    const projServers = this.db.loadProjectMcpServers(workspaceDir);
    if (projServers.length === 0) return userServers;

    const merged = [...userServers];
    for (const ps of projServers) {
      const existingIdx = merged.findIndex(
        (u) => u.name.toLowerCase() === ps.name.toLowerCase()
      );
      if (existingIdx >= 0) {
        merged[existingIdx] = ps;
      } else {
        merged.push(ps);
      }
    }
    return merged;
  }

  public findServer(serverId: string, workspaceDir?: string): DbMcpServer | null {
    const direct = this.db.getMcpServer(serverId);
    if (direct) return direct;
    const all = this.listAllServers(workspaceDir);
    return all.find((s) => s.id === serverId || s.name === serverId) || null;
  }

  private getOrCreateConnection(cfg: DbMcpServer): McpConnectionHandle {
    const existing = this.connections.get(cfg.id);
    if (existing) {
      const sameTransport = existing.config.transport === cfg.transport;
      const sameTarget =
        cfg.transport === 'sse' || cfg.transport === 'streamableHttp'
          ? existing.config.url === cfg.url &&
            JSON.stringify(existing.config.headers || {}) === JSON.stringify(cfg.headers || {})
          : existing.config.command === cfg.command &&
            JSON.stringify(existing.config.args || []) === JSON.stringify(cfg.args || []) &&
            JSON.stringify(existing.config.env || {}) === JSON.stringify(cfg.env || {});
      if (sameTransport && sameTarget) return existing;
      existing.close();
    }

    const conn: McpConnectionHandle =
      cfg.transport === 'sse'
        ? new SseMcpConnection(cfg, this.httpFetch, this.logger)
        : cfg.transport === 'streamableHttp'
        ? new StreamableHttpMcpConnection(cfg, this.httpFetch, this.logger)
        : new StdioMcpConnection(cfg, this.logger);
    this.connections.set(cfg.id, conn);
    return conn;
  }

  async connectServer(serverId: string, workspaceDir?: string): Promise<McpRuntimeStatus> {
    const cfg = this.findServer(serverId, workspaceDir);
    if (!cfg) {
      throw new Error('MCP 服务配置不存在');
    }
    const conn = this.getOrCreateConnection(cfg);
    try {
      await conn.connect();
    } catch {
      // lastError recorded on conn
    }
    return this.getServerStatus(cfg);
  }

  async testInvokeTool(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>,
    workspaceDir?: string
  ): Promise<{ ok: boolean; output: string; durationMs: number }> {
    const t0 = Date.now();
    const cfg = this.findServer(serverId, workspaceDir);
    if (!cfg) {
      return { ok: false, output: 'MCP 服务配置不存在', durationMs: 0 };
    }
    const conn = this.getOrCreateConnection(cfg);
    try {
      if (!conn.connected) {
        await conn.connect();
      }
      const output = await conn.callTool(toolName, args);
      return { ok: true, output: output.slice(0, 12000), durationMs: Date.now() - t0 };
    } catch (err: unknown) {
      return {
        ok: false,
        output: err instanceof Error ? err.message : String(err),
        durationMs: Date.now() - t0,
      };
    }
  }

  disconnectServer(serverId: string): void {
    const conn = this.connections.get(serverId);
    if (conn) {
      conn.close();
      this.connections.delete(serverId);
    }
  }

  disconnectAll(): void {
    for (const conn of this.connections.values()) {
      conn.close();
    }
    this.connections.clear();
    this.qualifiedMap.clear();
  }

  private getServerStatus(cfg: DbMcpServer): McpRuntimeStatus {
    const conn = this.connections.get(cfg.id);
    return {
      id: cfg.id,
      name: cfg.name,
      enabled: cfg.enabled,
      transport: cfg.transport,
      scope: cfg.scope || 'user',
      connected: Boolean(conn?.connected),
      toolCount: conn?.tools.length || 0,
      tools: (conn?.tools || []).map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
      })),
      lastError: conn?.lastError,
    };
  }

  getAllStatuses(workspaceDir?: string): McpRuntimeStatus[] {
    const servers = this.listAllServers(workspaceDir);
    const validIds = new Set(servers.map((s) => s.id));
    for (const [id, conn] of this.connections.entries()) {
      if (!validIds.has(id)) {
        conn.close();
        this.connections.delete(id);
      }
    }
    return servers.map((s) => this.getServerStatus(s));
  }

  /**
   * Ensures all enabled MCP servers (user global + current project) are connected (best-effort)
   * and returns their tools formatted as OpenAI tool definitions ready to merge into LLM calls.
   */
  async getActiveToolDefinitions(workspaceDir?: string): Promise<OpenAIToolDefinition[]> {
    const servers = this.listAllServers(workspaceDir).filter((s) => s.enabled);
    this.qualifiedMap.clear();
    const defs: OpenAIToolDefinition[] = [];

    for (const srv of servers) {
      const conn = this.getOrCreateConnection(srv);
      if (!conn.connected) {
        try {
          await conn.connect();
        } catch {
          continue;
        }
      }
      const prefix = `mcp__${this.sanitizeIdent(srv.name)}`;
      for (const tool of conn.tools) {
        const qualified = `${prefix}__${this.sanitizeIdent(tool.name)}`.slice(0, 64);
        this.qualifiedMap.set(qualified, {
          serverId: srv.id,
          serverName: srv.name,
          toolName: tool.name,
        });
        defs.push({
          type: 'function',
          function: {
            name: qualified,
            description: `[MCP:${srv.name}] ${tool.description || tool.name}`,
            parameters: tool.inputSchema || { type: 'object', properties: {} },
          },
        });
      }
    }
    return defs;
  }

  isMcpTool(name: string): boolean {
    return this.qualifiedMap.has(name);
  }

  getMcpToolMeta(name: string): { serverId: string; serverName: string; toolName: string } | null {
    return this.qualifiedMap.get(name) || null;
  }

  async callTool(qualifiedName: string, args: Record<string, unknown>): Promise<{ ok: boolean; output: string }> {
    const meta = this.qualifiedMap.get(qualifiedName);
    if (!meta) {
      return { ok: false, output: `未找到对应的 MCP 工具: ${qualifiedName}` };
    }
    const conn = this.connections.get(meta.serverId);
    if (!conn) {
      return { ok: false, output: `MCP 服务 "${meta.serverName}" 未连接` };
    }
    try {
      const output = await conn.callTool(meta.toolName, args);
      return { ok: true, output: output.slice(0, 12000) };
    } catch (err: unknown) {
      return {
        ok: false,
        output: `MCP 工具 ${meta.serverName}/${meta.toolName} 执行失败: ${
          err instanceof Error ? err.message : String(err)
        }`,
      };
    }
  }
}
