---
id: 020-m4-stage12-skills-mcp-pty-github
type: backend
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix apps/host test"
---
# 施工单：里程碑 4 阶段 12 · 生态与工程闭环（战役 3）：`019` 备注收口、技能系统（`K1`）、连接器审批（`K2`）、任务终端（`N2`）与 GitHub PR/CI 联动（`M3/N3–N5`）

## 1. 目标与立项快照
- **基线提交**：`main @ 87bf93c`（`apps/host/` 阶段 1–11 `158/158` 零外部依赖；`apps/desktop/` `12/12` 已合入，本单不碰外壳与 UI）
- **关联产品规格**：[prd.md §2/§4/§5/§6](../../product/prd.md) · [A/K1–K2 详设](../../product/specs/A-K1-K2-bots-memory-plugins.md) · [M–O 详设](../../product/specs/M-O-engineering-delivery.md) · [019 归档施工单](../archive/019-m4-stage11-discussions-docs-library-search.md)
- **要解决的问题**：一次性收口 `019` 质检发现的 P1/P2/P4/P5 备注（技术文档入站误拒、盲审事实路径 400 阻断、`fdeer` 禁任盲审、触发器误递增与十六进制实体解析），并补齐 `K1` 技能管理与渐进加载、`K2` 审核后安装外部连接器（飞书 v1.0 只读）、`N2` 真实任务子终端，以及 `M3/N3–N5` 本地 Git diff 检查与可注入 `gh` CLI Issue/PR/CI 联动（新 SHA 自动作废旧绿灯 + 写操作走 `ToolAttempt unknown` 零重放）。

## 2. 防造轮子调研闸门
- 直接复用标准 `<name>/SKILL.md` 格式、官方 `git` / `gh` CLI 与 Node 22 原生 `node:child_process` / `node:sqlite`；**零新增 `apps/host/` 外部 npm 依赖、零自研 CI/CD 平台、零静默扫描 `~/.claude/skills` 或 `~/.codex/skills`**。

## 3. OpenDesign 视觉契约
- 纯后端 `apps/host/` 业务域与接口，不涉及任何前端 UI、`apps/desktop/` 或 `prototype/` 改动。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `apps/host/`（每个源码与测试文件 ≤ 300 行，零新增外部 npm 依赖）。
- **绝对禁区**：`AGENTS.md`、`DESIGN.md`、`docs/`、`packages/`、`scripts/`、`prototype/`、`experiments/`、`apps/desktop/`、根 `package.json`；**严禁** `git commit` / `git push`；**严禁**在 `npm test` 中访问真实 GitHub、调用付费模型或读取用户凭据。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [x] **`[隐私]` 禁偷扫与飞书只读边界**：导入外部技能目录必须经显式 `confirmed: true`；`mcp_connectors` 禁存明文密钥与 `shell: true`；飞书连接器 v1.0 严格仅放行只读权限。
- [x] **`[AI]` 独立盲审与技能零越权**：`fdeer` 严禁担任独立盲审员（`403`）；高优先级停用技能严禁静默回退到低优先级同名技能；Skill 仅提供说明参考，绝不授予执行权限。
- [x] **`[安全]` 零孤儿终端、SHA 绿灯作废与 `unknown` 零重放**：任务终端一律 `shell: false` 并按 `SIGTERM → SIGKILL` 随停用/关机回收；PR 更新 `headSha` 自动把旧 `passed` CI 置为 `pending`；外部 PR 写动作必走 `executeExternalAction`。

## 6. 验收清单与分级证据
1. **`019` QA P1/P2/P4/P5 收口**：
   - `documents.ts` 放行含 `/etc/...` / `stderr` / `token=` 的入站技术文档（脱敏守出站边界，并扩展敏感 JSON 键清单覆盖 `passwd`、`private_key`、`cookie`、`client_secret` 等）；
   - `discussions.ts` `blindPacket` 对历史事实中的路径/敏感词脱敏不 400 阻断；`reviewerBotId === 'fdeer'` 返回 `403`；
   - `v9.sql` 重建 `fact_changed` 触发器，仅在 `content` 或 `confirmation_tier` 实际变化时递增 `confirmed_revisions`；
   - `parser.ts` 修复 `&#x...;` / `&#X...;` 十六进制实体与跳过 JSON `null` 切片。
2. **增量迁移 `v9.sql`（`src/db/v9.sql`、`src/db/index.ts`）**：新增 `STRICT` 表 `skills`、`skill_feedback`、`mcp_connectors`、`repo_issues`、`repo_pull_requests`。
3. **`K1` 技能系统（`src/service/skills.ts`、`src/routes/skills.ts`、`src/service/context.ts`）**：`<name>/SKILL.md` 解析（拒路径穿越/软链）、`project > personal > imported > system` 仲裁（停用不回退）、显式导入（`confirmed: true`）、`👍/👎` 生成待审草稿、`assembleContext` 仅注入紧凑启用摘要。
4. **`K2` 外部连接器审批（`src/service/connectors.ts`、`src/routes/connectors.ts`）**：默认 `pending_review`、仅 `human` 可审批启用、拒明文密钥与 `shell: true`、飞书 v1.0 仅只读、严格 `projectId` 隔离。
5. **`N2` 任务子终端管理器（`src/service/terminal.ts`、`src/routes/terminal.ts`、`src/service/host.ts`）**：`shell: false`、持续运行避免 10 分钟默认模型超时误杀、拒含 `,` 绑定仓根、有界环形缓冲、限绑定仓/worktree 目录、SSE `terminal.output / exit`（脱敏且按 `projectId` 隔离）、`SIGTERM → SIGKILL` 随停/关机回收。
6. **`M3/N3–N5` 本地 Git diff 与 GitHub Issue/PR/CI 联动（`src/service/engineering.ts`、`src/routes/engineering.ts`、`src/server.ts`）**：本地 diff/分支/SHA 检查（零路径泄漏）；可注入 `gh` 适配器同步 Issue/PR/CI，`headSha` 变更作废旧绿灯，PR 写操作经 `executeExternalAction` 留证防重放。
7. **四路径闭环测试（`tests/stage12-skills-engineering.test.ts`、`tests/stage12-redact-hardening.test.ts`、`tests/migration.test.ts`、`tests/stage11-workspace.test.ts`）**：覆盖以上全部修复与正向/隔离/拒绝/恢复路径，原有 158 项测试保持全绿（同步更新 `stage11` 原用 `fdeer` 做盲审的断言与备份预期版本 `8 -> 9`）。
- [x] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [x] Tab 2（Claude）跨家族只读质检通过且零写入

## 7. 验证命令与实测结果
- **功能提交 / 合入提交**：`9ce9c2d`（`weitongxucc-dev/020-m4-stage12-skills-mcp-pty-github`，25 文件：14 M + 11 ??，全部位于 `apps/host/`，最大 300 行，零外部依赖）→ 合入 `main @ bc62622`。
- **首轮 QA 与 Fix 1**：首轮 Tab 2 Claude 返回 `BLOCK`（检出 `errors.ts` `redact()` 斜杠规则误伤 `/api/orders` 等正常文本与 `documents.ts` 敏感 JSON 锚点漏键）；Tab 1 Codex 完成 Fix 1（并补修终端 10 分钟超时误杀、含逗号路径提示、`&#X...;` 实体与 10 项回归测试）。
- **Tab 2 Claude 只读复检（`msg_b42eb77cc446`）**：`PASS WITH NOTES`（`P1-1 / P1-2 / P2-1 / P2-2 / P2-7` 已修复，`P2-6` 实质修复；零文件修改，`git status --short --untracked-files=all | wc -l = 25`）。
- **合入后 `main @ bc62622` 宿主机硬门禁**：
  - `node scripts/check-governance.mjs` → `PASSED`（`exit 0`）
  - `npm --prefix apps/host test` → `179/179 pass`、`0 fail / 0 skipped`（`45265.857042ms`，`exit 0`）
  - `npm --prefix apps/desktop test` → `12/12 pass`、`0 fail / 0 skipped`（`7060.304417ms`，`exit 0`）
- **延后非阻断备注（转入 `021` 收口）**：复数/前缀复合 JSON 敏感键、`redact()` 剩余边缘形态（`path:/etc/passwd`、`x/etc/passwd`、`"see /etc, ok"`、`credential=/session=/jwt=/signature=`）。
- **未验收边界**：真实 GitHub / 飞书 / 付费模型 / 实体麦克风与离线 ASR 未在单元测试中触发。
