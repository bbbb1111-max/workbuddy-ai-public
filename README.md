# WorkBuddy AI 桌面工作台

对标腾讯云 **WorkBuddy 5.0** 核心架构重做的桌面端 AI Agent 工作台（**Electron + React + TypeScript + 本地 SQLite 3 + HTTP/SSE 后端**）。彻底去除空壳开关与假数据，核心能力全部真实落盘与端到端跑通。

## 核心功能体系

1. **桌面 AI Agent 工具引擎 (`electron/agentTools.ts`)**
   - **本地文件系统（严格工作区沙箱隔离）**：`list_workspace_files`（递归目录树）、`read_local_file`（越界保护 + 二进制检测）、`search_in_files`（关键词 / 正则 / 文件模式过滤）、`edit_local_file`（自动兼容 CRLF/LF、防 `$&` 替换破坏、唯一性校验）、`write_local_file`、`manage_files`（创建目录/复制/移动/删除）。
   - **终端执行器**：`run_terminal_command`（Windows UTF-8 PowerShell 防乱码、可配超时、中止生成即杀整个进程树）。
   - **联网搜索与网页抓取**：`web_search`、`fetch_webpage`（走 Electron `net.fetch` 自动兼容系统/自定义代理）。
   - **任务规划与长期记忆**：`update_task_plan`、`save_memory`、`search_knowledge_base`。
   - **精确能力隔离**：5 个内置连接器开关（文件系统 / 终端 / 联网 / 知识库 / 产物预览）在后端逐项过滤授权工具，绝无摆设开关。

2. **真实 MCP 客户端 + 三层 Skills 技能包 (`mcpManager.ts` & `skillsManager.ts`)**
   - **MCP (Model Context Protocol)**：支持 **Stdio** 与 **HTTP** MCP 服务器配置（双向同步 `~/.workbuddy-studio/mcp.json`），完成标准 JSON-RPC 2.0 `initialize` + `tools/list` + `tools/call`，工具实时注入大模型调用。
   - **Skills 三层技能引擎**：自动聚合内置技能、自定义技能、全局目录 `~/.workbuddy-studio/skills/*.md` 与工作区 `.workbuddy/skills/*.md`，输入框 `/` 随时调用。

3. **Plan Mode（计划模式）与 Goal Mode（目标模式）闭环**
   - **计划模式 (`Shift+Tab`)**：强制只读调研并调用 `update_task_plan` 生成结构化步骤清单，顶部计划卡片提供「**批准计划并执行**」一键切入目标模式实施，以及导出计划 Markdown。
   - **目标模式**：自主拆解多步执行、实时勾选步骤进度；支持 HTTP 400 精细分级降级（不误杀工具调用）与 `finish_reason: 'length'` 长回答/HTML **自动无缝续写**。

4. **本地知识库 (RAG 分块索引) (`knowledgeBase.ts`)**
   - 支持一键增量索引工作区目录、导入本地文档、新建知识笔记，自动切块落盘 SQLite，内置中英文双粒度 **BM25 + 短语相关性检索**，支持界面预览与 Agent 自主召回（`/kb`）。

5. **多协议模型网关 + 专属助理 + 项目记忆 + 定时自动化**
   - **双协议网关**：同时原生支持 **OpenAI 兼容 Chat Completions** 与 **Anthropic Messages API**；内置主流厂商预设、显式配置思考/工具能力、拉取远端模型多选批量导入、真实记录连通状态与延迟。
   - **持久专属助理**：助理人设持久化绑定到任务会话，多轮对话持续生效。
   - **项目级 + 全局记忆**：自动读取工作区 `WORKBUDDY.md`（支持 `/init` 生成与设置页在线编辑）+ 全局长期记忆。
   - **无人值守定时任务**：支持固定间隔 / 每日定点 / 每周定点，独立配置工作区、模型与后台权限（只读 / 全权），绝不在 `ask` 模式下卡死。
   - **安全与迁移**：本地 HTTP 接口严格校验本机 Origin 防跨域窃取 Key；支持完整 JSON 快照导出与导入恢复。

## 快速运行与质检

```powershell
# 1. 安装依赖（国内网络建议配置 Electron 镜像）
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"; npm install

# 2. 启动 Electron 桌面端（内置 SQLite 后端自动托管）
npm start

# 3. 交互式前后端热更新调试模式
npm run dev:electron

# 4. 仅启动独立 HTTP/SSE + SQLite 后端 (127.0.0.1:18789)
npm run server

# 5. 一键全量质检（双端类型检查 + 生产构建 + 全套端到端自动化测试）
npm run check
```
