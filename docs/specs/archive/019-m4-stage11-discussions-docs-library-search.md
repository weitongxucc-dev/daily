---
id: 019-m4-stage11-discussions-docs-library-search
type: backend
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix apps/host test"
---
# 施工单：里程碑 4 阶段 11 · 核心业务域补齐（战役 2）：多 Bot 讨论与 12 项立项工作稿、项目文档与个人资料库、诚实文件解析、全局检索与原子备份

## 1. 目标与立项快照
- **基线提交**：`main @ fdecfe9`（`apps/host/` 阶段 1–10 `147/147` 零外部依赖；`apps/desktop/` `12/12` 已合入，本单不碰外壳与 UI）
- **关联产品规格**：[prd.md §3/§5/§6](../../product/prd.md) · [data-and-api.md](../../data-and-api.md) · [018 归档施工单](../archive/018-m4-stage10-ai-brain-context-writable-exec.md)
- **要解决的问题**：补齐之前盘点出的两大业务缺口——`E1–E3 / M1`（自由会话、项目多群聊讨论、12 项《立项工作稿》块级人工锁与独立盲审）与 `G4 / J1–J4 / L2–L3`（项目文档、个人资料库、诚实文件解析与 `C14` 表格锚点、跨 5 源全局搜索与原子 `0o600` 备份），同时收口 `018` 留下的 `publicText` URL 路径边界与裸目录备注。

## 2. 防造轮子调研闸门
- 直接复用 Node 22 原生 `node:sqlite`（`FTS5 trigram` + `VACUUM INTO`）、`node:crypto` 与既有 `publicText` / `context.ts` / `board.ts`；**零新增 `apps/host/` 外部 npm 依赖、零正则硬解自然语言意图、零伪造解析结果**。

## 3. OpenDesign 视觉契约
- 纯后端 `apps/host/` 核心业务域与接口，不涉及任何前端 UI、`apps/desktop/` 或 `prototype/` 改动。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `apps/host/`（每个源码与测试文件 ≤ 300 行，零新增外部 npm 依赖）。
- **绝对禁区**：`AGENTS.md`、`DESIGN.md`、`docs/`、`packages/`、`scripts/`、`prototype/`、`experiments/`、`apps/desktop/`、根 `package.json`；**严禁** `git commit` / `git push`；**严禁**在 `npm test` 中发起真实付费模型调用或访问外网。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [x] **`[真实性]` 零空垃圾记录与诚实文件解析**：空会话未发送首条消息前 0 行落库；拒绝空白笔记/文档；二进制/加密/扫描件一律标 `unparsed_manual_review`（`未解析，需人工核对`），严禁虚构正文或页码。
- [x] **`[隔离]` 个人资料库零外发与跨客户硬隔离**：`scope='personal'`（`projectId=NULL`）默认 `outboundAllowed=false`，绝不进入项目 AI 上下文或项目检索；跨项目复制仅允许显式选段脱敏。
- [x] **`[AI]` 人工锁不可覆写、独立盲审不自启用骨干**：`human_locked=1` 段落禁被 AI 覆盖（`409 BLOCK_LOCKED` 改记冲突提案）；独立盲审禁自审，无合规审查员时标 `pending_independent_review=1`，绝不偷偷启用已停用 `紫烟`。

## 6. 验收清单与分级证据
1. **`018` QA 备注收口（`src/errors.ts`、`tests/errors.test.ts`）**：`publicText` OS 根前缀补左侧边界，放行 `https://example.com/docs/Users/guide` 等公网 URL，同时仍拦截本机路径与裸 `/etc/`；补 `ghp_`、`API_KEY=`、`-----BEGIN PRIVATE KEY` 断言。
2. **增量迁移 `v8.sql`（`src/db/v8.sql`、`src/db/index.ts`）**：新增 `STRICT` 表 `conversations`、`conversation_messages`、`proposal_drafts`、`proposal_draft_blocks`、`proposal_reviews`、`documents`、`document_chunks` 与全局搜索索引。
3. **多 Bot 讨论、12 项立项工作稿与独立盲审（`E1–E3 / M1`，`src/service/discussions.ts`、`src/routes/discussions.ts`）**：自由会话 0 行首启、并行群聊隔离、升格项目讨论/待安排任务（不自动开工）、12 项工作稿 `human_locked`、4 态独立盲审（禁自审、不偷启用停用成员）、`0 Token` `lastSyncedFactRev` 事实增量提醒、人工冻结基线不可篡改（`409`）。
4. **项目文档、个人资料库与诚实文件解析（`G4 / J1–J4`，`src/service/parser.ts`、`src/service/documents.ts`、`src/routes/documents.ts`）**：项目/个人严格隔离与显式脱敏选段复制；零依赖解析 `.txt / .md / .json / .csv`（含 `C14` 真实单元格锚点）/ `.html` / `.xml`，二进制/加密/扫描件诚实标 `unparsed_manual_review`；拒绝空记录。
5. **跨 5 源全局搜索与原子本地备份（`L2 / L3`，`src/service/search.ts`、`src/service/backup.ts`、`src/server.ts`）**：`GET /search` 跨任务/事实/会议原话/会话/文档切片检索（`trigram` + `<3` 字回退），严格围栏防跨项目与个人库串读；`VACUUM INTO` 原子 `0o600` 备份导出 + SHA-256 与完整性校验，HTTP 不泄漏本机绝对路径。
6. **四路径闭环测试（`tests/stage11-workspace.test.ts`、`tests/migration.test.ts`、`tests/errors.test.ts`）**：覆盖以上全部正向/隔离/拒绝/恢复路径，原有 147 项测试保持全绿。
- [x] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [x] Tab 2（Claude）跨家族只读质检通过且零写入

## 7. 验证命令与实测结果
- 工作树提交：`fe480c81d135c20c68fa4dfe20fe116c7c153f24`（15 文件，全部位于 `apps/host/`，零外部 npm 依赖，最大单文件 `tests/migration.test.ts` 293 行）
- 合并提交：`87bf93c9f1959e1ff765a3ef624752fb03d9485a`（`main`）
- 主分支合并后全量实测：
  - `node scripts/check-governance.mjs` → `exit 0`（`Governance check PASSED`）
  - `npm --prefix apps/host test` → `exit 0`（`158 pass / 0 fail / 0 skipped`，`24189.35925ms`）
  - `npm --prefix apps/desktop test` → `exit 0`（`12 pass / 0 fail / 0 skipped`，`6146.306375ms`）
- Tab 2（Claude）只读质检：`PASS WITH NOTES`（`ctx_4e87b9999e04` / `msg_48079fb490db`，零写入 `15` 项不变；无 `BLOCK` / `RETURN`）。
- 结转至阶段 12（`020`）的 P1/P2/P4/P5 备注：(1) `documents.ts` 入站放行含路径/日志关键词的合法技术文档（脱敏守出站边界）；(2) `discussions.ts` `blindPacket` 对历史事实路径脱敏而非 400 阻断；(3) `discussions.ts` 禁止 `fdeer` 担任独立盲审员（`403`）；(4) `fact_changed` 触发器限定 `content`/`confirmation_tier` 实际变化；(5) `parser.ts` 修复十六进制数字实体与跳过 JSON `null` 切片。其余低优备注（反方质疑 `resolution` 闭环、短 ASCII 检索大小写、自由会话预检）记录待后续迭代。
