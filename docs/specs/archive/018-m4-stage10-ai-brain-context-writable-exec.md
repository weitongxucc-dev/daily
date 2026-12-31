---
id: 018-m4-stage10-ai-brain-context-writable-exec
type: backend
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix apps/host test"
---
# 施工单：里程碑 4 阶段 10 · AI 通电（战役 1）：3 层上下文装配、受控可写 Worktree、D3 写前审批、Fdeer 规划与会中副驾驶真模型接线

## 1. 目标与立项快照
- **基线提交**：`main @ 33fe18d`（`apps/host/` 阶段 1–8 `135/135` 零外部依赖；`apps/desktop/` 阶段 9 `12/12` + `test:electron` 已合入，本单不碰外壳与 UI）
- **关联产品规格**：[prd.md §3/§4/§6](../../product/prd.md) · [ADR-005 §2.2/§2.4/§2.5](../../decisions/005-v1-core-tech-architecture.md) · [017 归档施工单](../archive/017-m4-stage9-desktop-electron-shell-host-bridge.md)
- **要解决的问题**：终结“底层管道通了、但 AI 只收一行标题且锁死只读、会中副驾驶无模型评审器”的空壳状态。让 Bot 真正拿到 `SOUL + 脱敏经验 + 已确认企业事实 + 上游成果` 执行，支持受控隔离 Git Worktree 可写执行与 `D3` 写前人工审批，并接通 `Fdeer` 结构化拆解组队（`B1/B2`）与会中副驾驶真模型研判（`F2`），同时收口 `recovery.ts` 崩溃后恢复 `recording` 会议的历史备注。

## 2. 防造轮子调研闸门
- 直接复用已落地的 4 套本机官方 CLI 适配器（`claude / codex / pi / opencode`）、`node:sqlite` 与原生 `git worktree`；**零自研通用 Agent Loop、零自研 LLM HTTP SDK、零正则硬解自然语言意图、零新增 `apps/host/` 外部 npm 依赖**。

## 3. OpenDesign 视觉契约
- 纯后端与 AI 能力层（`apps/host/`），不涉及任何前端 UI、`apps/desktop/` 或 `prototype/` 改动。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `apps/host/`（每个源码与测试文件 ≤ 300 行，零新增外部 npm 依赖）。
- **绝对禁区**：`AGENTS.md`、`DESIGN.md`、`docs/`、`packages/`、`scripts/`、`prototype/`、`experiments/`、`apps/desktop/`、根 `package.json`；**严禁** `git commit` / `git push`；**严禁**在 `npm test` 中发起真实付费模型调用、访问外网或依赖实体麦克风。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [x] **`[安全]` 受控可写边界与零路径/凭据泄漏**：默认仍保持 `read_only`；仅当项目已绑定合法本地 Git 仓库且任务解析策略显式含 `'write'` 权限时才允许 `workspace_write`，且必须在 `os.tmpdir()` 隔离 worktree 中执行并清理（绝不直改主仓）；所有子进程 `shell: false`，报错不暴露路径/`stderr`/堆栈。
- [x] **`[隔离]` 严格按项目装配上下文与防注入**：上下文装配仅允许读取当前 `projectId` 的 `confirmed_fact`（`conflict_pending=0`）、已确认图谱、上游依赖成果与项目记忆，严禁混入未确认草稿或他项目客户数据（同一 `botId` 经人工审批脱敏的 `cross_project_sanitized` 成长资产依 `prd.md §4/§5` 跨项目复用），外部文本包裹非信任数据边界标记。
- [x] **`[AI]` 严禁正则硬解意图与代批**：`Fdeer` 分工规划与会中副驾驶一律通过结构化 JSON 协议对接本机 CLI（零 regex 意图解析）；`D3` 审批与规划确认仅允许 `actor === 'human'`（AI 自批 `403`）；不得静默重启用已停用骨干，无合适执行者时落为 `self`。

## 6. 验收清单与分级证据
1. **增量迁移 `v7.sql` 与崩溃恢复加固（`src/db/v7.sql`、`src/db/index.ts`、`src/service/recovery.ts`）**：
   - 新增 `project_repos`、`action_approvals`、`work_item_plans` 三张 `STRICT` 表。
   - `recoverOnStartup()` 同步将崩溃遗留的 `meetings.status='recording'` 转为 `'paused'` 并将其 `interim` 逐字稿置 `'pending_review'`（收口阶段 9 备注）。
2. **3 层上下文装配器（`src/service/context.ts`、`src/harness/index.ts`、`src/service/runner.ts`）**：
   - `assembleContext(db, projectId, botId, itemId)` 装配：(1) 最新不可变 `SOUL` 版本与安全规则；(2) 至多 5 条启用态脱敏 `bot_growth_assets`；(3) 仅 `confirmed_fact`（`conflict_pending=0`）+ 已确认图谱摘要 + 上游依赖成果 + 可选 `fail-open` 的 `memory.recall()`；严禁包含草稿或他项目内容。
   - 将装配后的 `prompt`、`workMode: 'read_only' | 'workspace_write'` 与可选 `workspaceDir` 传入 `Context`。
3. **受控可写 Git Worktree 执行（`src/harness/worktree.ts`、`src/harness/cli-adapters.ts`、`src/harness/mcp-config.ts`、`src/settings/policy.ts`、`src/server.ts`）**：
   - `POST /projects/:id/repo` 与 `GET /projects/:id/repo`：校验合法本地 Git 仓库，错误不泄漏路径。
   - `read_only`（默认）保持原只读参数；`workspace_write` 须同时满足「已绑定仓库 + 任务策略显式含 `'write'`」，否则 `403 PERMISSION_DENIED`。
   - `worktree.ts` 通过 `shell: false` 在 `os.tmpdir()` 创建隔离 `git worktree`，注入受控写参数执行 CLI（`claude --allowedTools Read,Edit,Write,Bash,mcp__daily-graph,mcp__agent-mail --permission-mode acceptEdits`、`codex --sandbox workspace-write` 等），采集真实 `git diff` 摘要落为任务 `artifact`，`finally` 必删临时 worktree（主仓零改动）。
4. **`D3` 写前动作审批闸门（`src/service/approvals.ts`、`src/service/home.ts`、`src/server.ts`）**：
   - `GET/POST /projects/:id/approvals`、`POST /approvals/:id/decide`。
   - 待审记录直出零模型 `controlRoom(db)` 首页（提交后发 `home.updated`）。
   - 仅允许 `actor === 'human'` 裁决（`actor === 'ai'` 返回 `403`）；已决记录不可二次改写（`409`）。
5. **真实 AI 大脑接线：`Fdeer` 规划（`B1/B2`）与会中副驾驶（`F2`）（`src/harness/llm-caller.ts`、`src/service/fdeer.ts`、`src/service/copilot.ts`、`src/routes/meetings.ts`、`src/server.ts`、`scripts/live-smoke.mjs`）**：
   - `llm-caller.ts`：`runStructuredPrompt` 复用既有本机 CLI 适配器并执行严格 JSON Schema 校验。
   - `fdeer.ts`：`draftPlan` 仅读取在岗且获本项目授权的 Bot（绝不偷偷启用已停用成员，无合适执行者落 `self`），写入 `work_item_plans`（`draft`）；`confirmPlan` / `rejectPlan` 仅允许 `actor === 'human'`，确认后原子创建 `work_items`（`待安排`，不自动开工）与 `work_item_dependencies`，二次操作 `409`。路由：`POST/GET /projects/:id/fdeer/plans`、`POST /fdeer/plans/:id/confirm`、`POST /fdeer/plans/:id/reject`。
   - `copilot.ts`：新增默认 CLI 评审器 `createModelReviewer`（非 `scripted` 引擎时通过 `runStructuredPrompt` 研判，保留快照竞态校验与严格 `evidence.has(evidenceId)` 引用围栏；未配置或 `scripted` 时诚实返回 `{ suggestions: [], unavailable: true }`）。
   - 升级 `scripts/live-smoke.mjs`（严格 `DAILY_LIVE_SMOKE=1` 门控，不进 `npm test`）覆盖真实上下文 + 隔离 worktree + MCP + Fdeer/Copilot 冒烟。
6. **四路径验证测试（`tests/ai-brain.test.ts`）**：
   - `recording` 会议崩溃恢复 + `interim` 置 `pending_review`；
   - 3 层上下文装配（`SOUL` + `≤5` 条脱敏资产 + 仅 `confirmed_fact` + 跨项目隔离）；
   - 真实临时 Git 仓 + 模拟 OS CLI 子进程可写 worktree（主仓未动、diff 落盘、缺 `'write'` 返回 `403`、worktree 必删）；
   - `D3` 审批闸门（首页可见、AI 自批 `403`、人工决断、重复裁决 `409`）；
   - `Fdeer` 规划草案（禁用/未授权成员落 `self`、人工确认落 `待安排` 与依赖、重复确认 `409`）；
   - 会中副驾驶 `createModelReviewer`（有效 `evidenceId` 通过、幻觉 `evidenceId` 拒绝）；
   - 原有 135 项 `apps/host` 测试保持全绿。
- [x] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [x] Tab 2（Claude）跨家族只读质检通过且零写入

## 7. 验证命令与实测结果
- 工作树提交：`e2b2efaf0572875d1b42d0c5ae9e216b69f1a69f`（26 文件，全部位于 `apps/host/`，零外部 npm 依赖，最大单文件 `tests/ai-brain.test.ts` 288 行）
- 合并提交：`fdecfe93630f4561d7e3e8fe9fe5c2f0ee1c01cd`（`main`）
- 首轮 Tab 2 阻断（`ctx_655e6171ff7e` / `msg_0859fc2085bf`）已于 Fix 1 收口：移除 `context.ts` 对 `cross_project_sanitized` 成长资产的 `p.projectId=?` 过滤（项目事实/图谱/上游/记忆仍严格按 `projectId` 隔离）；收窄 `errors.ts` `publicText` 路径正则放行 `/foo/` 与 `/api/orders` 等正常代码与接口文本。
- 主分支合并后全量实测：
  - `node scripts/check-governance.mjs` → `exit 0`（`Governance check PASSED`）
  - `npm --prefix apps/host test` → `exit 0`（`147 pass / 0 fail / 0 skipped`，`28900.46575ms`）
  - `npm --prefix apps/desktop test` → `exit 0`（`12 pass / 0 fail / 0 skipped`，`7708.620458ms`）
- Tab 2（Claude）复审：`PASS WITH NOTES`（`ctx_912e982cf52a` / `msg_ae61123dce79`，零写入 `26` 项不变；无 `BLOCK` / `RETURN`）。
- 结转至阶段 11（`019`）的非阻塞备注：(1) `publicText` 根路径分支补左侧边界（放行 `https://example.com/docs/Users/guide`）并拦截裸目录 `/etc/`；(2) `tests/errors.test.ts` 补 `ghp_`、`API_KEY=`、`-----BEGIN PRIVATE KEY` 断言。未验收边界：真实 4 CLI 联网冒烟（`DAILY_LIVE_SMOKE=1`）与 Codex 原生 `workspace-write` 沙箱实跑。
