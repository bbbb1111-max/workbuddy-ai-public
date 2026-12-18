import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type { DbKnowledgeDoc, WorkBuddyDatabase } from './db';

export interface KnowledgeSearchResult {
  chunkId: string;
  docId: string;
  docTitle: string;
  filePath?: string;
  chunkIndex: number;
  score: number;
  snippet: string;
}

const INDEXABLE_EXTS = new Set([
  '.md',
  '.txt',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.json',
  '.yaml',
  '.yml',
  '.toml',
  '.sql',
  '.csv',
  '.html',
  '.htm',
  '.css',
  '.scss',
  '.xml',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.c',
  '.cpp',
  '.h',
  '.cs',
  '.sh',
  '.ps1',
  '.ini',
  '.env',
]);

const IGNORE_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-electron',
  'release',
  '.next',
  'build',
  '__pycache__',
  '.venv',
  'venv',
]);

/**
 * Bilingual CJK + Latin/Code tokenizer (zero native dependencies).
 * Produces lowercase English/identifier tokens + CJK bigrams/trigrams so Chinese queries match reliably.
 */
export function tokenizeForSearch(text: string): string[] {
  const lower = (text || '').toLowerCase();
  const tokens: string[] = [];

  // 1. ASCII / code words (split camelCase & snake_case too)
  const latinMatches = lower.match(/[a-z0-9_.-]{2,}/g) || [];
  for (const w of latinMatches) {
    tokens.push(w);
    if (w.includes('_') || w.includes('-') || w.includes('.')) {
      for (const part of w.split(/[_.-]+/)) {
        if (part.length >= 2) tokens.push(part);
      }
    }
  }

  // 2. CJK runs -> unigrams (if short) + bigrams + trigrams
  const cjkRuns = lower.match(/[\u4e00-\u9fff]+/g) || [];
  for (const run of cjkRuns) {
    if (run.length === 1) {
      tokens.push(run);
    } else {
      for (let i = 0; i < run.length - 1; i++) {
        tokens.push(run.slice(i, i + 2));
        if (i < run.length - 2) {
          tokens.push(run.slice(i, i + 3));
        }
      }
    }
  }

  return tokens;
}

/**
 * Paragraph & heading-aware overlapping text chunker.
 */
export function chunkText(rawText: string, maxChars = 650, overlapChars = 110): string[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  if (normalized.length <= maxChars) return [normalized];

  const blocks = normalized.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = '';

  const pushCurrent = () => {
    const trimmed = current.trim();
    if (trimmed) chunks.push(trimmed);
  };

  for (const rawBlock of blocks) {
    const block = rawBlock.trim();
    if (!block) continue;

    if (current.length + block.length + 2 <= maxChars) {
      current = current ? `${current}\n\n${block}` : block;
      continue;
    }

    if (current) {
      pushCurrent();
      const tail = current.slice(Math.max(0, current.length - overlapChars));
      current = tail;
    }

    if (block.length <= maxChars) {
      current = current ? `${current}\n\n${block}` : block;
    } else {
      // Split oversized block by lines or hard window
      const lines = block.split('\n');
      for (const line of lines) {
        if (current.length + line.length + 1 <= maxChars) {
          current = current ? `${current}\n${line}` : line;
        } else {
          if (current) {
            pushCurrent();
            current = current.slice(Math.max(0, current.length - overlapChars));
          }
          if (line.length <= maxChars) {
            current = current ? `${current}\n${line}` : line;
          } else {
            let pos = 0;
            while (pos < line.length) {
              const slice = line.slice(pos, pos + maxChars);
              chunks.push(slice);
              pos += Math.max(1, maxChars - overlapChars);
            }
            current = '';
          }
        }
      }
    }
  }

  pushCurrent();
  return chunks.slice(0, 300);
}

export function indexTextDocument(
  db: WorkBuddyDatabase,
  params: {
    id?: string;
    title: string;
    content: string;
    filePath?: string;
    sourceType: 'file' | 'note' | 'workspace';
  }
): { doc: DbKnowledgeDoc; skipped: boolean } {
  const text = params.content.slice(0, 200000);
  const hash = crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);

  if (params.filePath) {
    const existing = db.listKnowledgeDocs().find((d) => d.filePath === params.filePath);
    if (existing && existing.contentHash === hash) {
      return { doc: existing, skipped: true };
    }
  }

  const parts = chunkText(text);
  const chunks = parts.map((content) => ({
    content,
    tokensText: tokenizeForSearch(`${params.title} ${content}`).join(' '),
  }));

  const doc = db.upsertKnowledgeDocWithChunks({
    id: params.id,
    title: params.title,
    filePath: params.filePath,
    sourceType: params.sourceType,
    charCount: text.length,
    contentHash: hash,
    chunks,
  });

  return { doc, skipped: false };
}

export function indexLocalFile(
  db: WorkBuddyDatabase,
  filePath: string,
  sourceType: 'file' | 'workspace' = 'file',
  displayTitle?: string
): { ok: boolean; doc?: DbKnowledgeDoc; skipped?: boolean; error?: string } {
  try {
    if (!filePath || !fs.existsSync(filePath)) {
      return { ok: false, error: `文件不存在: ${filePath}` };
    }
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return { ok: false, error: '目标不是普通文件' };
    if (stat.size > 2 * 1024 * 1024) {
      return { ok: false, error: '单文件超过 2MB 暂不索引' };
    }
    const buf = fs.readFileSync(filePath);
    if (buf.subarray(0, Math.min(buf.length, 2048)).includes(0)) {
      return { ok: false, error: '跳过二进制文件' };
    }
    const content = buf.toString('utf-8');
    if (!content.trim()) return { ok: false, error: '空文件' };

    const res = indexTextDocument(db, {
      title: displayTitle || path.basename(filePath),
      content,
      filePath: path.resolve(filePath),
      sourceType,
    });
    return { ok: true, doc: res.doc, skipped: res.skipped };
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function indexWorkspaceFolder(
  db: WorkBuddyDatabase,
  dirPath: string,
  maxFiles = 120
): { indexed: number; skipped: number; failed: number; totalDocs: number } {
  const root = path.resolve(dirPath || process.cwd());
  if (!fs.existsSync(root)) {
    return { indexed: 0, skipped: 0, failed: 0, totalDocs: db.listKnowledgeDocs().length };
  }

  let indexed = 0;
  let skipped = 0;
  let failed = 0;
  let visited = 0;

  const walk = (cur: string, depth: number) => {
    if (depth > 5 || visited >= maxFiles) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (visited >= maxFiles) break;
      if (e.name.startsWith('.') && e.name !== '.env.example') continue;
      const full = path.join(cur, e.name);
      if (e.isDirectory()) {
        if (!IGNORE_DIRS.has(e.name)) walk(full, depth + 1);
      } else {
        const ext = path.extname(e.name).toLowerCase();
        if (!INDEXABLE_EXTS.has(ext)) continue;
        visited++;
        const rel = path.relative(root, full).replace(/\\/g, '/');
        const res = indexLocalFile(db, full, 'workspace', rel);
        if (res.ok) {
          if (res.skipped) skipped++;
          else indexed++;
        } else {
          failed++;
        }
      }
    }
  };

  walk(root, 0);
  return { indexed, skipped, failed, totalDocs: db.listKnowledgeDocs().length };
}

/**
 * BM25 + exact-phrase + title-boost relevance search over all persisted KB chunks.
 */
export function searchKnowledgeBase(
  db: WorkBuddyDatabase,
  query: string,
  topK = 5
): KnowledgeSearchResult[] {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const allChunks = db.getAllKnowledgeChunks();
  if (allChunks.length === 0) return [];

  const queryTokens = Array.from(new Set(tokenizeForSearch(cleanQuery)));
  const lowerQuery = cleanQuery.toLowerCase();
  const N = allChunks.length;

  // Document frequency per query token
  const df = new Map<string, number>();
  const chunkTokenArrays = allChunks.map((ch) => ch.tokensText.split(' ').filter(Boolean));
  let totalLen = 0;
  for (const toks of chunkTokenArrays) {
    totalLen += toks.length;
    const uniq = new Set(toks);
    for (const qt of queryTokens) {
      if (uniq.has(qt)) df.set(qt, (df.get(qt) || 0) + 1);
    }
  }
  const avgDl = Math.max(1, totalLen / N);
  const k1 = 1.5;
  const b = 0.75;

  const scored: KnowledgeSearchResult[] = [];

  for (let i = 0; i < allChunks.length; i++) {
    const ch = allChunks[i];
    const toks = chunkTokenArrays[i];
    const dl = toks.length;

    // Term frequency map for this chunk
    const tf = new Map<string, number>();
    for (const t of toks) {
      tf.set(t, (tf.get(t) || 0) + 1);
    }

    let score = 0;
    for (const qt of queryTokens) {
      const f = tf.get(qt) || 0;
      if (f === 0) continue;
      const nq = df.get(qt) || 0;
      const idf = Math.log(1 + (N - nq + 0.5) / (nq + 0.5));
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * dl) / avgDl)));
    }

    // Exact phrase & title boost
    const lowerContent = ch.content.toLowerCase();
    const lowerTitle = ch.docTitle.toLowerCase();
    if (lowerContent.includes(lowerQuery)) {
      score += 4.5;
    }
    if (lowerTitle.includes(lowerQuery)) {
      score += 3.0;
    }

    if (score > 0) {
      scored.push({
        chunkId: ch.id,
        docId: ch.docId,
        docTitle: ch.docTitle,
        filePath: ch.filePath,
        chunkIndex: ch.chunkIndex,
        score: Number(score.toFixed(3)),
        snippet: ch.content,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.max(1, Math.min(20, topK)));
}
