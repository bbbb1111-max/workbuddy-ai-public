import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { URL } from 'url';
import { rejectPendingApprovalsForRequest, resolveToolApproval } from '../agentTools';
import {
  abortRuntimeStream,
  compactTaskContext,
  discoverRemoteModels,
  executeRealChatTurn,
  getHttpFetch,
  runAuxiliaryCompletion,
  testProviderConnection,
  type ChatTurnInput,
} from './agentRuntime';
import { inferModelContextLimits } from './contextManager';
import {
  computeNextJobRunAt,
  WorkBuddyDatabase,
  type DbModelConfig,
  type DbTaskPlan,
} from './db';
import {
  indexLocalFile,
  indexTextDocument,
  indexWorkspaceFolder,
  searchKnowledgeBase,
} from './knowledgeBase';
import { probeLocalModelBackends } from './localProbe';
import { BackendLogger } from './logger';
import { McpManager } from './mcpManager';
import {
  inspectSkillSafety,
  loadAllSkills,
  readProjectMemory,
  RECOMMENDED_SKILL_MARKETPLACE,
  sanitizeSkillSlug,
  saveSkillPackageToDisk,
  serializeSkillMarkdown,
  setSkillEnabledState,
  uninstallSkillPackage,
  writeProjectMemory,
} from './skillsManager';

export interface BackendServerHandle {
  port: number;
  baseUrl: string;
  db: WorkBuddyDatabase;
  logger: BackendLogger;
  mcpManager: McpManager;
  close: () => Promise<void>;
}

const APP_VERSION = (() => {
  try {
    const pkgPath = path.resolve(__dirname, '../../package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
      if (pkg?.version) return String(pkg.version);
    }
  } catch {
    // ignore
  }
  return '1.0.0';
})();

function isAllowedLocalOrigin(origin?: string): boolean {
  if (!origin) return true; // Electron main / Node / curl / non-browser requests
  if (origin === 'null' || origin.startsWith('file://')) return true;
  try {
    const u = new URL(origin);
    return (
      (u.protocol === 'http:' || u.protocol === 'https:') &&
      (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]')
    );
  } catch {
    return false;
  }
}

function corsHeaders(req: http.IncomingMessage): Record<string, string> {
  const origin = req.headers.origin;
  const allowOrigin =
    origin && isAllowedLocalOrigin(origin) ? origin : 'http://127.0.0.1';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
}

function sendJson(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  status: number,
  payload: unknown
) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...corsHeaders(req),
  });
  res.end(body);
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > 25 * 1024 * 1024) {
        req.destroy();
        reject(new Error('请求体过大（上限 25MB）'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw) as Record<string, unknown>);
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function listWorkspaceFilesSync(dirPath?: string) {
  const targetDir = dirPath?.trim() || '';
  if (!targetDir || !fs.existsSync(targetDir)) {
    return { root: '', files: [] };
  }
  const ignoreDirs = new Set([
    'node_modules',
    '.git',
    'dist',
    'dist-electron',
    'release',
    '.next',
    '__pycache__',
    '.venv',
  ]);
  const results: Array<{ name: string; path: string; relativePath: string; size: number }> = [];

  function walk(current: string, depth: number) {
    if (depth > 5 || results.length >= 240) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= 240) break;
      if (entry.name.startsWith('.') && entry.name !== '.env.example' && entry.name !== '.workbuddy') {
        continue;
      }
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!ignoreDirs.has(entry.name)) walk(fullPath, depth + 1);
      } else {
        try {
          const stat = fs.statSync(fullPath);
          results.push({
            name: entry.name,
            path: fullPath,
            relativePath: path.relative(targetDir, fullPath).replace(/\\/g, '/'),
            size: stat.size,
          });
        } catch {
          // ignore
        }
      }
    }
  }
  walk(targetDir, 0);
  return { root: targetDir, files: results };
}

export async function startWorkBuddyBackend(options?: {
  preferredPort?: number;
  baseDir?: string;
  onJobTriggered?: (jobName: string, taskId: string) => void;
}): Promise<BackendServerHandle> {
  const db = new WorkBuddyDatabase(options?.baseDir);
  await db.init();
  const logger = new BackendLogger(db.baseDir);
  const mcpManager = new McpManager(db, getHttpFetch(), logger);
  logger.info('server', 'SQLite database initialized', { dbPath: db.dbPath, version: APP_VERSION });

  // On first boot with zero configured models, silently probe local Ollama / LM Studio / Env API keys
  if (db.listModels().length === 0) {
    const probe = await probeLocalModelBackends();
    for (const m of probe.discoveredModels) {
      db.upsertModel(m, false);
    }
    if (probe.discoveredModels.length > 0) {
      db.writeModelsToJsonFile();
      db.setSetting('selectedModel', `custom:${probe.discoveredModels[0].id}`);
    }
  }

  // Real backend daemon scheduler (never deadlocks on 'ask' mode; uses job-specific workspace/model/permissions)
  const schedulerTimer = setInterval(async () => {
    const now = Date.now();
    const jobs = db.listScheduledJobs();
    for (const job of jobs) {
      if (!job.enabled) continue;
      const due =
        job.nextRunAt ??
        computeNextJobRunAt({
          scheduleType: job.scheduleType,
          intervalMinutes: job.intervalMinutes,
          cronTime: job.cronTime,
          weekday: job.weekday,
          fromTs: job.lastRunAt || now,
        });
      if (now >= due) {
        const nextRunAt = computeNextJobRunAt({
          scheduleType: job.scheduleType,
          intervalMinutes: job.intervalMinutes,
          cronTime: job.cronTime,
          weekday: job.weekday,
          fromTs: now + 1000,
        });
        const models = db.listModels();
        if (models.length === 0) {
          db.updateScheduledJob(job.id, { nextRunAt });
          continue;
        }
        const selectedModel =
          (job.modelRefId && db.getModelById(job.modelRefId) ? job.modelRefId : '') ||
          db.getSetting<string>('selectedModel', `custom:${models[0].id}`);
        const workspace =
          (typeof job.workspaceDir === 'string' && job.workspaceDir.trim()) ||
          db.getSetting<string>('workspaceDir', '');
        const task = db.createTask(`[定时] ${job.name}`, null, { workspaceDir: workspace });
        db.updateScheduledJob(job.id, {
          lastRunAt: now,
          nextRunAt,
          lastTaskId: task.id,
        });
        options?.onJobTriggered?.(job.name, task.id);

        const activeConnectors = db.getSetting<string[]>('activeConnectors', [
          'filesystem',
          'terminal',
          'web',
          'knowledge',
          'artifact-preview',
        ]);
        const prefs = db.getSetting<Record<string, unknown>>('preferences', {});
        const intensity =
          prefs.thinkingIntensity === 'off' ||
          prefs.thinkingIntensity === 'low' ||
          prefs.thinkingIntensity === 'high' ||
          prefs.thinkingIntensity === 'max'
            ? prefs.thinkingIntensity
            : prefs.deepThinkingEnabled === false
            ? 'off'
            : 'high';

        executeRealChatTurn(
          db,
          {
            requestId: `job-req-${job.id}-${now}`,
            taskId: task.id,
            userText: job.prompt,
            modelRefId: selectedModel,
            auxiliaryModelRefId: db.getSetting<string>('auxiliaryModelId', 'auto'),
            permissionMode: job.permissionMode === 'full' ? 'full' : 'readonly',
            agentMode: 'goal',
            workspaceDir: workspace,
            activeConnectors,
            deepThinkingEnabled: intensity !== 'off',
            thinkingIntensity: intensity,
            autoExpandThinking: false,
            temperature: typeof prefs.temperature === 'number' ? prefs.temperature : 0.7,
            customSystemPrompt:
              typeof prefs.customSystemPrompt === 'string' ? prefs.customSystemPrompt : undefined,
            backgroundJob: true,
          },
          () => {},
          logger,
          mcpManager
        ).catch((err) => {
          logger.error('scheduler', `Job ${job.name} execution failed`, {
            error: err instanceof Error ? err.message : String(err),
          });
        });
      }
    }
  }, 30000);

  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (!isAllowedLocalOrigin(origin)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: `Forbidden cross-origin request from ${origin}` }));
      return;
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders(req));
      res.end();
      return;
    }

    const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = urlObj.pathname;
    const method = (req.method || 'GET').toUpperCase();

    try {
      // ---- Health & Bootstrap ----
      if (method === 'GET' && pathname === '/api/health') {
        const models = db.listModels();
        return sendJson(req, res, 200, {
          ok: true,
          status: 'online',
          appVersion: APP_VERSION,
          hostname: os.hostname(),
          username: os.userInfo().username,
          platform: process.platform,
          arch: process.arch,
          nodeVersion: process.versions.node,
          dbPath: db.dbPath,
          modelsJsonPath: db.modelsJsonPath,
          mcpJsonPath: db.mcpJsonPath,
          artifactsDir: db.artifactsDir,
          logFilePath: logger.logFilePath,
          modelCount: models.length,
          taskCount: db.listTasks().length,
        });
      }

      if (method === 'GET' && pathname === '/api/logs') {
        const limit = Number(urlObj.searchParams.get('limit') || 150);
        return sendJson(req, res, 200, {
          logFilePath: logger.logFilePath,
          entries: logger.tail(limit),
        });
      }
      if (method === 'DELETE' && pathname === '/api/logs') {
        logger.clear();
        return sendJson(req, res, 200, { ok: true });
      }

      if (method === 'GET' && pathname === '/api/bootstrap') {
        const settings = db.getAllSettings();
        const wsDir =
          typeof settings.workspaceDir === 'string' ? settings.workspaceDir.trim() : '';
        const loadedSkills = loadAllSkills(db, wsDir);
        const installedSlugs = new Set(
          loadedSkills.map((s) => sanitizeSkillSlug(s.name || s.command))
        );
        return sendJson(req, res, 200, {
          username: os.userInfo().username,
          appVersion: APP_VERSION,
          dbPath: db.dbPath,
          modelsJsonPath: db.modelsJsonPath,
          mcpJsonPath: db.mcpJsonPath,
          skillsDir: db.skillsDir,
          artifactsDir: db.artifactsDir,
          defaultWorkspaceDir: process.cwd(),
          groups: db.listGroups(),
          tasks: db.listTasks(),
          models: db.listModels(),
          memories: db.listMemories(),
          assistants: db.listAssistants(),
          skills: loadedSkills,
          marketplaceSkills: RECOMMENDED_SKILL_MARKETPLACE.map((item) => ({
            ...item,
            installed: installedSlugs.has(item.slug),
          })),
          mcpServers: mcpManager.listAllServers(wsDir),
          mcpStatuses: mcpManager.getAllStatuses(wsDir),
          knowledgeDocs: db.listKnowledgeDocs(),
          scheduledJobs: db.listScheduledJobs(),
          usage: db.getUsageSummary(),
          settings,
        });
      }

      // ---- Settings ----
      if (method === 'GET' && pathname === '/api/settings') {
        return sendJson(req, res, 200, db.getAllSettings());
      }
      if (method === 'PATCH' && pathname === '/api/settings') {
        const body = await readJsonBody(req);
        for (const [k, v] of Object.entries(body)) {
          db.setSetting(k, v);
        }
        return sendJson(req, res, 200, { ok: true, settings: db.getAllSettings() });
      }

      // ---- Models & Auto Local Probe ----
      if (method === 'GET' && pathname === '/api/models') {
        return sendJson(req, res, 200, {
          filePath: db.modelsJsonPath,
          models: db.listModels(),
        });
      }
      if (method === 'POST' && pathname === '/api/models') {
        const body = await readJsonBody(req);
        const modelId = String(body.modelId || 'Auto').trim();
        const vendorId = String(body.vendorId || 'custom');
        const limits = inferModelContextLimits(modelId, vendorId);
        const cw = Number(body.contextWindow || 0);
        const mo =
          body.maxOutputTokens === 0 || body.maxOutputTokens === '0'
            ? 0
            : Number(body.maxOutputTokens || 0) >= 256
            ? Number(body.maxOutputTokens)
            : limits.maxOutputTokens;
        const entry: DbModelConfig = {
          id: String(body.id || `cm-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`),
          modelId,
          displayName: String(body.displayName || modelId || 'Custom Model'),
          vendorId,
          vendorName: String(body.vendorName || '自定义'),
          baseUrl: String(body.baseUrl || ''),
          apiKey: String(body.apiKey || ''),
          apiFormat: body.apiFormat === 'anthropic' || vendorId === 'anthropic' ? 'anthropic' : 'openai',
          supportsThinking: body.supportsThinking !== false,
          supportsTools: body.supportsTools !== false,
          contextWindow: cw >= 2048 ? cw : limits.contextWindow,
          maxOutputTokens: mo,
          source: String(body.source || 'manual') as DbModelConfig['source'],
          createdAt: Number(body.createdAt || Date.now()),
        };
        const saved = db.upsertModel(entry, true);
        logger.info('models', 'Model saved', {
          id: saved.id,
          modelId: saved.modelId,
          apiFormat: saved.apiFormat,
          supportsThinking: saved.supportsThinking,
          supportsTools: saved.supportsTools,
          contextWindow: saved.contextWindow,
        });
        return sendJson(req, res, 200, { ok: true, model: saved, models: db.listModels() });
      }
      if (method === 'POST' && pathname === '/api/models/batch') {
        const body = await readJsonBody(req);
        const items = Array.isArray(body.models) ? (body.models as Array<Record<string, unknown>>) : [];
        const savedList: DbModelConfig[] = [];
        for (const item of items) {
          const modelId = String(item.modelId || '').trim();
          const baseUrl = String(item.baseUrl || '').trim();
          if (!modelId || !baseUrl) continue;
          const vendorId = String(item.vendorId || 'custom');
          const limits = inferModelContextLimits(modelId, vendorId);
          const cw = Number(item.contextWindow || 0);
          const mo =
            item.maxOutputTokens === 0 || item.maxOutputTokens === '0'
              ? 0
              : Number(item.maxOutputTokens || 0) >= 256
              ? Number(item.maxOutputTokens)
              : limits.maxOutputTokens;
          const saved = db.upsertModel(
            {
              id: String(item.id || `cm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
              modelId,
              displayName: String(item.displayName || modelId),
              vendorId,
              vendorName: String(item.vendorName || '自定义'),
              baseUrl,
              apiKey: String(item.apiKey || ''),
              apiFormat: item.apiFormat === 'anthropic' || vendorId === 'anthropic' ? 'anthropic' : 'openai',
              supportsThinking: item.supportsThinking !== false,
              supportsTools: item.supportsTools !== false,
              contextWindow: cw >= 2048 ? cw : limits.contextWindow,
              maxOutputTokens: mo,
              source: String(item.source || 'manual') as DbModelConfig['source'],
            },
            false
          );
          savedList.push(saved);
        }
        if (savedList.length > 0) db.writeModelsToJsonFile();
        return sendJson(req, res, 200, {
          ok: true,
          addedCount: savedList.length,
          savedModels: savedList,
          models: db.listModels(),
        });
      }
      if (method === 'DELETE' && pathname.startsWith('/api/models/')) {
        const id = decodeURIComponent(pathname.slice('/api/models/'.length));
        db.deleteModel(id);
        return sendJson(req, res, 200, { ok: true, models: db.listModels() });
      }
      if (method === 'POST' && pathname === '/api/models/reload') {
        const models = db.syncModelsFromJsonFile();
        return sendJson(req, res, 200, { ok: true, models });
      }
      if (method === 'POST' && pathname === '/api/models/detect-local') {
        const report = await probeLocalModelBackends();
        let added = 0;
        const existing = new Set(db.listModels().map((m) => `${m.baseUrl}::${m.modelId}`));
        for (const m of report.discoveredModels) {
          const sig = `${m.baseUrl}::${m.modelId}`;
          if (!existing.has(sig)) {
            db.upsertModel(m, false);
            added++;
          }
        }
        if (added > 0) db.writeModelsToJsonFile();
        return sendJson(req, res, 200, {
          ok: true,
          added,
          ollamaDetected: report.ollamaDetected,
          lmStudioDetected: report.lmStudioDetected,
          envKeysDetected: report.envKeysDetected,
          models: db.listModels(),
        });
      }
      if (method === 'POST' && pathname === '/api/models/test') {
        const body = await readJsonBody(req);
        const result = await testProviderConnection({
          baseUrl: String(body.baseUrl || ''),
          apiKey: String(body.apiKey || ''),
          model: String(body.model || ''),
          apiFormat: body.apiFormat === 'anthropic' ? 'anthropic' : 'openai',
        });
        let updatedModels: DbModelConfig[] | undefined;
        if (typeof body.modelConfigId === 'string' && body.modelConfigId.trim()) {
          db.updateModelTestStatus(body.modelConfigId.trim(), result);
          updatedModels = db.listModels();
        }
        return sendJson(req, res, 200, { ...result, models: updatedModels });
      }
      if (method === 'POST' && pathname === '/api/models/discover') {
        const body = await readJsonBody(req);
        const result = await discoverRemoteModels({
          baseUrl: String(body.baseUrl || ''),
          apiKey: String(body.apiKey || ''),
          apiFormat: body.apiFormat === 'anthropic' ? 'anthropic' : 'openai',
        });
        return sendJson(req, res, 200, result);
      }

      // ---- Skills (SKILL.md Packages + Marketplace + AI Generator + Project Memory) ----
      const buildSkillsPayload = (ws: string) => {
        const skills = loadAllSkills(db, ws);
        const installed = new Set(skills.map((s) => sanitizeSkillSlug(s.name || s.command)));
        return {
          skills,
          skillsDir: db.skillsDir,
          marketplace: RECOMMENDED_SKILL_MARKETPLACE.map((m) => ({
            ...m,
            installed: installed.has(m.slug),
          })),
        };
      };

      if (method === 'GET' && pathname === '/api/skills') {
        const wsParam = urlObj.searchParams.get('workspaceDir');
        const ws = wsParam !== null ? wsParam.trim() : db.getSetting<string>('workspaceDir', '');
        return sendJson(req, res, 200, buildSkillsPayload(ws));
      }
      if (method === 'POST' && pathname === '/api/skills') {
        const body = await readJsonBody(req);
        const ws =
          typeof body.workspaceDir === 'string'
            ? body.workspaceDir.trim()
            : db.getSetting<string>('workspaceDir', '');
        const scope = body.scope === 'workspace' ? 'workspace' : 'global';
        const rawMd = typeof body.rawMarkdown === 'string' ? body.rawMarkdown : '';
        const candidateCheck = rawMd || String(body.systemPrompt || body.body || '');
        const safety = inspectSkillSafety(candidateCheck);
        if (safety.riskLevel === 'high' && !body.confirmHighRisk) {
          return sendJson(req, res, 200, {
            ok: false,
            requiresConfirmation: true,
            safety,
            error: `安全检测发现高风险指令：${safety.warnings.join('；')}。请确认来源可信后再继续安装。`,
          });
        }
        const savedPkg = saveSkillPackageToDisk(db, {
          slug: String(body.name || body.command || body.slug || ''),
          displayName: String(body.displayName || body.label || body.name || '自定义技能'),
          description: String(body.description || ''),
          category: typeof body.category === 'string' ? body.category : '自定义',
          triggers: Array.isArray(body.triggers)
            ? body.triggers.map(String)
            : typeof body.triggers === 'string'
            ? body.triggers
                .split(/[,，]/)
                .map((x) => x.trim())
                .filter(Boolean)
            : [],
          body: String(body.body || body.systemPrompt || ''),
          rawMarkdown: rawMd || undefined,
          scope,
          workspaceDir: ws,
        });
        return sendJson(req, res, 200, {
          ok: true,
          skill: savedPkg.skill,
          safety: savedPkg.safety,
          ...buildSkillsPayload(ws),
        });
      }
      if (method === 'POST' && pathname === '/api/skills/install-marketplace') {
        const body = await readJsonBody(req);
        const slug = sanitizeSkillSlug(String(body.slug || ''));
        const tpl = RECOMMENDED_SKILL_MARKETPLACE.find((m) => m.slug === slug);
        if (!tpl) {
          return sendJson(req, res, 404, { ok: false, error: '未找到对应的推荐技能包' });
        }
        const ws =
          typeof body.workspaceDir === 'string'
            ? body.workspaceDir.trim()
            : db.getSetting<string>('workspaceDir', '');
        const scope = body.scope === 'workspace' ? 'workspace' : 'global';
        const savedPkg = saveSkillPackageToDisk(db, {
          slug: tpl.slug,
          displayName: tpl.displayName,
          description: tpl.description,
          category: tpl.category,
          triggers: tpl.triggers,
          body: tpl.body,
          scope,
          workspaceDir: ws,
        });
        return sendJson(req, res, 200, {
          ok: true,
          skill: savedPkg.skill,
          ...buildSkillsPayload(ws),
        });
      }
      if (method === 'POST' && pathname === '/api/skills/ai-generate') {
        const body = await readJsonBody(req);
        const requirement = String(body.requirement || body.prompt || '').trim();
        if (!requirement) {
          return sendJson(req, res, 400, { ok: false, error: '请描述您希望创建的技能用途与工作流程' });
        }
        const refId = String(body.modelRefId || '');
        const selectedMain = db.getSetting<string>('selectedModel', '');
        const model =
          (refId && refId !== 'auto' ? db.getModelById(refId) : null) ||
          (selectedMain ? db.getModelById(selectedMain) : null) ||
          db.listModels()[0] ||
          null;
        const sys = [
          '你是 WorkBuddy 标准 Agent Skill (SKILL.md) 架构专家。请根据用户的自然语言需求生成一份高质量、可直接落盘使用的 SKILL.md 技能包 JSON 草稿。',
          '必须严格只输出单个合法 JSON 对象（不要包裹在 markdown 代码块中），包含以下字段：',
          '{',
          '  "name": "英文小写连字符标识，如 contract-review",',
          '  "displayName": "中文技能显示名称（6~14字）",',
          '  "description": "一句话核心能力 + 明确触发时机（如：当用户提到XXX或YYY时触发）",',
          '  "category": "职场办公 | 研发工程 | 产品设计 | 数据分析 | 调研分析 | 前端设计",',
          '  "triggers": ["触发词1", "触发词2", "触发词3"],',
          '  "body": "Markdown 格式的标准作业流程（包含 ## 角色与目标、## 标准作业流程 (SOP) 分步规则、## 输出质量校验清单）"',
          '}',
        ].join('\n');
        const resAux = await runAuxiliaryCompletion(model, sys, requirement, 1600, logger);
        if (!resAux.ok || !resAux.text) {
          return sendJson(req, res, 200, {
            ok: false,
            error: resAux.error || 'AI 生成技能草稿失败，请检查模型连接',
          });
        }
        const cleanedJson = resAux.text
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();
        try {
          const parsed = JSON.parse(cleanedJson) as Record<string, unknown>;
          const slug = sanitizeSkillSlug(String(parsed.name || 'custom-skill')) || 'custom-skill';
          const displayName = String(parsed.displayName || slug);
          const description = String(parsed.description || requirement);
          const category = String(parsed.category || '自定义');
          const triggers = Array.isArray(parsed.triggers) ? parsed.triggers.map(String) : [];
          const bodyMd = String(parsed.body || `## 标准作业流程\n${requirement}`);
          const rawMarkdown = serializeSkillMarkdown({
            name: slug,
            displayName,
            description,
            category,
            triggers,
            body: bodyMd,
          });
          return sendJson(req, res, 200, {
            ok: true,
            draft: {
              name: slug,
              displayName,
              description,
              category,
              triggers,
              body: bodyMd,
              rawMarkdown,
            },
          });
        } catch {
          // Fallback if model returned raw SKILL.md directly instead of JSON
          const fallbackSlug = `custom-${Date.now().toString(36).slice(-4)}`;
          const rawMarkdown = resAux.text.startsWith('---')
            ? resAux.text
            : serializeSkillMarkdown({
                name: fallbackSlug,
                displayName: requirement.slice(0, 12),
                description: `${requirement.slice(0, 60)}。当用户提到相关场景时触发。`,
                category: '自定义',
                triggers: [],
                body: resAux.text,
              });
          return sendJson(req, res, 200, {
            ok: true,
            draft: {
              name: fallbackSlug,
              displayName: requirement.slice(0, 12),
              description: requirement.slice(0, 60),
              category: '自定义',
              triggers: [],
              body: resAux.text,
              rawMarkdown,
            },
          });
        }
      }
      if (method === 'PATCH' && pathname.startsWith('/api/skills/')) {
        const id = decodeURIComponent(pathname.slice('/api/skills/'.length));
        const body = await readJsonBody(req);
        const ws =
          typeof body.workspaceDir === 'string'
            ? body.workspaceDir.trim()
            : db.getSetting<string>('workspaceDir', '');
        if (typeof body.enabled === 'boolean') {
          setSkillEnabledState(db, id, body.enabled, ws);
        }
        return sendJson(req, res, 200, { ok: true, ...buildSkillsPayload(ws) });
      }
      if (method === 'DELETE' && pathname.startsWith('/api/skills/')) {
        const id = decodeURIComponent(pathname.slice('/api/skills/'.length));
        const wsParam = urlObj.searchParams.get('workspaceDir');
        const ws = wsParam !== null ? wsParam.trim() : db.getSetting<string>('workspaceDir', '');
        uninstallSkillPackage(db, id, ws);
        return sendJson(req, res, 200, { ok: true, ...buildSkillsPayload(ws) });
      }
      if (method === 'GET' && pathname === '/api/project-memory') {
        const wsParam = urlObj.searchParams.get('workspaceDir');
        const ws = wsParam !== null ? wsParam.trim() : db.getSetting<string>('workspaceDir', '');
        return sendJson(req, res, 200, readProjectMemory(ws));
      }
      if (method === 'PUT' && pathname === '/api/project-memory') {
        const body = await readJsonBody(req);
        const ws =
          typeof body.workspaceDir === 'string'
            ? body.workspaceDir.trim()
            : db.getSetting<string>('workspaceDir', '');
        if (!ws || !fs.existsSync(ws)) {
          return sendJson(req, res, 400, {
            ok: false,
            error: '当前处于「无项目」模式，请先选择一个本地项目文件夹后再保存项目记忆',
          });
        }
        const saved = writeProjectMemory(ws, String(body.content || ''));
        return sendJson(req, res, 200, { ok: true, ...saved });
      }

      // ---- MCP Servers (stdio / sse / streamableHttp + user global & project .workbuddy/mcp.json) ----
      if (method === 'GET' && pathname === '/api/mcp') {
        const wsParam = urlObj.searchParams.get('workspaceDir');
        const ws = wsParam !== null ? wsParam.trim() : db.getSetting<string>('workspaceDir', '');
        return sendJson(req, res, 200, {
          filePath: db.mcpJsonPath,
          servers: mcpManager.listAllServers(ws),
          statuses: mcpManager.getAllStatuses(ws),
        });
      }
      if (method === 'POST' && pathname === '/api/mcp') {
        const body = await readJsonBody(req);
        const ws =
          typeof body.workspaceDir === 'string'
            ? body.workspaceDir.trim()
            : db.getSetting<string>('workspaceDir', '');
        const scope = body.scope === 'project' ? 'project' : 'user';
        const rawTransport = String(body.transport || body.type || 'stdio');
        const transport =
          rawTransport === 'sse'
            ? 'sse'
            : rawTransport === 'streamableHttp' || rawTransport === 'http'
            ? 'streamableHttp'
            : 'stdio';
        const payload = {
          id: typeof body.id === 'string' ? body.id : undefined,
          name: String(body.name || ''),
          description: typeof body.description === 'string' ? body.description : undefined,
          transport: transport as 'stdio' | 'sse' | 'streamableHttp',
          scope: scope as 'user' | 'project',
          command: typeof body.command === 'string' ? body.command : undefined,
          args: Array.isArray(body.args) ? body.args.map(String) : [],
          env:
            body.env && typeof body.env === 'object'
              ? (body.env as Record<string, string>)
              : {},
          url: typeof body.url === 'string' ? body.url : undefined,
          headers:
            body.headers && typeof body.headers === 'object'
              ? (body.headers as Record<string, string>)
              : {},
          enabled: body.enabled !== false,
        };
        const saved =
          scope === 'project'
            ? db.upsertProjectMcpServer(ws, payload)
            : db.upsertMcpServer(payload, true);
        if (!saved.enabled) {
          mcpManager.disconnectServer(saved.id);
        }
        return sendJson(req, res, 200, {
          ok: true,
          server: saved,
          servers: mcpManager.listAllServers(ws),
          statuses: mcpManager.getAllStatuses(ws),
        });
      }
      if (method === 'POST' && pathname === '/api/mcp/import-json') {
        const body = await readJsonBody(req);
        const ws =
          typeof body.workspaceDir === 'string'
            ? body.workspaceDir.trim()
            : db.getSetting<string>('workspaceDir', '');
        const scope = body.scope === 'project' ? 'project' : 'user';
        const rawJson = typeof body.jsonText === 'string' ? body.jsonText.trim() : '';
        let parsedObj: unknown = body.mcpServers ? { mcpServers: body.mcpServers } : null;
        if (rawJson) {
          try {
            parsedObj = JSON.parse(rawJson);
          } catch (e) {
            return sendJson(req, res, 400, {
              ok: false,
              error: `JSON 语法错误：${e instanceof Error ? e.message : String(e)}`,
            });
          }
        }
        const parsedList = db.parseMcpJsonMap(parsedObj, scope);
        if (parsedList.length === 0) {
          return sendJson(req, res, 400, {
            ok: false,
            error: '未解析到有效的 MCP 服务配置，请确认包含 mcpServers 对象及 command 或 url 字段',
          });
        }
        for (const item of parsedList) {
          if (scope === 'project') {
            db.upsertProjectMcpServer(ws, item);
          } else {
            db.upsertMcpServer(item, false);
          }
        }
        if (scope === 'user') db.writeMcpToJsonFile();
        return sendJson(req, res, 200, {
          ok: true,
          importedCount: parsedList.length,
          servers: mcpManager.listAllServers(ws),
          statuses: mcpManager.getAllStatuses(ws),
        });
      }
      if (method === 'POST' && pathname === '/api/mcp/reload') {
        const ws = db.getSetting<string>('workspaceDir', '');
        db.syncMcpFromJsonFile();
        return sendJson(req, res, 200, {
          ok: true,
          servers: mcpManager.listAllServers(ws),
          statuses: mcpManager.getAllStatuses(ws),
        });
      }
      if (method === 'POST' && pathname.startsWith('/api/mcp/') && pathname.endsWith('/connect')) {
        const id = decodeURIComponent(
          pathname.slice('/api/mcp/'.length, pathname.length - '/connect'.length)
        );
        const ws = db.getSetting<string>('workspaceDir', '');
        const status = await mcpManager.connectServer(id, ws);
        return sendJson(req, res, 200, {
          ok: status.connected,
          status,
          statuses: mcpManager.getAllStatuses(ws),
        });
      }
      if (method === 'POST' && pathname.startsWith('/api/mcp/') && pathname.endsWith('/test-tool')) {
        const id = decodeURIComponent(
          pathname.slice('/api/mcp/'.length, pathname.length - '/test-tool'.length)
        );
        const body = await readJsonBody(req);
        const ws = db.getSetting<string>('workspaceDir', '');
        const toolName = String(body.toolName || '');
        const args =
          body.args && typeof body.args === 'object'
            ? (body.args as Record<string, unknown>)
            : {};
        const result = await mcpManager.testInvokeTool(id, toolName, args, ws);
        return sendJson(req, res, 200, {
          ...result,
          statuses: mcpManager.getAllStatuses(ws),
        });
      }
      if (method === 'DELETE' && pathname.startsWith('/api/mcp/')) {
        const id = decodeURIComponent(pathname.slice('/api/mcp/'.length));
        const wsParam = urlObj.searchParams.get('workspaceDir');
        const ws = wsParam !== null ? wsParam.trim() : db.getSetting<string>('workspaceDir', '');
        const existing = mcpManager.findServer(id, ws);
        mcpManager.disconnectServer(id);
        if (existing?.scope === 'project' && ws) {
          db.deleteProjectMcpServer(ws, id);
        } else {
          db.deleteMcpServer(id);
        }
        return sendJson(req, res, 200, {
          ok: true,
          servers: mcpManager.listAllServers(ws),
          statuses: mcpManager.getAllStatuses(ws),
        });
      }

      // ---- Local Knowledge Base (RAG) ----
      if (method === 'GET' && pathname === '/api/knowledge/docs') {
        return sendJson(req, res, 200, { docs: db.listKnowledgeDocs() });
      }
      if (method === 'GET' && pathname === '/api/knowledge/search') {
        const q = urlObj.searchParams.get('q') || '';
        const topK = Number(urlObj.searchParams.get('topK') || 8);
        return sendJson(req, res, 200, {
          query: q,
          hits: searchKnowledgeBase(db, q, topK),
        });
      }
      if (method === 'POST' && pathname === '/api/knowledge/index-note') {
        const body = await readJsonBody(req);
        const title = String(body.title || '').trim();
        const content = String(body.content || '').trim();
        if (!title || !content) {
          return sendJson(req, res, 400, { error: '请填写知识条目名称与正文内容' });
        }
        const resIdx = indexTextDocument(db, {
          title,
          content,
          sourceType: 'note',
        });
        return sendJson(req, res, 200, {
          ok: true,
          doc: resIdx.doc,
          docs: db.listKnowledgeDocs(),
        });
      }
      if (method === 'POST' && pathname === '/api/knowledge/index-file') {
        const body = await readJsonBody(req);
        const fp = String(body.filePath || '').trim();
        const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : undefined;
        // Support either real disk filePath or browser-uploaded { title, content }
        if (typeof body.content === 'string' && body.content.trim() && (!fp || !fs.existsSync(fp))) {
          const resIdx = indexTextDocument(db, {
            title: title || path.basename(fp || 'document.txt'),
            content: body.content,
            filePath: fp || undefined,
            sourceType: 'file',
          });
          return sendJson(req, res, 200, {
            ok: true,
            doc: resIdx.doc,
            skipped: resIdx.skipped,
            docs: db.listKnowledgeDocs(),
          });
        }
        const indexed = indexLocalFile(db, fp, 'file', title);
        return sendJson(req, res, indexed.ok ? 200 : 400, {
          ...indexed,
          docs: db.listKnowledgeDocs(),
        });
      }
      if (method === 'POST' && pathname === '/api/knowledge/index-folder') {
        const body = await readJsonBody(req);
        const dir =
          (typeof body.dirPath === 'string' && body.dirPath.trim()) ||
          db.getSetting<string>('workspaceDir', '');
        if (!dir || !fs.existsSync(dir)) {
          return sendJson(req, res, 400, {
            ok: false,
            error: '当前处于「无项目」模式，请先选择要索引的本地项目文件夹',
            docs: db.listKnowledgeDocs(),
          });
        }
        const summary = indexWorkspaceFolder(db, dir);
        return sendJson(req, res, 200, {
          ok: true,
          ...summary,
          docs: db.listKnowledgeDocs(),
        });
      }
      if (method === 'DELETE' && pathname.startsWith('/api/knowledge/docs/')) {
        const id = decodeURIComponent(pathname.slice('/api/knowledge/docs/'.length));
        db.deleteKnowledgeDoc(id);
        return sendJson(req, res, 200, { ok: true, docs: db.listKnowledgeDocs() });
      }

      // ---- Groups ----
      if (method === 'GET' && pathname === '/api/groups') {
        return sendJson(req, res, 200, db.listGroups());
      }
      if (method === 'POST' && pathname === '/api/groups') {
        const body = await readJsonBody(req);
        const grp = db.createGroup(String(body.name || '未命名分组'), {
          folders: Array.isArray(body.folders) ? body.folders.map(String) : undefined,
          primaryFolder:
            typeof body.primaryFolder === 'string'
              ? body.primaryFolder
              : body.primaryFolder === null
              ? null
              : undefined,
          pinned: typeof body.pinned === 'boolean' ? body.pinned : undefined,
        });
        return sendJson(req, res, 200, grp);
      }
      if (method === 'POST' && pathname === '/api/groups/reorder') {
        const body = await readJsonBody(req);
        const ids = Array.isArray(body.orderedIds) ? body.orderedIds.map(String) : [];
        const groups = db.reorderGroups(ids);
        return sendJson(req, res, 200, { ok: true, groups });
      }
      if (method === 'PATCH' && pathname.startsWith('/api/groups/')) {
        const id = decodeURIComponent(pathname.slice('/api/groups/'.length));
        const body = await readJsonBody(req);
        const updated = db.updateGroup(id, {
          name: typeof body.name === 'string' ? body.name : undefined,
          folders: Array.isArray(body.folders) ? body.folders.map(String) : undefined,
          primaryFolder:
            body.primaryFolder !== undefined
              ? typeof body.primaryFolder === 'string'
                ? body.primaryFolder
                : null
              : undefined,
          pinned: typeof body.pinned === 'boolean' ? body.pinned : undefined,
          sortOrder: typeof body.sortOrder === 'number' ? body.sortOrder : undefined,
          collapsed: typeof body.collapsed === 'boolean' ? body.collapsed : undefined,
        });
        return sendJson(req, res, 200, { ok: Boolean(updated), group: updated });
      }
      if (method === 'DELETE' && pathname.startsWith('/api/groups/')) {
        const id = decodeURIComponent(pathname.slice('/api/groups/'.length));
        db.deleteGroup(id);
        return sendJson(req, res, 200, { ok: true });
      }

      // ---- Tasks & Full-Text Search ----
      if (method === 'GET' && pathname === '/api/tasks/search') {
        const q = urlObj.searchParams.get('q') || '';
        return sendJson(req, res, 200, { results: db.searchTasks(q) });
      }
      if (method === 'GET' && pathname === '/api/tasks') {
        return sendJson(req, res, 200, db.listTasks());
      }
      if (method === 'POST' && pathname === '/api/tasks') {
        const body = await readJsonBody(req);
        const task = db.createTask(
          typeof body.title === 'string' && body.title.trim() ? body.title.trim() : '新对话任务',
          typeof body.groupId === 'string' ? body.groupId : null,
          {
            assistantId: typeof body.assistantId === 'string' ? body.assistantId : undefined,
            assistantName: typeof body.assistantName === 'string' ? body.assistantName : undefined,
            assistantSystemPrompt:
              typeof body.assistantSystemPrompt === 'string'
                ? body.assistantSystemPrompt
                : undefined,
            workspaceDir: typeof body.workspaceDir === 'string' ? body.workspaceDir : undefined,
          }
        );
        return sendJson(req, res, 200, task);
      }
      if (method === 'POST' && pathname.endsWith('/compact') && pathname.startsWith('/api/tasks/')) {
        const taskId = decodeURIComponent(
          pathname.slice('/api/tasks/'.length, pathname.length - '/compact'.length)
        );
        const body = await readJsonBody(req);
        const modelRefId = typeof body.modelRefId === 'string' ? body.modelRefId : undefined;
        const keepRecent = typeof body.keepRecent === 'number' ? body.keepRecent : 2;
        const result = await compactTaskContext(db, taskId, modelRefId, keepRecent);
        return sendJson(req, res, 200, {
          ...result,
          usageSummary: db.getUsageSummary(),
        });
      }
      if (method === 'DELETE' && pathname.endsWith('/summary') && pathname.startsWith('/api/tasks/')) {
        const taskId = decodeURIComponent(
          pathname.slice('/api/tasks/'.length, pathname.length - '/summary'.length)
        );
        db.updateTask(taskId, {
          contextSummary: null,
          compactedBeforeTs: 0,
          compactedCount: 0,
        });
        return sendJson(req, res, 200, { ok: true, task: db.getTask(taskId) });
      }
      if (method === 'POST' && pathname.endsWith('/truncate') && pathname.startsWith('/api/tasks/')) {
        const taskId = decodeURIComponent(
          pathname.slice('/api/tasks/'.length, pathname.length - '/truncate'.length)
        );
        const body = await readJsonBody(req);
        db.truncateMessagesFrom(taskId, String(body.fromMessageId || ''));
        return sendJson(req, res, 200, { ok: true, task: db.getTask(taskId) });
      }
      if (method === 'PATCH' && pathname.startsWith('/api/tasks/')) {
        const id = decodeURIComponent(pathname.slice('/api/tasks/'.length));
        const body = await readJsonBody(req);
        db.updateTask(id, {
          title: typeof body.title === 'string' ? body.title : undefined,
          groupId:
            body.groupId !== undefined ? (body.groupId ? String(body.groupId) : null) : undefined,
          pinned: typeof body.pinned === 'boolean' ? body.pinned : undefined,
          archived: typeof body.archived === 'boolean' ? body.archived : undefined,
          pinOrder: typeof body.pinOrder === 'number' ? body.pinOrder : undefined,
          status:
            typeof body.status === 'string'
              ? (body.status as 'idle' | 'running' | 'unread' | 'done')
              : undefined,
          assistantId:
            body.assistantId !== undefined
              ? body.assistantId
                ? String(body.assistantId)
                : null
              : undefined,
          assistantName:
            body.assistantName !== undefined
              ? body.assistantName
                ? String(body.assistantName)
                : null
              : undefined,
          assistantSystemPrompt:
            body.assistantSystemPrompt !== undefined
              ? body.assistantSystemPrompt
                ? String(body.assistantSystemPrompt)
                : null
              : undefined,
          plan:
            body.plan !== undefined ? (body.plan as DbTaskPlan | null) : undefined,
          workspaceDir:
            body.workspaceDir !== undefined
              ? typeof body.workspaceDir === 'string'
                ? body.workspaceDir.trim()
                : null
              : undefined,
        });
        return sendJson(req, res, 200, { ok: true, task: db.getTask(id) });
      }
      if (method === 'DELETE' && pathname.startsWith('/api/tasks/')) {
        const id = decodeURIComponent(pathname.slice('/api/tasks/'.length));
        db.deleteTask(id);
        return sendJson(req, res, 200, { ok: true });
      }

      // ---- Messages ----
      if (method === 'PATCH' && pathname.startsWith('/api/messages/')) {
        const id = decodeURIComponent(pathname.slice('/api/messages/'.length));
        const body = await readJsonBody(req);
        db.updateMessagePatch(id, {
          thinkingExpanded:
            typeof body.thinkingExpanded === 'boolean' ? body.thinkingExpanded : undefined,
          feedback:
            body.feedback !== undefined ? (body.feedback as 'up' | 'down' | null) : undefined,
        });
        return sendJson(req, res, 200, { ok: true });
      }
      if (method === 'DELETE' && pathname.startsWith('/api/messages/')) {
        const id = decodeURIComponent(pathname.slice('/api/messages/'.length));
        db.deleteMessage(id);
        return sendJson(req, res, 200, { ok: true });
      }

      // ---- Real SSE Chat Stream + Tools + MCP ----
      if (method === 'POST' && pathname === '/api/chat/stream') {
        const body = await readJsonBody(req);
        const requestId = String(body.requestId || `req-${Date.now()}`);

        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          ...corsHeaders(req),
        });

        const sendSse = (data: unknown) => {
          if (!res.writableEnded) {
            res.write(`data: ${JSON.stringify(data)}\n\n`);
          }
        };

        req.on('close', () => {
          if (!res.writableEnded) {
            abortRuntimeStream(requestId);
          }
        });

        const turnInput: ChatTurnInput = {
          requestId,
          taskId: String(body.taskId || ''),
          userText: String(body.userText || ''),
          modelRefId: String(body.modelRefId || ''),
          auxiliaryModelRefId:
            typeof body.auxiliaryModelRefId === 'string' ? body.auxiliaryModelRefId : 'auto',
          permissionMode: String(body.permissionMode || 'ask') as 'readonly' | 'ask' | 'full',
          agentMode:
            body.agentMode === 'plan' || body.agentMode === 'goal' ? body.agentMode : undefined,
          workspaceDir:
            typeof body.workspaceDir === 'string' ? body.workspaceDir.trim() : undefined,
          activeConnectors: Array.isArray(body.activeConnectors)
            ? body.activeConnectors.map(String)
            : undefined,
          enableTools: body.enableTools !== false,
          deepThinkingEnabled: body.deepThinkingEnabled !== false,
          thinkingIntensity:
            body.thinkingIntensity === 'off' ||
            body.thinkingIntensity === 'low' ||
            body.thinkingIntensity === 'high' ||
            body.thinkingIntensity === 'max'
              ? body.thinkingIntensity
              : undefined,
          autoExpandThinking: body.autoExpandThinking !== false,
          temperature: typeof body.temperature === 'number' ? body.temperature : 0.7,
          customSystemPrompt:
            typeof body.customSystemPrompt === 'string' ? body.customSystemPrompt : undefined,
          extraSystemPrompt:
            typeof body.extraSystemPrompt === 'string' ? body.extraSystemPrompt : undefined,
          skillCommand: typeof body.skillCommand === 'string' ? body.skillCommand : undefined,
          skillSystemPrompt:
            typeof body.skillSystemPrompt === 'string' ? body.skillSystemPrompt : undefined,
          contextFiles: Array.isArray(body.contextFiles)
            ? (body.contextFiles as Array<{ name: string; path: string; content: string }>)
            : undefined,
        };

        const { userMessage, assistantMessage } = await executeRealChatTurn(
          db,
          turnInput,
          sendSse,
          logger,
          mcpManager
        );
        sendSse({
          requestId,
          type: 'persisted',
          userMessage,
          assistantMessage,
          usageSummary: db.getUsageSummary(),
        });
        res.end();
        return;
      }

      if (method === 'POST' && pathname === '/api/chat/abort') {
        const body = await readJsonBody(req);
        const reqId = String(body.requestId || '');
        if (reqId) rejectPendingApprovalsForRequest(reqId);
        const ok = abortRuntimeStream(reqId);
        return sendJson(req, res, 200, { ok });
      }

      if (method === 'POST' && pathname === '/api/tools/approve') {
        const body = await readJsonBody(req);
        const ok = resolveToolApproval(String(body.callId || ''), Boolean(body.approved));
        return sendJson(req, res, 200, { ok });
      }

      // ---- Auxiliary Model Endpoints ----
      if (method === 'POST' && pathname === '/api/aux/enhance') {
        const body = await readJsonBody(req);
        const refId = String(body.modelRefId || '');
        const selectedMain = db.getSetting<string>('selectedModel', '');
        const model =
          (refId && refId !== 'auto' ? db.getModelById(refId) : null) ||
          (selectedMain ? db.getModelById(selectedMain) : null) ||
          db.listModels()[0] ||
          null;
        const result = await runAuxiliaryCompletion(
          model,
          '你是提示词润色专家。将用户的简短输入改写为清晰、具体、结构化的中文提示词，直接输出润色后的内容，不加多余寒暄。',
          String(body.prompt || ''),
          1024,
          logger
        );
        if (result.usage && result.usage.totalTokens > 0 && model) {
          db.recordUsage({
            model: `${model.displayName} · ${model.vendorName} (润色)`,
            ...result.usage,
          });
        }
        return sendJson(req, res, 200, {
          ok: result.ok,
          enhanced: result.ok ? result.text : String(body.prompt || ''),
          error: result.error,
        });
      }

      if (method === 'POST' && pathname === '/api/aux/extract-memory') {
        const body = await readJsonBody(req);
        const refId = String(body.modelRefId || '');
        const selectedMain = db.getSetting<string>('selectedModel', '');
        const model =
          (refId && refId !== 'auto' ? db.getModelById(refId) : null) ||
          (selectedMain ? db.getModelById(selectedMain) : null) ||
          db.listModels()[0] ||
          null;
        const raw = String(body.text || '').replace(/```[\s\S]*?```/g, '').trim();
        const result = await runAuxiliaryCompletion(
          model,
          '你是长期记忆提炼助手。请从给定对话片段中提炼出一条值得长期记住的简洁中文偏好或项目约定（不超过45字），只输出单句本身。',
          raw.slice(0, 1200),
          512,
          logger
        );
        const memText = result.ok ? result.text : raw.slice(0, 72);
        const category: '偏好' | '项目' | '规范' =
          /规范|代码|风格|TypeScript/.test(memText)
            ? '规范'
            : /项目|系统|目录|版本/.test(memText)
            ? '项目'
            : '偏好';
        const saved = memText ? db.addMemory(memText, category) : null;
        return sendJson(req, res, 200, { ok: Boolean(saved), memory: saved });
      }

      // ---- Memories ----
      if (method === 'GET' && pathname === '/api/memories') {
        return sendJson(req, res, 200, db.listMemories());
      }
      if (method === 'POST' && pathname === '/api/memories') {
        const body = await readJsonBody(req);
        const item = db.addMemory(
          String(body.content || ''),
          String(body.category || '偏好') as '偏好' | '项目' | '规范'
        );
        return sendJson(req, res, 200, item);
      }
      if (method === 'PATCH' && pathname.startsWith('/api/memories/')) {
        const id = decodeURIComponent(pathname.slice('/api/memories/'.length));
        const body = await readJsonBody(req);
        db.toggleMemory(id, Boolean(body.enabled));
        return sendJson(req, res, 200, { ok: true });
      }
      if (method === 'DELETE' && pathname.startsWith('/api/memories/')) {
        const id = decodeURIComponent(pathname.slice('/api/memories/'.length));
        db.deleteMemory(id);
        return sendJson(req, res, 200, { ok: true });
      }

      // ---- Assistants ----
      if (method === 'GET' && pathname === '/api/assistants') {
        return sendJson(req, res, 200, db.listAssistants());
      }
      if (method === 'POST' && pathname === '/api/assistants') {
        const body = await readJsonBody(req);
        const item = db.addAssistant({
          name: String(body.name || ''),
          tagline: String(body.tagline || ''),
          systemPrompt: String(body.systemPrompt || ''),
        });
        return sendJson(req, res, 200, item);
      }
      if (method === 'PATCH' && pathname.startsWith('/api/assistants/')) {
        const id = decodeURIComponent(pathname.slice('/api/assistants/'.length));
        const body = await readJsonBody(req);
        const updated = db.updateAssistant(id, {
          name: typeof body.name === 'string' ? body.name : undefined,
          tagline: typeof body.tagline === 'string' ? body.tagline : undefined,
          systemPrompt: typeof body.systemPrompt === 'string' ? body.systemPrompt : undefined,
        });
        return sendJson(req, res, 200, { ok: Boolean(updated), assistant: updated });
      }
      if (method === 'DELETE' && pathname.startsWith('/api/assistants/')) {
        const id = decodeURIComponent(pathname.slice('/api/assistants/'.length));
        db.deleteAssistant(id);
        return sendJson(req, res, 200, { ok: true });
      }

      // ---- Scheduled Jobs ----
      if (method === 'GET' && pathname === '/api/jobs') {
        return sendJson(req, res, 200, db.listScheduledJobs());
      }
      if (method === 'POST' && pathname === '/api/jobs') {
        const body = await readJsonBody(req);
        const job = db.addScheduledJob({
          name: String(body.name || ''),
          prompt: String(body.prompt || ''),
          scheduleType:
            body.scheduleType === 'daily' || body.scheduleType === 'weekly'
              ? body.scheduleType
              : 'interval',
          intervalMinutes: Number(body.intervalMinutes || 60),
          cronTime: typeof body.cronTime === 'string' ? body.cronTime : undefined,
          weekday: typeof body.weekday === 'number' ? body.weekday : undefined,
          scheduleLabel: String(body.scheduleLabel || '每 60 分钟'),
          workspaceDir: typeof body.workspaceDir === 'string' ? body.workspaceDir : undefined,
          permissionMode: body.permissionMode === 'full' ? 'full' : 'readonly',
          modelRefId: typeof body.modelRefId === 'string' ? body.modelRefId : undefined,
        });
        return sendJson(req, res, 200, job);
      }
      if (method === 'PATCH' && pathname.startsWith('/api/jobs/')) {
        const id = decodeURIComponent(pathname.slice('/api/jobs/'.length));
        const body = await readJsonBody(req);
        db.updateScheduledJob(id, {
          enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
          lastRunAt: typeof body.lastRunAt === 'number' ? body.lastRunAt : undefined,
          nextRunAt:
            body.nextRunAt !== undefined ? (body.nextRunAt ? Number(body.nextRunAt) : null) : undefined,
          lastTaskId:
            body.lastTaskId !== undefined
              ? body.lastTaskId
                ? String(body.lastTaskId)
                : null
              : undefined,
          permissionMode:
            body.permissionMode === 'full' || body.permissionMode === 'readonly'
              ? body.permissionMode
              : undefined,
          workspaceDir:
            body.workspaceDir !== undefined
              ? body.workspaceDir
                ? String(body.workspaceDir)
                : null
              : undefined,
          modelRefId:
            body.modelRefId !== undefined
              ? body.modelRefId
                ? String(body.modelRefId)
                : null
              : undefined,
        });
        return sendJson(req, res, 200, { ok: true });
      }
      if (method === 'DELETE' && pathname.startsWith('/api/jobs/')) {
        const id = decodeURIComponent(pathname.slice('/api/jobs/'.length));
        db.deleteScheduledJob(id);
        return sendJson(req, res, 200, { ok: true });
      }

      // ---- Artifacts ----
      if (method === 'POST' && pathname === '/api/artifacts') {
        const body = await readJsonBody(req);
        const saved = db.saveArtifactToDisk({
          taskId: String(body.taskId || ''),
          messageId: typeof body.messageId === 'string' ? body.messageId : undefined,
          title: String(body.title || 'artifact.html'),
          language:
            body.language === 'svg' || body.language === 'markdown' || body.language === 'code'
              ? body.language
              : 'html',
          code: String(body.code || ''),
        });
        return sendJson(req, res, 200, saved);
      }

      // ---- Usage & Workspace ----
      if (method === 'GET' && pathname === '/api/usage') {
        return sendJson(req, res, 200, db.getUsageSummary());
      }
      if (method === 'GET' && pathname === '/api/workspace/files') {
        const dirParam = urlObj.searchParams.get('dir');
        const dir = dirParam !== null ? dirParam.trim() : db.getSetting<string>('workspaceDir', '');
        return sendJson(req, res, 200, listWorkspaceFilesSync(dir));
      }
      if (method === 'POST' && pathname === '/api/workspace/read') {
        const body = await readJsonBody(req);
        const fp = String(body.filePath || '');
        if (!fp || !fs.existsSync(fp)) return sendJson(req, res, 404, { error: '文件不存在' });
        const content = fs.readFileSync(fp, 'utf-8').slice(0, 45000);
        return sendJson(req, res, 200, { name: path.basename(fp), path: fp, content });
      }

      // ---- Backup Export / Import / Reset ----
      if (method === 'GET' && pathname === '/api/backup/export') {
        return sendJson(req, res, 200, db.exportFullSnapshot());
      }
      if (method === 'POST' && pathname === '/api/backup/import') {
        const body = await readJsonBody(req);
        const summary = db.importFullSnapshot(body);
        return sendJson(req, res, 200, { ok: true, ...summary });
      }
      if (method === 'POST' && pathname === '/api/backup/reset') {
        db.resetAllData();
        return sendJson(req, res, 200, { ok: true });
      }

      return sendJson(req, res, 404, { error: `Not Found: ${method} ${pathname}` });
    } catch (err: unknown) {
      return sendJson(req, res, 500, {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  const startPort = options?.preferredPort || 18789;
  const boundPort = await new Promise<number>((resolve, reject) => {
    let attempt = startPort;
    const tryListen = () => {
      server.once('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE' && attempt < startPort + 20) {
          attempt++;
          tryListen();
        } else {
          reject(err);
        }
      });
      server.listen(attempt, '127.0.0.1', () => {
        resolve(attempt);
      });
    };
    tryListen();
  });

  logger.info('server', 'HTTP/SSE backend listening', { port: boundPort });

  return {
    port: boundPort,
    baseUrl: `http://127.0.0.1:${boundPort}`,
    db,
    logger,
    mcpManager,
    close: async () => {
      clearInterval(schedulerTimer);
      mcpManager.disconnectAll();
      db.flushPersist();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        if (typeof server.closeAllConnections === 'function') {
          server.closeAllConnections();
        }
      });
    },
  };
}
