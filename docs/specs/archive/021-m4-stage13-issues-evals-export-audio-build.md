---
id: 021-m4-stage13-issues-evals-export-audio-build
type: backend
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix apps/host test"
---
# 施工单：里程碑 4 阶段 13 · 验收评测、可验证导出与采音构建就绪（战役 4）：`019/020` 备注收口、分歧闭环、问题追踪（`H1–H2`）、验收回归套件、脱敏交付包导出（`I1–I2`）与录音侧车编译脚本

## 1. 目标与立项快照
- **基线提交**：`main @ bc62622`（`apps/host/` 阶段 1–12 `179/179` 零外部依赖；`apps/desktop/` `12/12` 已合入，本单不碰外壳与 UI）
- **关联产品规格**：[prd.md §4/§5/§6/§8](../../product/prd.md) · [H–I 详设](../../product/specs/H-I-issues-acceptance-delivery.md) · [F1–F4 详设](../../product/specs/F1-F4-quick-meeting-and-asr.md) · [020 归档施工单](../archive/020-m4-stage12-skills-mcp-pty-github.md)
- **要解决的问题**：一次性收口 `019/020` 质检残留备注（盲审分歧未闭环阻断冻结、复数/复合 JSON 敏感键、`redact()` 剩余边缘形态、短 ASCII 检索大小写不一致），并补齐 `H1` 项目问题与不可变验收范围、`H2` 模型无关的脱敏验收回归套件（Evals）、`I1–I2` 严格脱敏且可校验 SHA-256 的真实本地交付包导出，以及可复现的 macOS 录音侧车编译与离线冒烟脚本。

## 2. 防造轮子调研闸门
- 直接复用 Node 22 原生 `node:sqlite` / `node:crypto` / `node:fs` / `node:child_process`、既有 `portal()` 脱敏投影、既有 `Probe.swift` / `Capture.swift` 与系统 `swiftc`；**零新增 `apps/host/` 外部 npm 依赖、零自研 Eval 云平台或电子签章系统**。

## 3. OpenDesign 视觉契约
- 纯后端 `apps/host/` 业务域与脚本，不涉及任何前端 UI、`apps/desktop/` 或 `prototype/` 改动。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `apps/host/`（每个源码、测试与脚本文件 ≤ 300 行，零新增外部 npm 依赖）。
- **绝对禁区**：`AGENTS.md`、`DESIGN.md`、`docs/`、`packages/`、`scripts/`、`prototype/`、`experiments/`、`apps/desktop/`、根 `package.json`；**严禁** `git commit` / `git push`；**严禁**在 `npm test` 中调用付费模型、真实 GitHub/飞书、网络请求、`swiftc` 或实体麦克风。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [x] **`[AI]` 独立盲审与分歧闭环**：`counter_evidence` / `insufficient_evidence` / `alternative_exists` 必须产生 `open` 分歧记录，未由人工裁决前严禁冻结立项稿（`409 UNRESOLVED_DISSENT`）。
- [x] **`[安全]` 导出零泄露、防篡改与公式注入中和**：交付包导出仅投影自 `portal()` 脱敏结构，严禁在 HTTP 返回或导出内容中泄露本机路径、提示词、Bot 讨论、凭据或成本；CSV 必须中和前导 `= + - @ \t \r \n` 公式注入；目录禁止覆盖与穿越，`0o700/0o600` 原子写入。
- [x] **`[隐私]` 真实成本与诚实状态**：无证据项目问题仅留 `draft`；Evals 在通过数为 0 或存在未知成本时必须返回 `null`（`unknown`）；`npm test` 严禁依赖联网、付费 API 或真机麦克风。

## 6. 验收清单与分级证据
1. **`019/020` 质检备注收口**：
   - `discussions.ts`：反方盲审分歧写入 `dissent_resolutions`，仅 `human` 可裁决（非人 `403`），当前版本存在 `open` 分歧时 `freezeDraft` 返回 `409 UNRESOLVED_DISSENT`；
   - `documents.ts`：扩展 JSON 敏感键正则，覆盖复数与复合键（`tokens`、`passwords`、`secrets`、`cookies`、`credentials`、`sessions`、`secret_key_id`、`sessionId` 等）；
   - `errors.ts`：补齐 `credential=`/`session=`/`jwt=`/`signature=` 及 `path:/etc/passwd`、`x/etc/passwd`、`"see /etc, ok"` 脱敏，且不误伤合法网址、`GET /api/orders`、正则与中文斜杠；
   - `search.ts`：`<3` 字符 ASCII 检索与 FTS5 `trigram` 保持一致的大小写不敏感语义。
2. **增量迁移 `v10.sql`（`src/db/v10.sql`、`src/db/index.ts`）**：新增 `STRICT` 表 `dissent_resolutions`、`project_issues`、`acceptance_scopes`、`eval_suites`、`eval_cases`、`eval_runs`、`eval_case_results`、`delivery_exports`。
3. **`H1` 项目问题与不可变验收范围（`src/service/issues.ts`、`src/routes/issues.ts`）**：挂载 `/projects/:id/problems`（避开 Stage 12 的 GitHub `/issues`），无证据保持 `draft`、重复 `(projectId, sourceKey)` 返回 `409`、版本化不可变 `acceptance_scopes`（`S-01 → S-02`）、严格 `projectId` 隔离。
4. **`H2` 模型无关验收回归套件（`src/service/evals.ts`、`src/routes/evals.ts`）**：脱敏样例、可注入评估器/模型重放、不可变 `eval_runs` 统计通过率/漏报率/误报率/回归数与单份合格成本（零通过或未知成本为 `null`）、严格 `projectId` 隔离。
5. **`I1–I2` 可验证脱敏交付包导出（`src/service/export.ts`、`src/service/export-format.ts`、`src/routes/export.ts`）**：冻结/签收后支持导出 `markdown` / `html`（转义无外链） / `csv`（中和公式注入）+ `manifest.json`（SHA-256），原子 `0o700/0o600` 写入且禁覆盖禁穿越，HTTP 返回零本机路径，提供 `/verify` 篡改检测。
6. **macOS 录音侧车编译与冒烟脚本（`apps/host/scripts/build-audio-sidecars.mjs`、`live-asr-smoke.mjs`、`apps/host/.gitignore`）**：零依赖 `shell: false` 导出纯 `buildPlan()` 供单测校验，`live-asr-smoke.mjs` 升级支持 `--probe` 与 `--benchmark <engine> <wav>`（严格受 `DAILY_LIVE_ASR_SMOKE=1` 保护）。
7. **四路径测试（`tests/stage13-issues-evals-export.test.ts`、`tests/stage13-dissent-privacy-audio.test.ts`、`tests/migration.test.ts`、`tests/stage11-workspace.test.ts`）**：同步更新备份预期版本 `9 -> 10`，覆盖全部新增能力与边界拒绝路径。
- [x] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [x] Tab 2（Claude）跨家族只读质检通过且零写入

## 7. 验证命令与实测结果
- **功能提交 / 合入提交**：`c026c15`（`weitongxucc-dev/021-m4-stage13-issues-evals-export-audio-build`，23 文件：10 M + 13 ??，全部位于 `apps/host/`，最大 300 行，零外部依赖）→ 合入 `main @ ae9d577`。
- **Tab 2 Claude 独立五维只读 QA（`msg_cf7a4f293950`）**：`PASS WITH NOTES`（`P0 none`，`P1 none`，全部 5 维 `PASS`；两次复跑 `190/190` + 5 次 `audio-asr.test.ts` `20/20` 均绿、零文件修改，`git status --short --untracked-files=all | wc -l = 23`）。
- **合入后 `main @ ae9d577` 宿主机硬门禁（`task-2552`）**：
  - `node scripts/check-governance.mjs` → `PASSED`（`exit 0`）
  - `npm --prefix apps/host test` → `190/190 pass`、`0 fail / 0 skipped`（`51939.358875ms`，`exit 0`）
  - `npm --prefix apps/desktop test` → `12/12 pass`、`0 fail / 0 skipped`（`25815.131834ms`，`exit 0`）
- **侧车编译核验**：Tab 1 已在 macOS 单独执行 `node apps/host/scripts/build-audio-sidecars.mjs`，产出 Mach-O arm64 `probe` 与 `capture`（位于 `.gitignore` 的 `apps/host/.build/`）。
- **记录的 P2 非阻断备注（后续加固批次可一并处理）**：
  - (a) `errors.ts` `sanitizedText()` 子串键匹配可能误拒含 `max_tokens=100`、`tokenizer`、`secretary`、`possession:` 等合法技术文本；
  - (b) `errors.ts` `redact()` 对复数/复合自由文本键与反斜杠转义 JSON（`{\"token\":\"abc\"}`）仍有盲区，且第 42 行会遮蔽相对片段如 `src/var/logs/x`；
  - (c) `discussions.ts` 旧版本遗留的 `open` 分歧虽不阻塞新版本干净重审后冻结，但会持续保持 `open` 态；
  - (d) `export.ts` 在发布后校验/提交前若失败可能遗留未登记目录，且 `rmdirSync` 可能覆盖原始异常；
  - (e) 后续可补单测：`v10` 回填排除、`verify` 额外文件检测、HTTP `SUITE_CHANGED`、CSV 前导换行。
- **未验收边界**：真机双轨录音、真实语音基准、付费模型与真实 GitHub/飞书未在单元测试中触发。
