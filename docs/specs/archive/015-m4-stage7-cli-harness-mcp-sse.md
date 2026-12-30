---
id: 015-m4-stage7-cli-harness-mcp-sse
type: backend
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix apps/host test"
---
# 施工单：里程碑 4 阶段 7 · 真实本机 CLI 执行适配器、MCP 自动注入、SSE 实时流与宿主守护

## 1. 目标与立项快照
- **基线提交**：`main @ f8a55e8`（已完成阶段 1–6 `009–014` 核心后端底座，`92/92` 通过）
- **关联产品规格**：[ADR-005 §2.1/§2.2/§2.5](../../decisions/005-v1-core-tech-architecture.md) · [data-and-api.md](../../data-and-api.md) · [014-m4-stage6-delivery-closure-factory-drill.md](../archive/014-m4-stage6-delivery-closure-factory-drill.md)
- **要解决的问题**：在不触碰 UI 的前提下，将 `apps/host/` 从确定性底座升级为可驱动本机真实 CLI（`claude`、`codex`、`pi`、`opencode`）的常驻宿主进程：补齐只读探测、引擎注册表、`0o600` 宿主绑定 MCP 自动注入、安全子进程生命周期与自动租约心跳、仅回环 SSE 实时事件流，以及带锁文件与退避熔断的守护进程入口。

## 2. 防造轮子调研闸门
- 直接复用本机已安装官方 CLI（`claude`、`codex`、`pi --mode rpc`、`opencode`）与 Node 22 原生 `node:child_process`、`node:http`、`node:sqlite`、`node:fs`；**零自研通用 Agent Loop、零新增外部 npm 依赖**。

## 3. OpenDesign 视觉契约
- 纯后端 `apps/host/` 宿主运行时、子进程适配器与仅回环 SSE 接口，不涉及任何前端 UI 改动。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `apps/host/`（每个源码文件控制在 300 行以内，零新增外部 npm 依赖）。
- **绝对禁区**：`AGENTS.md`、`DESIGN.md`、`docs/`、`packages/`、`scripts/`、`prototype/`、`experiments/`、`apps/desktop/`、根 `package.json`；**严禁** `git commit` / `git push`；**严禁**在 `npm test` 中发起真实付费模型调用、写入远端服务或读取用户真实凭据。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [x] **`[安全]` 零凭据泄漏与零 `shell: true`**：子进程一律 `shell: false`、清理敏感环境变量；MCP 临时配置文件落 `os.tmpdir()` 且权限 `0o600`，退出/中断必在 `finally` 中删除；严禁在报错信息中暴露原始 `stderr`、堆栈或绝对路径。
- [x] **`[AI]` 成本 `unknown` 保真与 `Run` 级引擎锁定**：CLI 未上报或无法解析费用时一律保留 `null`（`unknown`），严禁填 `0` 冒充免费；按 `Run` 固定解析后的执行引擎，不受中途全局切换影响。
- [x] **`[后端]` 孤儿进程清零、SSE 隔离与零空 `catch {}`**：`AbortSignal`/超时/暂停/取消时按 `SIGTERM → SIGKILL` 回收子进程；SSE 严格按 `projectId` 隔离并在断开时移除监听器；所有临时文件/目录放 `os.tmpdir()` 并清理。

## 6. 验收清单与分级证据
1. **多引擎只读探测与适配器注册表（`src/harness/index.ts`、`src/harness/registry.ts`）**：
   - `probe()` 扩展探测 `opencode`（与 `claude / codex / pi / git` 并列，仍仅查可执行元数据，零启动、零路径/凭据暴露）。
   - 新增引擎注册表，按 `Run` 锁定引擎解析 `claude | codex | pi | opencode | scripted`（未配置回落 `ScriptedAdapter`）。
2. **宿主绑定 MCP 自动注入（`src/harness/mcp-config.ts`）**：
   - 为每次运行生成隔离临时 MCP 配置文件（`os.tmpdir()`，`0o600`，`finally` 必删），注入 `src/mcp/daily-graph.ts` 与 `src/mcp/agent-mail.ts` 两个 native stdio MCP 并强绑宿主参数 `(dbPath, projectId, botId)`。
   - 严禁向命令行参数或配置文件注入 API Key/Token。
3. **加固子进程执行器与 4 个 CLI 适配器（`src/harness/process.ts`、`src/harness/cli-adapters.ts`、`scripts/live-smoke.mjs`）**：
   - `spawn`（`shell: false`）、按行缓冲解析 NDJSON/文本流、有界 `stderr` 采集并映射纯中文错误、运行期定时调用 `renewLease(runId, fencingToken)` 自动续租、`AbortSignal`/超时下 `SIGTERM → SIGKILL` 回收。
   - 实现 `ClaudeCliAdapter`（`claude` stream-json + `--mcp-config`）、`CodexCliAdapter`（`codex exec --json`）、`PiRpcAdapter`（`pi --mode rpc` stdin/stdout JSON-RPC）、`OpenCodeCliAdapter`（`opencode run --format json`），均支持注入可执行路径/参数便于无付费真实子进程测试；未知成本保持 `null`。
   - 提供需显式 `DAILY_LIVE_SMOKE=1` 才运行的 `apps/host/scripts/live-smoke.mjs`（默认绝不进 `npm test`）。
4. **仅回环 SSE 实时事件流（`src/service/events.ts`、`src/routes/events.ts`、`src/server.ts`）**：
   - 类型化 `EventBus` 在关键状态变更时广播 `run.started / step / heartbeat / paused / completed / failed / cancelled`、`home.updated`、`meeting.utterance`、`delivery.updated`。
   - `127.0.0.1`-only `GET /events` 与 `GET /events?projectId=<id>`（`text/event-stream; charset=utf-8`、`Cache-Control: no-store`、保活心跳、环形缓冲支持 `Last-Event-ID` 补拉、严格 `projectId` 隔离、断连清理监听）。
5. **守护进程生命周期与退避熔断（`src/daemon.ts`、`src/index.ts`）**：
   - `startHostDaemon`：数据目录 PID/锁文件互斥保护、启动自动 `recoverOnStartup()`、优雅 `SIGTERM/SIGINT` 关闭（中止活跃适配器、关闭 SSE、HTTP 与 SQLite）、以及供未来 Electron `utilityProcess` 看门狗复用的 `nextRestartDelayMs` 有界退避与崩溃循环熔断助手。
6. **四路径闭环测试（`tests/cli-harness.test.ts`、`tests/sse-daemon.test.ts`）**：
   - 4 个适配器全部用 `os.tmpdir()` 下真实 OS 模拟 CLI 子进程验证（零付费调用）：流式 `E4` 落盘、未知成本 `null` 保真、`0o600` MCP 配置直连真实 `daily-graph.ts` / `agent-mail.ts` 并在成功与中断后均清理、顽固子进程 `SIGTERM → SIGKILL` 零孤儿、自动租约心跳跨越短 TTL、畸形输出与非零退出脱敏报错。
   - 真实回环 SSE 实时推送、`projectId` 严格隔离、`Last-Event-ID` 补拉与断连清理。
   - 守护锁文件互斥、优雅关机、启动恢复与退避熔断；原有 92 项测试保持全绿。
- [x] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [x] Tab 2（Claude）跨家族只读质检通过且零写入

## 7. 验证命令与实测结果
- 工作树提交：`d62dc0ebd6b6e23ed06e51fe70f4a91d5a9c354a`（28 文件，全部位于 `apps/host/`，零外部 npm 依赖，最大单文件 `meeting.ts` 257 行）
- 合并提交：`5baa963c767617c8003c6c4b10a406c00c6be1b8`（`main`）
- `node scripts/check-governance.mjs` → `exit 0`（`Governance check PASSED`）
- `npm --prefix apps/host test` → `exit 0`（`112 pass / 0 fail / 0 skipped`，`17166.261ms`）
- Tab 2（Claude）独立只读 5 维质检：`PASS WITH NOTES`（`ctx_ba90fbfac480` / `msg_275af5ed8269`，零写入 `28` 项不变，新套连跑 3 遍全绿；无 `BLOCK` / `RETURN`）。
- 结转至阶段 8（`016`）的非阻塞备注：(1) 陈旧 PID 锁文件分支补自动化测试；(2) 损坏 `host.lock` JSON 映射纯中文 `HostError`；(3) `growth` 审批拦截敏感信息分支补发 `home.updated`。未验收边界：真实 4 CLI 联网集成因 `DAILY_LIVE_SMOKE=1` 按规未在 `npm test` 执行。
