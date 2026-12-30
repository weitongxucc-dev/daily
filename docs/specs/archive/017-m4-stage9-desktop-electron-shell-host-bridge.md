---
id: 017-m4-stage9-desktop-electron-shell-host-bridge
type: feature
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix apps/host test"
  - "npm --prefix apps/desktop run typecheck"
  - "npm --prefix apps/desktop run build"
  - "npm --prefix apps/desktop test"
---
# 施工单：里程碑 4 阶段 9 · Electron 桌面壳、`daily-host` 托管桥接与真实后端竖切片联调

## 1. 目标与立项快照
- **基线提交**：`main @ b47995b`（`apps/host/` 阶段 1–8 `009–016` 全部完成，零外部 npm 依赖，`135/135` 通过）
- **关联产品规格**：[ADR-005 §2.1/§2.6/§2.7](../../decisions/005-v1-core-tech-architecture.md) · [DESIGN.md](../../../DESIGN.md) · [data-and-api.md](../../data-and-api.md) · [016 归档施工单](../archive/016-m4-stage8-audio-asr-sidecar.md)
- **要解决的问题**：在不触碰 `prototype/` 且保留 UI 持续精修空间的前提下，搭建安全隔离的 `apps/desktop/` Electron + React 19 + TypeScript 正式桌面壳，通过 `HostSupervisor` 托管本机 `daily-host` 并打通真实 HTTP + SSE 竖切片（零假数据、零凭据进 Renderer、按项目隔离 `WebContentsView`），同时支持 `apps/host/src/index.ts` 通过 `DAILY_DATA_DIR` 指定隔离数据目录。

## 2. 防造轮子调研闸门
- 直接复用官方 `electron`、`react` 19、`typescript`、`vite` 与 `lucide-react`，后端直接复用已完成且零外部依赖的 `apps/host/`（Node 22 原生 `node:sqlite` + `node:http` + SSE）；**零重写后端核心逻辑、零新增 `apps/host/` 外部依赖**。

## 3. OpenDesign 视觉契约
- 严格遵循 [DESIGN.md](../../../DESIGN.md) 纯中性配色令牌（浅色 `#F2F3F5` / `#141518`，深色 `#101114` / `#F2F3F5`，零暖黄/米黄）、L1–L6 交互层级与状态真实性原则（§2.2 / §2.4 / §2.5 / §2.6）；仅实现与真实 `apps/host/` 接口对齐的干净竖切片，不硬编码报销案例或假数据。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：`apps/desktop/` 全部目录，以及 `apps/host/src/index.ts`（仅限增加 `dataDir: process.env.DAILY_DATA_DIR || undefined` 支持，保持 `apps/host/` 零外部依赖与 135 项测试全绿）。所有源码与测试文件 ≤ 300 行。
- **绝对禁区**：`AGENTS.md`、`DESIGN.md`、`docs/`、`packages/`、`scripts/`、`prototype/`、`experiments/`、根 `package.json`；**严禁** `git commit` / `git push`；**严禁**在 `npm test` 中发起真实付费模型调用、访问外网或依赖实体麦克风。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [x] **`[安全]` Electron 隔离与零凭据进 Renderer**：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、严格 CSP（`default-src 'self'`）；Renderer 严禁直接接触 `fs`、SQLite、环境变量或 API Key；仅暴露冻结的 `window.daily` 最小桥接接口。
- [x] **`[隔离]` `WebContentsView` 按项目隔离与协议白名单**：使用 `session.fromPartition('persist:daily-project-' + projectId)`，严格仅放行 `http:` / `https:`，阻断 `file:` / `javascript:` / `data:`。
- [x] **`[真实性]` 零假数据与零工程黑话**：严禁硬编码示例客户/会议/任务；空库首启呈现干净空态；面向用户的界面与报错严禁出现工程术语（通过 `scripts/check-governance.mjs` 前端黑话扫描）。
- [x] **`[宿主]` 守护退避熔断与零孤儿进程**：`HostSupervisor` 启动 `apps/host/src/index.ts` 一律 `shell: false`；macOS 关窗保活后台，退出应用时优雅关闭 `daily-host` 零孤儿残留；崩溃重启带退避上限与熔断。

## 6. 验收清单与分级证据
1. **Electron 主进程、Preload 与 `HostSupervisor`（`apps/desktop/electron/`）**：
   - `apps/desktop/package.json`（React 19、TypeScript、Vite、Lucide、Electron），安装、类型检查、构建、测试命令齐全。
   - `host-supervisor.ts`：`shell: false` 拉起 `apps/host/src/index.ts`（`HOST=127.0.0.1`、`PORT=0`、`DAILY_DATA_DIR`），解析 stdout `{ port }` 并轮询 `GET /health`，实现有界指数退避与崩溃熔断，退出应用优雅回收零孤儿（macOS 关窗不断活）。
   - `project-browser.ts`：按 `projectId` 隔离 `WebContentsView` 分区，`http:` / `https:` 白名单校验（拦截 `file:` / `javascript:` / `data:`）。
   - `preload.ts` / `ipc.ts` / `main.ts`：开启 `contextIsolation`、`sandbox`，禁用 `nodeIntegration`，严格 CSP，冻结 `window.daily`（`request`、`subscribeEvents`、`browser`、`app`）。
2. **React 19 + TS Renderer 真实后端竖切片（`apps/desktop/src/`）**：
   - `lib/bridge.ts` + `lib/sse.ts`：Electron 内走 `window.daily`，开发/浏览器测试态支持本机回环代理；零硬编码演示数据。
   - 左侧栏（`首页` 实时待决角标、`快捷会议`、`助手与能力`、`企业项目` L2 原地 `+` 创建 → `POST /projects`、底部真实 `/health` · `/engines/probe` · `/audio/preflight` 指示灯与浅深色切换）+ 右侧工作区 `[◫]`（`Cmd/Ctrl+J` 开关、可拖拽分栏）。
   - `首页`：`GET /home/control-room` + SSE `home.updated / run.*`，零数据呈现安静空态。
   - `企业项目`：`事实`（`GET/POST /projects/:id/facts` 与 `impacts`）、`看板`（`GET /projects/:id/board`、L2 原地 `POST /work-items` 自动展开高亮且二次新建无旧值残留、启动/暂停/取消/续跑与实时 SSE）、`交付`（`GET /projects/:id/deliveries` 与只读客户视图开关）。
   - `助手与能力`：`GET/POST/PATCH /bots`、`GET /engines/probe`、`GET /bots/:id/soul`。
   - `快捷会议`：干净 `ready` 空态（未开录/未写手记不落库），左右↔上下自动分屏（保留滚动与未发输入），接入 `/audio/preflight`、`/audio/models`、`/audio/policy`、`POST /meetings`、`utterances`、`archive` 与 SSE `meeting.utterance`。
   - 右侧工作区 `[◫]`：E4 执行轨迹（`GET /traces/:runId`）、项目浏览器栏（`WebContentsView` + 安全提示回退）、设置与语音策略（`GET/PATCH /settings`、`GET/PUT /audio/policy`）。
3. **自动化测试与无头浏览器冒烟（`apps/desktop/tests/`）**：
   - `host-bridge.test.ts`：以 `os.tmpdir()` `DAILY_DATA_DIR` 真实拉起 `daily-host`，串联健康检查、回环围栏、零数据首页 → 建项目 → 建助手 → 建任务并运行 → SSE `run.*` → 待开始会议（0 行落库）→ 发言 → 归档 → 跨项目隔离 → 优雅退出零孤儿。
   - `security.test.ts`：验证 Electron 安全配置、URL 白名单拦截、项目分区隔离、退避熔断及零路径/凭据泄漏。
   - 无头 Chromium 冒烟验证构建产物 `apps/desktop/dist` 直连真实回环 `daily-host`：零控制台/页面报错、零工程黑话、新建项目刷新后持久化留存。
- [x] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [x] Tab 2（Claude）跨家族只读质检通过且零写入

## 7. 验证命令与实测结果
- 工作树提交：`4d9d26ace44e271afac1f03733211c087f064990`（26 文件：`apps/desktop/` 25 项 + `apps/host/src/index.ts` `+3/-1`，最大单文件 `tests/browser.test.ts` 205 行，`apps/host/` 保持零外部依赖）
- 合并提交：`312b1d51f58f1d12c5a3d8ac825ee9bb0b74df3b`（`main`）
- 首轮 Tab 2 阻断（`ctx_5c0990431141` / `msg_7be8e19d555a`）已于 Fix 1 收口：`electron/transport.ts` 移除裸 `[/\\]` 误杀并保留真实凭据与路径拦截，透传安全中文 `userMessage`，同步收口 `/audio/policy` 跨组件刷新、`ipc.ts` 销毁守卫与熔断停止轮询、`Bots.tsx` 取消清草稿、`Projects.tsx` 显式报错重试、`host-supervisor.ts` `stop()/launch()` 竞态、`main.tsx` 搜索框 `Esc stopPropagation`、`project-browser.ts` 销毁守卫与 `Dock.tsx` `.catch()`。
- 主分支合并后全量实测：
  - `npm --prefix apps/desktop ci` → `exit 0`
  - `node scripts/check-governance.mjs` → `exit 0`（`Governance check PASSED`）
  - `npm --prefix apps/host test` → `exit 0`（`135 pass / 0 fail / 0 skipped`）
  - `npm --prefix apps/desktop run typecheck` → `exit 0`
  - `npm --prefix apps/desktop run build` → `exit 0`（Vite 对依赖 `"use client"` 1 条非阻断提示）
  - `npm --prefix apps/desktop test` → `exit 0`（`12 pass / 0 fail / 0 skipped`，`5686.917584ms`）
  - `npm --prefix apps/desktop run test:electron` → `exit 0`（`Electron bridge, project web sessions and host lifetime passed`）
- Tab 2（Claude）复审：`PASS WITH NOTES`（`ctx_36af6044e40e` / `msg_2d72db08d47f`，零写入 `26` 项不变；无 `BLOCK` / `RETURN`）。
- 结转至阶段 10 的非阻塞备注：(1) `electron/transport.ts` `unixPath`/`windowsPath` 补强中文紧邻路径、`/Applications`、`C:/` 与 `file:///` 识别；(2) `safeMessage` 字符集当前较保守；(3) `apps/host/src/service/recovery.ts` 崩溃后恢复 `recording` 会议状态（及若干小 UX 备注）。未验收边界：打包 `.dmg`/签名/公证、外部站点真实浏览、硬件麦克风/ASR、付费 CLI 与慢速长任务暂停续跑。
