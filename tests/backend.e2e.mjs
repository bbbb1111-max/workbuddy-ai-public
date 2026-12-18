import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { startWorkBuddyBackend } = require('../dist-electron/server/httpServer.js');
const { estimateTokens } = require('../dist-electron/server/contextManager.js');

const cleanupFns = [];

afterEach(async () => {
  while (cleanupFns.length > 0) {
    const fn = cleanupFns.pop();
    try {
      await fn();
    } catch {
      // best effort cleanup
    }
  }
});

function createTempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  cleanupFns.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function startUpstreamServer(handler) {
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    await handler(req, res, body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  cleanupFns.push(() => new Promise((resolve) => server.close(() => resolve())));
  return { server, port, baseUrl: `http://127.0.0.1:${port}/v1` };
}

async function bootBackend(baseDir, preferredPort = 21000 + Math.floor(Math.random() * 5000)) {
  const handle = await startWorkBuddyBackend({ preferredPort, baseDir });
  cleanupFns.push(() => handle.close());
  return handle;
}

async function jfetch(base, pathname, init) {
  const res = await fetch(`${base}${pathname}`, init);
  assert.equal(res.status, 200, `Expected HTTP 200 for ${pathname}`);
  return res.json();
}

describe('WorkBuddy Real SQLite & HTTP/SSE Backend E2E', () => {
  it('creates real SQLite 3 database, enforces zero demo data, and persists across restart', async () => {
    const tmpDir = createTempDir('wb-test-db-');
    const backend1 = await bootBackend(tmpDir);

    const health = await jfetch(backend1.baseUrl, '/api/health');
    assert.equal(health.ok, true);
    assert.ok(fs.existsSync(health.dbPath));
    const header = fs.readFileSync(health.dbPath).subarray(0, 15).toString('utf8');
    assert.equal(header, 'SQLite format 3');

    const boot0 = await jfetch(backend1.baseUrl, '/api/bootstrap');
    assert.equal(boot0.tasks.length, 0);
    assert.equal(boot0.scheduledJobs.length, 0);
    assert.equal(boot0.usage.totalTokens, 0);

    const grp = await jfetch(backend1.baseUrl, '/api/groups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '研发项目' }),
    });
    const task = await jfetch(backend1.baseUrl, '/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '测试持久化任务', groupId: grp.id }),
    });
    await jfetch(backend1.baseUrl, '/api/memories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '始终输出严格 TypeScript 类型', category: '规范' }),
    });
    await jfetch(backend1.baseUrl, '/api/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'm1',
        modelId: 'deepseek-reasoner',
        displayName: 'DeepSeek-R1',
        vendorId: 'deepseek',
        vendorName: 'DeepSeek',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-dummy',
        contextWindow: 65536,
        maxOutputTokens: 8192,
      }),
    });
    assert.ok(fs.existsSync(path.join(tmpDir, 'models.json')));

    // Restart backend on a fresh port reading the exact same SQLite file
    await backend1.close();
    const backend2 = await bootBackend(tmpDir);
    const bootAfter = await jfetch(backend2.baseUrl, '/api/bootstrap');

    assert.equal(bootAfter.groups.length, 1);
    assert.equal(bootAfter.tasks.length, 1);
    assert.equal(bootAfter.tasks[0].id, task.id);
    assert.equal(bootAfter.memories.length, 1);
    const persistedModel = bootAfter.models.find((m) => m.id === 'm1');
    assert.ok(persistedModel);
    assert.equal(persistedModel.contextWindow, 65536);
    assert.equal(persistedModel.maxOutputTokens, 8192);
  });

  it('enforces 8K context budget, truncates oversized files, auto-compacts and supports manual compact/restore', async () => {
    const tmpDir = createTempDir('wb-test-ctx-');
    const capturedPayloads = [];

    const upstream = await startUpstreamServer(async (_req, res, body) => {
      if (!body.stream) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [
              { message: { content: '【压缩摘要】核心目标为订单对账服务与增量哈希校验，待补全超时重试。' } },
            ],
            usage: { prompt_tokens: 900, completion_tokens: 40, total_tokens: 940 },
          })
        );
        return;
      }
      capturedPayloads.push(body);
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write(
        `data: ${JSON.stringify({ choices: [{ delta: { content: '基于压缩后的上下文继续处理。' } }] })}\n\n`
      );
      res.write(
        `data: ${JSON.stringify({ usage: { prompt_tokens: 1500, completion_tokens: 20, total_tokens: 1520 } })}\n\n`
      );
      res.write('data: [DONE]\n\n');
      res.end();
    });

    const backend = await bootBackend(tmpDir);
    await jfetch(backend.baseUrl, '/api/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'm-8k',
        modelId: 'small-8k',
        displayName: 'Small-8K',
        vendorId: 'custom',
        vendorName: 'Test',
        baseUrl: upstream.baseUrl,
        apiKey: 'sk-test',
        contextWindow: 8192,
        maxOutputTokens: 2048,
      }),
    });

    const task = await jfetch(backend.baseUrl, '/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '窗口压测' }),
    });

    const filler = '订单对账流水核验日志记录：字段一致性检查与重试队列状态汇总。'.repeat(42);
    const now = Date.now();
    for (let i = 0; i < 6; i++) {
      backend.db.upsertMessage({
        id: `hist-${i}`,
        taskId: task.id,
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: `[第${i + 1}条] ${filler}`,
        createdAt: now - (10 - i) * 1000,
      });
    }

    const hugeFile = 'const record = "oversized context file payload line";\n'.repeat(400);
    const sseRes = await fetch(`${backend.baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'req-ctx-e2e',
        taskId: task.id,
        userText: '请结合大文件设计重试策略',
        modelRefId: 'custom:m-8k',
        permissionMode: 'readonly',
        workspaceDir: process.cwd(),
        enableTools: true,
        deepThinkingEnabled: false,
        autoExpandThinking: false,
        temperature: 0.5,
        contextFiles: [{ name: 'huge.ts', path: 'd:/huge.ts', content: hugeFile }],
      }),
    });

    const events = (await sseRes.text())
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => JSON.parse(l.slice(5).trim()));

    const compactEv = events.find((e) => e.type === 'context_compacted');
    assert.ok(compactEv, 'Must emit context_compacted');
    assert.ok(compactEv.savedTokens > 1000);

    const sent = capturedPayloads[0];
    assert.ok(sent.max_tokens >= 512 && sent.max_tokens <= 2048);
    assert.ok(sent.messages[0].content.includes('早期对话压缩摘要'));
    assert.ok(sent.messages[sent.messages.length - 1].content.includes('已按上下文预算截断'));

    const sentTokens = sent.messages.reduce((s, m) => s + estimateTokens(m.content || '') + 4, 0);
    assert.ok(sentTokens <= 8192 - 2048, `Sent tokens ${sentTokens} exceeded input budget`);

    // Clear summary & re-compact manually
    const cleared = await jfetch(backend.baseUrl, `/api/tasks/${encodeURIComponent(task.id)}/summary`, {
      method: 'DELETE',
    });
    assert.equal(cleared.ok, true);
    assert.ok(!cleared.task.contextSummary);

    const manual = await jfetch(backend.baseUrl, `/api/tasks/${encodeURIComponent(task.id)}/compact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modelRefId: 'custom:m-8k', keepRecent: 2 }),
    });
    assert.equal(manual.ok, true);
    assert.ok(manual.savedTokens > 1500);
  });

  it('preserves reasoning across tool calls, executes mandatory synthesis turn, and captures written HTML artifacts', async () => {
    const tmpDir = createTempDir('wb-test-synth-');
    const tmpWs = createTempDir('wb-test-ws-');
    let streamTurn = 0;
    let sawReasoningPreserved = false;
    let sawSynthesisWithoutTools = false;
    let sawAuxDisableThinking = false;

    const upstream = await startUpstreamServer(async (_req, res, body) => {
      if (!body.stream) {
        if (body.enable_thinking === false) sawAuxDisableThinking = true;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [{ message: { content: '鹈鹕骑车动画网页' } }],
            usage: { prompt_tokens: 18, completion_tokens: 8, total_tokens: 26 },
          })
        );
        return;
      }

      streamTurn++;
      if (streamTurn === 2) {
        const prevAsst = (body.messages || []).find(
          (m) => m.role === 'assistant' && Array.isArray(m.tool_calls)
        );
        if (prevAsst && prevAsst.reasoning_content === '同回合思考链路') {
          sawReasoningPreserved = true;
        }
      }

      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      if (!body.tools) {
        sawSynthesisWithoutTools = true;
        res.write(
          `data: ${JSON.stringify({ choices: [{ delta: { content: '全部操作完成，已生成 demo.html。' } }] })}\n\n`
        );
      } else if (streamTurn === 1) {
        res.write(
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  reasoning_content: '同回合思考链路',
                  content: '先写入演示网页。',
                  tool_calls: [
                    {
                      index: 0,
                      id: 'call_write_demo',
                      function: {
                        name: 'write_local_file',
                        arguments: JSON.stringify({
                          filePath: 'demo.html',
                          content: '<!DOCTYPE html><html><body><h1>OK</h1></body></html>',
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          })}\n\n`
        );
      } else {
        res.write(
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: `call_ls_${streamTurn}`,
                      function: { name: 'list_workspace_files', arguments: '{}' },
                    },
                  ],
                },
              },
            ],
          })}\n\n`
        );
      }
      res.write(
        `data: ${JSON.stringify({ usage: { prompt_tokens: 90, completion_tokens: 20, total_tokens: 110 } })}\n\n`
      );
      res.write('data: [DONE]\n\n');
      res.end();
    });

    const backend = await bootBackend(tmpDir);
    await jfetch(backend.baseUrl, '/api/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'ds-synth',
        modelId: 'deepseek-flash',
        displayName: 'deepseek-flash',
        vendorId: 'deepseek',
        vendorName: 'DeepSeek',
        baseUrl: upstream.baseUrl,
        apiKey: 'sk-test',
        contextWindow: 65536,
        maxOutputTokens: 8192,
      }),
    });

    const task = await jfetch(backend.baseUrl, '/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '新对话任务' }),
    });

    const sseRes = await fetch(`${backend.baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'req-synth-e2e',
        taskId: task.id,
        userText: '请帮我制作一个鹈鹕骑自行车的动画网页，提供暂停/开始按钮',
        modelRefId: 'custom:ds-synth',
        permissionMode: 'full',
        workspaceDir: tmpWs,
        enableTools: true,
        deepThinkingEnabled: true,
        autoExpandThinking: false,
        temperature: 0.7,
      }),
    });

    const events = (await sseRes.text())
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => JSON.parse(l.slice(5).trim()));

    const persisted = events.find((e) => e.type === 'persisted');
    const artifactEv = events.find((e) => e.type === 'artifact');
    const titles = events.filter((e) => e.type === 'title_updated').map((e) => e.title);

    assert.equal(sawReasoningPreserved, true);
    assert.equal(sawSynthesisWithoutTools, true);
    assert.equal(sawAuxDisableThinking, true);
    assert.ok(persisted.assistantMessage.content.includes('先写入演示网页。\n\n全部操作完成'));
    assert.equal(artifactEv?.artifact?.title, 'demo.html');
    assert.equal(titles[0], '制作一个鹈鹕骑自行车的动画网页');
    assert.equal(titles[titles.length - 1], '鹈鹕骑车动画网页');
  });

  it('auto-recovers final answer when thinking hits finish_reason=length and records structured logs', async () => {
    const tmpDir = createTempDir('wb-test-len-');
    let callCount = 0;

    const upstream = await startUpstreamServer(async (_req, res, body) => {
      if (!body.stream) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: '动画网页测试' } }] }));
        return;
      }
      callCount++;
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      if (callCount === 1) {
        // Simulate reasoning model consuming all max_tokens on thinking with finish_reason='length' and empty content
        res.write(
          `data: ${JSON.stringify({
            choices: [{ delta: { reasoning_content: '构思 SVG 鹈鹕与自行车骨架参数...' }, finish_reason: 'length' }],
          })}\n\n`
        );
        res.write(
          `data: ${JSON.stringify({ usage: { prompt_tokens: 500, completion_tokens: 8192, total_tokens: 8692 } })}\n\n`
        );
      } else {
        // Recovery call must disable thinking and directly emit final answer
        assert.equal(body.enable_thinking, false);
        res.write(
          `data: ${JSON.stringify({
            choices: [{ delta: { content: '这是完整的离线动画源码：\n```html\n<!DOCTYPE html><html><body>OK</body></html>\n```' }, finish_reason: 'stop' }],
          })}\n\n`
        );
        res.write(
          `data: ${JSON.stringify({ usage: { prompt_tokens: 900, completion_tokens: 60, total_tokens: 960 } })}\n\n`
        );
      }
      res.write('data: [DONE]\n\n');
      res.end();
    });

    const backend = await bootBackend(tmpDir);
    await jfetch(backend.baseUrl, '/api/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'ds-len',
        modelId: 'deepseek-flash',
        displayName: 'deepseek-flash',
        vendorId: 'deepseek',
        vendorName: 'DeepSeek',
        baseUrl: upstream.baseUrl,
        apiKey: 'sk-test',
        contextWindow: 128000,
        maxOutputTokens: 32768,
      }),
    });
    const task = await jfetch(backend.baseUrl, '/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '新对话任务' }),
    });

    const sseRes = await fetch(`${backend.baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'req-len-recover',
        taskId: task.id,
        userText: '制作鹈鹕骑自行车动画网页',
        modelRefId: 'custom:ds-len',
        permissionMode: 'readonly',
        workspaceDir: process.cwd(),
        enableTools: false,
        deepThinkingEnabled: true,
        autoExpandThinking: true,
        temperature: 0.7,
      }),
    });

    const events = (await sseRes.text())
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => JSON.parse(l.slice(5).trim()));

    const persisted = events.find((e) => e.type === 'persisted');
    assert.equal(callCount, 2, 'Must trigger automatic recovery call');
    assert.ok(persisted.assistantMessage.content.includes('<!DOCTYPE html>'));

    const logs = await jfetch(backend.baseUrl, '/api/logs?limit=50');
    assert.ok(logs.entries.some((e) => e.level === 'WARN' && e.message.includes('auto-recovering')));
  });

  it('gives reasoning models sufficient max_tokens and retries for prompt enhancement (/api/aux/enhance)', async () => {
    const tmpDir = createTempDir('wb-test-aux-');
    let auxAttempt = 0;

    const upstream = await startUpstreamServer(async (_req, res, body) => {
      auxAttempt++;
      assert.ok(body.max_tokens >= 4096, `Expected >=4096 max_tokens for thinking model, got ${body.max_tokens}`);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (auxAttempt === 1) {
        // Simulate reasoning model exhausting 4096 tokens on thinking -> retry at 8192 must succeed
        res.end(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'length',
                message: { content: '', reasoning_content: '思考需求细节...' },
              },
            ],
            usage: { prompt_tokens: 40, completion_tokens: 4096, total_tokens: 4136 },
          })
        );
      } else {
        assert.equal(body.max_tokens, 8192);
        res.end(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'stop',
                message: { content: '请设计一个面向美发洗护门店的 SaaS 管理系统，包含预约排班、会员次卡与营收统计模块。' },
              },
            ],
            usage: { prompt_tokens: 40, completion_tokens: 80, total_tokens: 120 },
          })
        );
      }
    });

    const backend = await bootBackend(tmpDir);
    await jfetch(backend.baseUrl, '/api/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'ds-aux',
        modelId: 'deepseek-flash',
        displayName: 'deepseek-flash',
        vendorId: 'deepseek',
        vendorName: 'DeepSeek',
        baseUrl: upstream.baseUrl,
        apiKey: 'sk-test',
      }),
    });
    await jfetch(backend.baseUrl, '/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ selectedModel: 'custom:ds-aux' }),
    });

    const res = await jfetch(backend.baseUrl, '/api/aux/enhance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: '制作一个sass洗头', modelRefId: 'auto' }),
    });
    assert.equal(res.ok, true);
    assert.ok(res.enhanced.includes('SaaS'));
    assert.equal(auxAttempt, 2);
  });

  it('supports goal/plan agent modes: injects mode guidance and blocks mutating tools in plan mode', async () => {
    const tmpDir = createTempDir('wb-test-mode-');
    const tmpWs = createTempDir('wb-test-mode-ws-');
    const capturedSystemPrompts = [];

    const upstream = await startUpstreamServer(async (_req, res, body) => {
      if (!body.stream) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [{ message: { content: '模式测试任务' } }],
            usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
          })
        );
        return;
      }
      const systemText = String(
        (body.messages || []).find((m) => m.role === 'system')?.content || ''
      );
      capturedSystemPrompts.push(systemText);
      const hasToolResult = (body.messages || []).some((m) => m.role === 'tool');
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      if (systemText.includes('计划模式') && body.tools && !hasToolResult) {
        res.write(
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: 'call_plan_write',
                      function: {
                        name: 'write_local_file',
                        arguments: JSON.stringify({
                          filePath: 'blocked.txt',
                          content: 'should not write',
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          })}\n\n`
        );
      } else if (systemText.includes('计划模式')) {
        res.write(
          `data: ${JSON.stringify({
            choices: [{ delta: { content: '执行计划：1. 调研 2. 实施 3. 验证' } }],
          })}\n\n`
        );
      } else {
        res.write(
          `data: ${JSON.stringify({
            choices: [{ delta: { content: '目标已达成并完成验证。' } }],
          })}\n\n`
        );
      }
      res.write(
        `data: ${JSON.stringify({ usage: { prompt_tokens: 60, completion_tokens: 20, total_tokens: 80 } })}\n\n`
      );
      res.write('data: [DONE]\n\n');
      res.end();
    });

    const backend = await bootBackend(tmpDir);
    await jfetch(backend.baseUrl, '/api/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'ds-mode',
        modelId: 'deepseek-chat',
        displayName: 'deepseek-chat',
        vendorId: 'deepseek',
        vendorName: 'DeepSeek',
        baseUrl: upstream.baseUrl,
        apiKey: 'sk-test',
        contextWindow: 65536,
        maxOutputTokens: 8192,
      }),
    });
    const task = await jfetch(backend.baseUrl, '/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '模式测试任务' }),
    });

    const runTurn = async (requestId, agentMode, userText) => {
      const sseRes = await fetch(`${backend.baseUrl}/api/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId,
          taskId: task.id,
          userText,
          modelRefId: 'custom:ds-mode',
          permissionMode: 'full',
          agentMode,
          workspaceDir: tmpWs,
          enableTools: true,
          deepThinkingEnabled: false,
          autoExpandThinking: false,
          temperature: 0.7,
        }),
      });
      return (await sseRes.text())
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => JSON.parse(l.slice(5).trim()));
    };

    const planEvents = await runTurn('req-mode-plan', 'plan', '请先规划重构方案');
    const planToolEv = planEvents.find((e) => e.type === 'tool_call');
    assert.equal(planToolEv?.toolCall?.status, 'rejected');
    assert.ok(String(planToolEv?.toolCall?.output || '').includes('计划模式'));
    assert.equal(
      fs.existsSync(path.join(tmpWs, 'blocked.txt')),
      false,
      'Plan mode must block file writes'
    );
    const planPersisted = planEvents.find((e) => e.type === 'persisted');
    assert.ok(planPersisted.assistantMessage.content.includes('执行计划'));
    assert.ok(capturedSystemPrompts[0].includes('计划模式'));

    const goalEvents = await runTurn('req-mode-goal', 'goal', '请直接完成目标');
    const goalPersisted = goalEvents.find((e) => e.type === 'persisted');
    assert.ok(goalPersisted.assistantMessage.content.includes('目标已达成'));
    assert.ok(capturedSystemPrompts.some((s) => s.includes('目标模式')));

    const boot = await jfetch(backend.baseUrl, '/api/bootstrap');
    assert.ok(typeof boot.defaultWorkspaceDir === 'string' && boot.defaultWorkspaceDir.length > 0);
  });

  it('enforces exact connector isolation, staged HTTP 400 fallback preserving tools, and seamless mid-HTML continuation', async () => {
    const tmpDir = createTempDir('wb-test-conn-');
    const tmpWs = createTempDir('wb-test-conn-ws-');
    let seenToolsOnFirstSuccess = [];
    let attemptCount = 0;

    const upstream = await startUpstreamServer(async (_req, res, body) => {
      if (!body.stream) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: '续写与隔离测试' } }] }));
        return;
      }
      attemptCount++;
      // Reject first request with HTTP 400 because of enable_thinking / reasoning_effort;
      // staged fallback MUST strip thinking hints while KEEPING tools intact!
      if (attemptCount === 1 && ('enable_thinking' in body || 'reasoning_effort' in body)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'unsupported thinking parameter' }));
        return;
      }

      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      if (attemptCount === 2) {
        seenToolsOnFirstSuccess = (body.tools || []).map((t) => t.function.name);
        // Simulate mid-HTML truncation with finish_reason='length'
        res.write(
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  content: '这是动画源码：\n```html\n<!DOCTYPE html><html><head><title>鹈鹕</title></head><body><h1>Part1',
                },
                finish_reason: 'length',
              },
            ],
          })}\n\n`
        );
      } else {
        // Seamless continuation finishes closing tags
        res.write(
          `data: ${JSON.stringify({
            choices: [
              {
                delta: { content: '</h1><p>Part2</p></body></html>\n```' },
                finish_reason: 'stop',
              },
            ],
          })}\n\n`
        );
      }
      res.write(
        `data: ${JSON.stringify({ usage: { prompt_tokens: 100, completion_tokens: 40, total_tokens: 140 } })}\n\n`
      );
      res.write('data: [DONE]\n\n');
      res.end();
    });

    const backend = await bootBackend(tmpDir);
    await jfetch(backend.baseUrl, '/api/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'ds-conn',
        modelId: 'deepseek-reasoner',
        displayName: 'DeepSeek-R1',
        vendorId: 'deepseek',
        vendorName: 'DeepSeek',
        baseUrl: upstream.baseUrl,
        apiKey: 'sk-test',
        supportsThinking: true,
        supportsTools: true,
      }),
    });
    const task = await jfetch(backend.baseUrl, '/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '新对话任务' }),
    });

    // Enable ONLY filesystem + artifact-preview (terminal, web, knowledge are OFF)
    const sseRes = await fetch(`${backend.baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'req-conn-iso',
        taskId: task.id,
        userText: '生成测试网页',
        modelRefId: 'custom:ds-conn',
        permissionMode: 'full',
        agentMode: 'goal',
        workspaceDir: tmpWs,
        activeConnectors: ['filesystem', 'artifact-preview'],
        deepThinkingEnabled: true,
        thinkingIntensity: 'high',
        autoExpandThinking: false,
        temperature: 0.7,
      }),
    });

    const events = (await sseRes.text())
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => JSON.parse(l.slice(5).trim()));

    assert.ok(events.some((e) => e.type === 'started' && e.assistantMessageId));
    assert.ok(seenToolsOnFirstSuccess.includes('read_local_file'), 'Tools must survive stage-1 400 fallback');
    assert.ok(!seenToolsOnFirstSuccess.includes('run_terminal_command'), 'Disabled terminal connector must not expose terminal tool');
    assert.ok(!seenToolsOnFirstSuccess.includes('web_search'), 'Disabled web connector must not expose web_search');

    const persisted = events.find((e) => e.type === 'persisted');
    assert.ok(persisted.assistantMessage.content.includes('<h1>Part1</h1><p>Part2</p></body></html>'));
    const artifactEv = events.find((e) => e.type === 'artifact');
    assert.ok(artifactEv, 'Seamlessly continued HTML must be extracted as complete artifact');
    assert.equal(artifactEv.artifact.title, '鹈鹕.html');
  });

  it('hardens local file tools: sandbox boundary, CRLF preservation, $& replacement safety, regex search, manage_files', async () => {
    const { executeLocalTool } = require('../dist-electron/agentTools.js');
    const ws = createTempDir('wb-test-tools-');
    const outsideFile = path.join(os.tmpdir(), `wb-outside-${Date.now()}.txt`);
    fs.writeFileSync(outsideFile, 'SECRET_OUTSIDE', 'utf8');
    cleanupFns.push(() => fs.rmSync(outsideFile, { force: true }));

    // 1. Sandbox read boundary
    const escapeRes = await executeLocalTool(
      'read_local_file',
      { filePath: outsideFile },
      { workspaceDir: ws, permissionMode: 'full' }
    );
    assert.equal(escapeRes.ok, false);
    assert.ok(escapeRes.output.includes('安全保护'));

    // 2. Write CRLF file & edit with LF target + $& special chars
    const targetFile = path.join(ws, 'sample.ts');
    fs.writeFileSync(targetFile, 'const a = 1;\r\nconst b = 2;\r\nconst c = 3;\r\n', 'utf8');
    const editRes = await executeLocalTool(
      'edit_local_file',
      {
        path: 'sample.ts', // alias parameter compatibility
        target: 'const b = 2;\nconst c = 3;',
        replacement: 'const b = "$&";\nconst c = "$`";',
      },
      { workspaceDir: ws, permissionMode: 'full' }
    );
    assert.equal(editRes.ok, true);
    const after = fs.readFileSync(targetFile, 'utf8');
    assert.ok(after.includes('const b = "$&";\r\nconst c = "$`";'), 'Must preserve literal $& and CRLF');

    // 3. Regex + filePattern search
    const searchRes = await executeLocalTool(
      'search_in_files',
      { query: 'const\\s+[a-z]\\s*=', isRegex: true, filePattern: '*.ts' },
      { workspaceDir: ws, permissionMode: 'readonly' }
    );
    assert.equal(searchRes.ok, true);
    assert.ok(searchRes.output.includes('sample.ts:1:'));

    // 4. manage_files mkdir/copy/move/delete
    const mk = await executeLocalTool('manage_files', { action: 'mkdir', sourcePath: 'sub' }, { workspaceDir: ws, permissionMode: 'full' });
    assert.equal(mk.ok, true);
    const cp = await executeLocalTool('manage_files', { action: 'copy', sourcePath: 'sample.ts', targetPath: 'sub/copied.ts' }, { workspaceDir: ws, permissionMode: 'full' });
    assert.equal(cp.ok, true);
    assert.ok(fs.existsSync(path.join(ws, 'sub', 'copied.ts')));
    const mv = await executeLocalTool('manage_files', { action: 'move', sourcePath: 'sub/copied.ts', targetPath: 'sub/moved.ts' }, { workspaceDir: ws, permissionMode: 'full' });
    assert.equal(mv.ok, true);
    const del = await executeLocalTool('manage_files', { action: 'delete', sourcePath: 'sub' }, { workspaceDir: ws, permissionMode: 'full' });
    assert.equal(del.ok, true);
    assert.equal(fs.existsSync(path.join(ws, 'sub')), false);
  });

  it('connects a real Stdio MCP Server, discovers its tools, and executes MCP tools during chat', async () => {
    const tmpDir = createTempDir('wb-test-mcp-');
    const mcpScript = path.join(tmpDir, 'mock-mcp.cjs');
    fs.writeFileSync(
      mcpScript,
      `
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0',
      id: msg.id,
      result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'mock-mcp', version: '1.0' } }
    }) + '\\n');
  } else if (msg.method === 'tools/list') {
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        tools: [{
          name: 'calc_sum',
          description: 'Sum two numbers via MCP',
          inputSchema: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } }, required: ['a', 'b'] }
        }]
      }
    }) + '\\n');
  } else if (msg.method === 'tools/call') {
    const { a, b } = msg.params.arguments || {};
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0',
      id: msg.id,
      result: { content: [{ type: 'text', text: 'MCP_SUM_RESULT=' + (Number(a) + Number(b)) }] }
    }) + '\\n');
  }
});
`,
      'utf8'
    );

    let mcpToolResultSeen = '';
    const upstream = await startUpstreamServer(async (_req, res, body) => {
      if (!body.stream) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: 'MCP计算测试' } }] }));
        return;
      }
      const toolMsg = (body.messages || []).find((m) => m.role === 'tool');
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      if (!toolMsg) {
        const mcpTool = (body.tools || []).find((t) => t.function.name.includes('calc_sum'));
        assert.ok(mcpTool, 'MCP tool must be injected into LLM tool definitions');
        res.write(
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: 'call_mcp_1',
                      function: {
                        name: mcpTool.function.name,
                        arguments: JSON.stringify({ a: 17, b: 25 }),
                      },
                    },
                  ],
                },
              },
            ],
          })}\n\n`
        );
      } else {
        mcpToolResultSeen = String(toolMsg.content || '');
        res.write(
          `data: ${JSON.stringify({
            choices: [{ delta: { content: `MCP 计算完成：${mcpToolResultSeen}` } }],
          })}\n\n`
        );
      }
      res.write('data: [DONE]\n\n');
      res.end();
    });

    const backend = await bootBackend(tmpDir);
    await jfetch(backend.baseUrl, '/api/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'm-mcp',
        modelId: 'gpt-4o',
        displayName: 'GPT-4o',
        vendorId: 'openai',
        vendorName: 'OpenAI',
        baseUrl: upstream.baseUrl,
        apiKey: 'sk-test',
        supportsThinking: false,
      }),
    });

    const savedMcp = await jfetch(backend.baseUrl, '/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'math-srv',
        transport: 'stdio',
        command: process.execPath,
        args: [mcpScript],
        enabled: true,
      }),
    });
    assert.ok(fs.existsSync(path.join(tmpDir, 'mcp.json')));

    const connRes = await jfetch(
      backend.baseUrl,
      `/api/mcp/${encodeURIComponent(savedMcp.server.id)}/connect`,
      { method: 'POST' }
    );
    assert.equal(connRes.ok, true);
    assert.equal(connRes.status.toolCount, 1);
    assert.equal(connRes.status.tools[0].name, 'calc_sum');

    const task = await jfetch(backend.baseUrl, '/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'MCP 测试' }),
    });

    const sseRes = await fetch(`${backend.baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'req-mcp-1',
        taskId: task.id,
        userText: '帮我用 MCP 算 17 + 25',
        modelRefId: 'custom:m-mcp',
        permissionMode: 'full',
        agentMode: 'goal',
        workspaceDir: tmpDir,
        activeConnectors: ['filesystem'],
        deepThinkingEnabled: false,
        autoExpandThinking: false,
        temperature: 0.3,
      }),
    });

    const events = (await sseRes.text())
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => JSON.parse(l.slice(5).trim()));

    assert.equal(mcpToolResultSeen, 'MCP_SUM_RESULT=42');
    const persisted = events.find((e) => e.type === 'persisted');
    assert.ok(persisted.assistantMessage.content.includes('MCP_SUM_RESULT=42'));
  });

  it('indexes local knowledge base, ranks Chinese/English chunks via BM25, and supports skills/project memory/persistent assistant/plan/memory tools', async () => {
    const tmpDir = createTempDir('wb-test-kb-');
    const tmpWs = createTempDir('wb-test-kb-ws-');

    // Workspace custom skill + WORKBUDDY.md project memory
    fs.mkdirSync(path.join(tmpWs, '.workbuddy', 'skills', 'deploy'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpWs, '.workbuddy', 'skills', 'deploy', 'SKILL.md'),
      '---\nname: deploy-check\ncommand: /deploy\ndescription: 发布前检查清单\n---\n发布前务必确认版本号与数据库迁移脚本。',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpWs, 'WORKBUDDY.md'),
      '# 项目架构规范\n所有后端接口必须校验本机 Origin 防止 CSRF 窃取密钥。',
      'utf8'
    );

    const capturedSystems = [];
    let turnNum = 0;

    const upstream = await startUpstreamServer(async (_req, res, body) => {
      if (!body.stream) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: '综合能力测试' } }] }));
        return;
      }
      turnNum++;
      const sys = String((body.messages || []).find((m) => m.role === 'system')?.content || '');
      capturedSystems.push(sys);
      const hasTool = (body.messages || []).some((m) => m.role === 'tool');

      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      if (turnNum === 1 && !hasTool) {
        res.write(
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  reasoning_content: '独特思考暗号XYZ999',
                  tool_calls: [
                    {
                      index: 0,
                      id: 'call_plan_1',
                      function: {
                        name: 'update_task_plan',
                        arguments: JSON.stringify({
                          goal: '检索规范并保存偏好',
                          status: 'executing',
                          steps: [
                            { id: 's1', title: '检索知识库', status: 'completed' },
                            { id: 's2', title: '沉淀长期记忆', status: 'in_progress' },
                          ],
                        }),
                      },
                    },
                    {
                      index: 1,
                      id: 'call_kb_1',
                      function: {
                        name: 'search_knowledge_base',
                        arguments: JSON.stringify({ query: '报销审批限额', topK: 3 }),
                      },
                    },
                    {
                      index: 2,
                      id: 'call_mem_1',
                      function: {
                        name: 'save_memory',
                        arguments: JSON.stringify({ content: '财务报告统一保留两位小数', category: '规范' }),
                      },
                    },
                  ],
                },
              },
            ],
          })}\n\n`
        );
      } else {
        const kbMsg = (body.messages || []).find((m) => m.role === 'tool' && String(m.content).includes('5000'));
        res.write(
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  content: kbMsg
                    ? '已依据知识库查明：单笔 5000 元以上需总监审批。'
                    : '第二轮继续以专属助理身份作答。',
                },
              },
            ],
          })}\n\n`
        );
      }
      res.write('data: [DONE]\n\n');
      res.end();
    });

    const backend = await bootBackend(tmpDir);
    // Batch model import
    const batchRes = await jfetch(backend.baseUrl, '/api/models/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        models: [
          {
            id: 'm-kb-1',
            modelId: 'gpt-4o',
            displayName: 'GPT-4o',
            vendorId: 'openai',
            vendorName: 'OpenAI',
            baseUrl: upstream.baseUrl,
            apiKey: 'sk-test',
          },
          {
            id: 'm-kb-2',
            modelId: 'gpt-4.1',
            displayName: 'GPT-4.1',
            vendorId: 'openai',
            vendorName: 'OpenAI',
            baseUrl: upstream.baseUrl,
            apiKey: 'sk-test',
          },
        ],
      }),
    });
    assert.equal(batchRes.addedCount, 2);

    // Check workspace skill loading
    const skillsRes = await jfetch(
      backend.baseUrl,
      `/api/skills?workspaceDir=${encodeURIComponent(tmpWs)}`
    );
    assert.ok(skillsRes.skills.some((s) => s.command === '/deploy' && s.source === 'workspace'));

    // Index knowledge note
    const noteRes = await jfetch(backend.baseUrl, '/api/knowledge/index-note', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '差旅与报销制度',
        content: '员工日常差旅报销审批限额规定：单笔 5000 元以内由直属主管审批，超过 5000 元需部门总监复核。',
      }),
    });
    assert.equal(noteRes.ok, true);

    const kbSearch = await jfetch(
      backend.baseUrl,
      `/api/knowledge/search?q=${encodeURIComponent('报销审批限额')}`
    );
    assert.ok(kbSearch.hits.length >= 1);
    assert.ok(kbSearch.hits[0].snippet.includes('5000'));

    // Create task with PERSISTENT assistant persona
    const task = await jfetch(backend.baseUrl, '/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '财务助理会话',
        assistantId: 'ast-fin',
        assistantName: '财务合规顾问',
        assistantSystemPrompt: '你是企业财务合规顾问，严格按内部制度回答。',
        workspaceDir: tmpWs,
      }),
    });

    const runChat = async (reqId, text) => {
      const sseRes = await fetch(`${backend.baseUrl}/api/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: reqId,
          taskId: task.id,
          userText: text,
          modelRefId: 'custom:m-kb-1',
          permissionMode: 'readonly',
          agentMode: 'goal',
          workspaceDir: tmpWs,
          activeConnectors: ['knowledge'],
          deepThinkingEnabled: false,
          autoExpandThinking: false,
          temperature: 0.3,
        }),
      });
      return (await sseRes.text())
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => JSON.parse(l.slice(5).trim()));
    };

    const ev1 = await runChat('req-kb-t1', '报销限额是多少？');
    assert.ok(ev1.some((e) => e.type === 'plan_updated' && e.plan.steps.length === 2));
    assert.ok(ev1.some((e) => e.type === 'memory_saved' && e.memory.content.includes('两位小数')));
    const p1 = ev1.find((e) => e.type === 'persisted');
    assert.ok(p1.assistantMessage.content.includes('5000'));

    // Second turn must STILL inject persistent assistant persona + WORKBUDDY.md!
    await runChat('req-kb-t2', '再确认一下审批流程');
    const lastSys = capturedSystems[capturedSystems.length - 1];
    assert.ok(lastSys.includes('财务合规顾问'), 'Persistent assistant must survive into turn 2+');
    assert.ok(lastSys.includes('CSRF 窃取密钥'), 'WORKBUDDY.md project memory must be injected');

    // Global task search MUST search inside thinking text too
    const searchThinking = await jfetch(
      backend.baseUrl,
      `/api/tasks/search?q=${encodeURIComponent('独特思考暗号XYZ999')}`
    );
    assert.equal(searchThinking.results.length, 1);
    assert.equal(searchThinking.results[0].id, task.id);

    // CORS security check: reject untrusted external Origin with HTTP 403
    const evilRes = await fetch(`${backend.baseUrl}/api/models`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(evilRes.status, 403);

    // Backup Export & Import into a brand new clean database
    const exported = await jfetch(backend.baseUrl, '/api/backup/export');
    const tmpDir2 = createTempDir('wb-test-import-');
    const backend2 = await bootBackend(tmpDir2);
    const impRes = await jfetch(backend2.baseUrl, '/api/backup/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(exported),
    });
    assert.equal(impRes.ok, true);
    assert.ok(impRes.importedTasks >= 1);
    assert.ok(impRes.importedModels >= 2);
    const boot2 = await jfetch(backend2.baseUrl, '/api/bootstrap');
    assert.ok(boot2.tasks.some((t) => t.assistantName === '财务合规顾问' && t.plan?.steps?.length === 2));
  });

  it('supports native Anthropic Messages API streaming (thinking + text)', async () => {
    const tmpDir = createTempDir('wb-test-anth-');
    let sawAnthHeader = false;
    let sawPath = '';

    const upstream = await startUpstreamServer(async (req, res) => {
      sawPath = req.url || '';
      sawAnthHeader = req.headers['x-api-key'] === 'sk-ant-test' && req.headers['anthropic-version'] === '2023-06-01';
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write(`data: ${JSON.stringify({ type: 'message_start', message: { usage: { input_tokens: 45 } } })}\n\n`);
      res.write(`data: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Claude 深度推演中...' } })}\n\n`);
      res.write(`data: ${JSON.stringify({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '这是来自 Anthropic 原生协议的流式回复。' } })}\n\n`);
      res.write(`data: ${JSON.stringify({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 28 } })}\n\n`);
      res.end();
    });

    const backend = await bootBackend(tmpDir);
    await jfetch(backend.baseUrl, '/api/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'anth-1',
        modelId: 'claude-sonnet-4-20250514',
        displayName: 'Claude Sonnet 4',
        vendorId: 'anthropic',
        vendorName: 'Anthropic',
        baseUrl: upstream.baseUrl,
        apiKey: 'sk-ant-test',
        apiFormat: 'anthropic',
        supportsThinking: true,
        supportsTools: true,
      }),
    });
    const task = await jfetch(backend.baseUrl, '/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Claude 协议测试' }),
    });

    const sseRes = await fetch(`${backend.baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'req-anth-1',
        taskId: task.id,
        userText: '测试 Anthropic 原生接口',
        modelRefId: 'custom:anth-1',
        permissionMode: 'readonly',
        agentMode: 'goal',
        workspaceDir: tmpDir,
        activeConnectors: [],
        deepThinkingEnabled: true,
        thinkingIntensity: 'high',
        autoExpandThinking: true,
        temperature: 0.7,
      }),
    });

    const events = (await sseRes.text())
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => JSON.parse(l.slice(5).trim()));

    assert.equal(sawAnthHeader, true);
    assert.ok(sawPath.endsWith('/messages'));
    const persisted = events.find((e) => e.type === 'persisted');
    assert.ok(persisted.assistantMessage.thinking.includes('Claude 深度推演'));
    assert.ok(persisted.assistantMessage.content.includes('Anthropic 原生协议'));
    assert.equal(persisted.assistantMessage.totalTokens, 73);
  });

  it('enforces true No Project mode (workspaceDir="") without falling back to process.cwd() and persists recentProjects', async () => {
    const tmpDir = createTempDir('wb-test-noproj-');
    const tmpWs = createTempDir('wb-test-proj1-');
    fs.writeFileSync(path.join(tmpWs, 'WORKBUDDY.md'), '# SECRET_PROJ_MEM_DO_NOT_LEAK\n', 'utf8');
    fs.mkdirSync(path.join(tmpWs, '.workbuddy', 'skills'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpWs, '.workbuddy', 'skills', 'proj-only.md'),
      '---\ncommand: /proj-only\nlabel: 仅项目技能\n---\n仅在绑定项目时加载。',
      'utf8'
    );

    let capturedPayload = null;
    let streamTurn = 0;
    const upstream = await startUpstreamServer(async (_req, res, body) => {
      if (!body.stream) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [{ message: { content: '无项目模式问答' } }],
            usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
          })
        );
        return;
      }
      streamTurn++;
      if (streamTurn === 1) {
        capturedPayload = body;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      if (streamTurn === 1) {
        // Hallucinate a forbidden filesystem tool call to verify defense-in-depth rejection
        res.write(
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: 'call_forbidden_read',
                      function: {
                        name: 'read_local_file',
                        arguments: JSON.stringify({ filePath: 'package.json' }),
                      },
                    },
                  ],
                },
              },
            ],
          })}\n\n`
        );
      } else {
        res.write(
          `data: ${JSON.stringify({
            choices: [{ delta: { content: '当前为无项目模式，请先在左下角选择项目文件夹。' } }],
          })}\n\n`
        );
      }
      res.write(
        `data: ${JSON.stringify({ usage: { prompt_tokens: 40, completion_tokens: 15, total_tokens: 55 } })}\n\n`
      );
      res.write('data: [DONE]\n\n');
      res.end();
    });

    const backend = await bootBackend(tmpDir);
    await jfetch(backend.baseUrl, '/api/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'm-noproj',
        modelId: 'gpt-4o',
        displayName: 'GPT-4o',
        vendorId: 'openai',
        vendorName: 'OpenAI',
        baseUrl: upstream.baseUrl,
        apiKey: 'sk-test',
      }),
    });

    // Save recentProjects & explicit empty workspaceDir ("No Project")
    await jfetch(backend.baseUrl, '/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceDir: '', recentProjects: [tmpWs] }),
    });

    const boot = await jfetch(backend.baseUrl, '/api/bootstrap');
    assert.equal(boot.settings.workspaceDir, '');
    assert.deepEqual(boot.settings.recentProjects, [tmpWs]);
    assert.ok(!boot.skills.some((s) => s.command === '/proj-only'));

    // With workspaceDir param -> workspace skill loads; with empty param -> excluded
    const wsSkills = await jfetch(
      backend.baseUrl,
      `/api/skills?workspaceDir=${encodeURIComponent(tmpWs)}`
    );
    assert.ok(wsSkills.skills.some((s) => s.command === '/proj-only'));
    const noProjSkills = await jfetch(backend.baseUrl, '/api/skills?workspaceDir=');
    assert.ok(!noProjSkills.skills.some((s) => s.command === '/proj-only'));

    // Workspace files & project memory must stay empty (never fall back to process.cwd())
    const filesRes = await jfetch(backend.baseUrl, '/api/workspace/files?dir=');
    assert.equal(filesRes.root, '');
    assert.deepEqual(filesRes.files, []);

    const memRes = await jfetch(backend.baseUrl, '/api/project-memory?workspaceDir=');
    assert.equal(memRes.exists, false);
    assert.equal(memRes.filePath, '');

    const saveMemFail = await fetch(`${backend.baseUrl}/api/project-memory`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceDir: '', content: 'should fail' }),
    });
    assert.equal(saveMemFail.status, 400);

    // Chat turn in No Project mode (even on a task previously bound to tmpWs!)
    const task = await jfetch(backend.baseUrl, '/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '切换无项目测试', workspaceDir: tmpWs }),
    });

    const sseRes = await fetch(`${backend.baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'req-noproj-1',
        taskId: task.id,
        userText: '帮我读一下当前项目文件',
        modelRefId: 'custom:m-noproj',
        permissionMode: 'full',
        agentMode: 'goal',
        workspaceDir: '',
        activeConnectors: ['filesystem', 'terminal', 'web', 'knowledge', 'artifact-preview'],
        deepThinkingEnabled: false,
        autoExpandThinking: false,
        temperature: 0.3,
      }),
    });

    const events = (await sseRes.text())
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => JSON.parse(l.slice(5).trim()));

    assert.ok(capturedPayload, 'Upstream must have received payload');
    const sysText = String(capturedPayload.messages?.[0]?.content || '');
    assert.ok(sysText.includes('无项目模式'), 'System prompt must announce No Project mode');
    assert.ok(!sysText.includes('SECRET_PROJ_MEM_DO_NOT_LEAK'), 'Must not leak project WORKBUDDY.md');
    assert.ok(!sysText.includes(process.cwd()), 'Must not leak process.cwd()');

    const toolNames = (capturedPayload.tools || []).map((t) => t.function?.name);
    assert.ok(!toolNames.includes('read_local_file'), 'Must not expose filesystem tools');
    assert.ok(!toolNames.includes('write_local_file'), 'Must not expose filesystem tools');
    assert.ok(!toolNames.includes('run_terminal_command'), 'Must not expose terminal tools');
    assert.ok(toolNames.includes('web_search'), 'Must still expose web tools');
    assert.ok(toolNames.includes('search_knowledge_base'), 'Must still expose knowledge tools');
    assert.ok(toolNames.includes('update_task_plan'), 'Must still expose core plan tool');

    const rejectedToolEv = events.find(
      (e) =>
        e.type === 'tool_call' &&
        e.toolCall?.name === 'read_local_file' &&
        e.toolCall?.status === 'rejected'
    );
    assert.ok(rejectedToolEv, 'Hallucinated filesystem tool call must be rejected in No Project mode');
  });

  it('supports groups with multi-folder association (up to 16 + primary), pinning, reordering, cross-folder agent read, and task archiving', async () => {
    const tmpDir = createTempDir('wb-test-grp-');
    const primaryDir = createTempDir('wb-grp-primary-');
    const secondaryDir = createTempDir('wb-grp-secondary-');
    const outsideDir = createTempDir('wb-grp-outside-');

    fs.writeFileSync(path.join(primaryDir, 'main.txt'), 'PRIMARY_CONTENT_123', 'utf8');
    fs.writeFileSync(path.join(secondaryDir, 'spec.md'), 'SECONDARY_SPEC_ALPHA_999', 'utf8');
    fs.writeFileSync(path.join(outsideDir, 'secret.txt'), 'FORBIDDEN_OUTSIDE_DATA', 'utf8');

    let streamTurn = 0;
    let capturedSys = '';
    let readSecondaryResult = '';
    let readOutsideResult = '';

    const upstream = await startUpstreamServer(async (_req, res, body) => {
      if (!body.stream) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [{ message: { content: '分组多目录协作' } }],
            usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
          })
        );
        return;
      }
      streamTurn++;
      if (streamTurn === 1) {
        capturedSys = String(body.messages?.[0]?.content || '');
      }
      if (streamTurn === 2) {
        const toolMsgs = (body.messages || []).filter((m) => m.role === 'tool');
        readSecondaryResult = String(toolMsgs[0]?.content || '');
        readOutsideResult = String(toolMsgs[1]?.content || '');
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      if (streamTurn === 1) {
        res.write(
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: 'call_sec',
                      function: {
                        name: 'read_local_file',
                        arguments: JSON.stringify({ filePath: path.join(secondaryDir, 'spec.md') }),
                      },
                    },
                    {
                      index: 1,
                      id: 'call_out',
                      function: {
                        name: 'read_local_file',
                        arguments: JSON.stringify({ filePath: path.join(outsideDir, 'secret.txt') }),
                      },
                    },
                  ],
                },
              },
            ],
          })}\n\n`
        );
      } else {
        res.write(
          `data: ${JSON.stringify({
            choices: [{ delta: { content: '已读取分组附加目录 spec.md，外部目录已被安全拦截。' } }],
          })}\n\n`
        );
      }
      res.write(
        `data: ${JSON.stringify({ usage: { prompt_tokens: 50, completion_tokens: 20, total_tokens: 70 } })}\n\n`
      );
      res.write('data: [DONE]\n\n');
      res.end();
    });

    const backend = await bootBackend(tmpDir);
    await jfetch(backend.baseUrl, '/api/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'm-grp',
        modelId: 'gpt-4o',
        displayName: 'GPT-4o',
        vendorId: 'openai',
        vendorName: 'OpenAI',
        baseUrl: upstream.baseUrl,
        apiKey: 'sk-test',
      }),
    });

    // Create two groups: g1 with 2 folders (primary + secondary), g2 empty & pinned
    const g1 = await jfetch(backend.baseUrl, '/api/groups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: '研发重构项目',
        folders: [secondaryDir, primaryDir],
        primaryFolder: primaryDir,
        pinned: false,
      }),
    });
    assert.equal(g1.folders.length, 2);
    assert.equal(g1.primaryFolder, primaryDir);
    assert.equal(g1.pinned, false);

    const g2 = await jfetch(backend.baseUrl, '/api/groups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '高频周报', pinned: true }),
    });
    assert.equal(g2.pinned, true);

    // Reorder groups [g2, g1]
    const reorderRes = await jfetch(backend.baseUrl, '/api/groups/reorder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderedIds: [g2.id, g1.id] }),
    });
    assert.equal(reorderRes.ok, true);
    assert.equal(reorderRes.groups[0].id, g2.id);
    assert.equal(reorderRes.groups[1].id, g1.id);

    // Create task inside g1 (without explicit workspaceDir -> inherits g1.primaryFolder!)
    const task = await jfetch(backend.baseUrl, '/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '跨目录核对', groupId: g1.id }),
    });

    const sseRes = await fetch(`${backend.baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'req-grp-1',
        taskId: task.id,
        userText: '读取附加目录 spec.md 并尝试读取外部目录',
        modelRefId: 'custom:m-grp',
        permissionMode: 'readonly',
        agentMode: 'goal',
        activeConnectors: ['filesystem'],
        deepThinkingEnabled: false,
        autoExpandThinking: false,
        temperature: 0.3,
      }),
    });
    await sseRes.text();

    assert.ok(capturedSys.includes('研发重构项目'), 'System prompt must include active group name');
    assert.ok(capturedSys.includes(secondaryDir), 'System prompt must list secondary bound folder');
    assert.ok(
      readSecondaryResult.includes('SECONDARY_SPEC_ALPHA_999'),
      `Agent must be allowed to read group secondary folder, got: ${readSecondaryResult}`
    );
    assert.ok(
      readOutsideResult.includes('安全保护'),
      `Agent must still block folders outside group, got: ${readOutsideResult}`
    );

    // Archive and restore task + verify deletion of group preserves task & local folders
    const archivedPatch = await jfetch(backend.baseUrl, `/api/tasks/${encodeURIComponent(task.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ archived: true, pinned: true }),
    });
    assert.equal(archivedPatch.task.archived, true);
    assert.equal(archivedPatch.task.pinned, true);

    await jfetch(backend.baseUrl, `/api/groups/${encodeURIComponent(g1.id)}`, { method: 'DELETE' });
    const bootAfterDel = await jfetch(backend.baseUrl, '/api/bootstrap');
    const keptTask = bootAfterDel.tasks.find((t) => t.id === task.id);
    assert.ok(keptTask, 'Deleting group must NOT delete tasks');
    assert.equal(keptTask.groupId, null);
    assert.equal(keptTask.archived, true);
    assert.ok(fs.existsSync(path.join(primaryDir, 'main.txt')), 'Deleting group must NOT delete local files');
    assert.ok(fs.existsSync(path.join(secondaryDir, 'spec.md')), 'Deleting group must NOT delete local files');
  });
});
