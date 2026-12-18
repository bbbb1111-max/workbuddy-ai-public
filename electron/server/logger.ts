import * as fs from 'fs';
import * as path from 'path';

export interface LogEntry {
  ts: string;
  level: 'INFO' | 'WARN' | 'ERROR';
  scope: string;
  message: string;
  meta?: Record<string, unknown>;
}

const MAX_LOG_BYTES = 2 * 1024 * 1024; // 2 MB auto-rotation

export class BackendLogger {
  public readonly logsDir: string;
  public readonly logFilePath: string;

  constructor(baseDir: string) {
    this.logsDir = path.join(baseDir, 'logs');
    this.logFilePath = path.join(this.logsDir, 'backend.log');
    fs.mkdirSync(this.logsDir, { recursive: true });
  }

  private write(level: LogEntry['level'], scope: string, message: string, meta?: Record<string, unknown>) {
    try {
      if (fs.existsSync(this.logFilePath)) {
        const stat = fs.statSync(this.logFilePath);
        if (stat.size > MAX_LOG_BYTES) {
          const backup = path.join(this.logsDir, 'backend.prev.log');
          try {
            if (fs.existsSync(backup)) fs.unlinkSync(backup);
            fs.renameSync(this.logFilePath, backup);
          } catch {
            fs.truncateSync(this.logFilePath, 0);
          }
        }
      }
      const entry: LogEntry = {
        ts: new Date().toISOString(),
        level,
        scope,
        message,
        ...(meta ? { meta } : {}),
      };
      fs.appendFileSync(this.logFilePath, `${JSON.stringify(entry)}\n`, 'utf-8');
    } catch {
      // logging must never crash main runtime
    }
  }

  public info(scope: string, message: string, meta?: Record<string, unknown>) {
    this.write('INFO', scope, message, meta);
  }

  public warn(scope: string, message: string, meta?: Record<string, unknown>) {
    this.write('WARN', scope, message, meta);
  }

  public error(scope: string, message: string, meta?: Record<string, unknown>) {
    this.write('ERROR', scope, message, meta);
  }

  public tail(limit = 150): LogEntry[] {
    try {
      if (!fs.existsSync(this.logFilePath)) return [];
      const raw = fs.readFileSync(this.logFilePath, 'utf-8');
      const lines = raw.trim().split(/\r?\n/).filter(Boolean);
      const sliced = lines.slice(-Math.max(1, Math.min(limit, 500)));
      return sliced
        .map((line) => {
          try {
            return JSON.parse(line) as LogEntry;
          } catch {
            return { ts: '', level: 'INFO' as const, scope: 'raw', message: line };
          }
        })
        .reverse();
    } catch {
      return [];
    }
  }

  public clear() {
    try {
      fs.writeFileSync(this.logFilePath, '', 'utf-8');
    } catch {
      // ignore
    }
  }
}
