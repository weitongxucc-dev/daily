---
id: 005-exp-p0-3-bitemporal-isolation
type: ai-logic
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix experiments/p0-3-bitemporal-isolation test"
---
# 施工单：P0-3 双时态上下文、变更影响传播与跨客户隔离实验

## 1. 目标与立项快照
- **基线提交**：`main @ 1b9dc9c`（已合入 `002` / `003` 实验基线）
- **关联产品规格**：[G3-G5-org-and-process-graph.md](../../product/specs/G3-G5-org-and-process-graph.md) · [ADR-005](../../decisions/005-v1-core-tech-architecture.md) · [data-and-api.md](../../data-and-api.md)
- **要解决的问题**：在隔离目录 `experiments/p0-3-bitemporal-isolation/` 实证 `ADR-005 §2.4` 三层记忆底座 + `G3/G5` 企业流程图谱隔离不变量：**单一 SQLite WAL/FTS5 双时态权威层 + 《报销制度 v1→v2》精准 `needs_review` 传播 + 宿主绑定 `projectId` 的只读 `daily_graph` MCP + 同名干系人防串权 + 离任交接硬阻断 + 第三层认知记忆 `fail-open` 与防提示词注入护栏**，产出实证报告 `REPORT.md`。

## 2. 防造轮子调研闸门
- **能否直接通过现成 MCP / Skill / Tool 联动解决？** 不可单独靠通用检索 MCP 解决；通用检索不含双时态 `validFrom/recordedAt`、业务图谱依赖传播与人工锁定防覆盖语义。
- **能否直接嵌入成熟开源组件或沿用成熟设计解决？**
  - 第一层权威业务事实直接复用 **Node 22 原生 `node:sqlite`（WAL + FTS5 全文检索）**；
  - 第三层认知记忆仅定义可替换适配器契约（对齐开源 `Hindsight` / MIT 与 `Mem0 / OpenMemory` / Apache 2.0），强制包裹提示词注入隔离定界符并实现超时 **`fail-open`**（跳过不卡主流程）。
- **若必须自建，为何只能自建？** 需用实测反例验证 Daily 专属红线：模型参数**不得**传入目标 `projectId`、`draft`/`rejected` 绝对不得漏入只读 `daily_graph` MCP、同名外部客户干系人绝不继承内部权限、且人改过的节点绝不被 AI 提案静默覆盖。

## 3. OpenDesign 视觉契约
- 纯数据/MCP/隔离底座前置实验，不涉及前端 UI。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `experiments/p0-3-bitemporal-isolation/` 目录内的实验源码、SQLite schema、只读 MCP 服务、自动化测试、局部 `.gitignore` 与 `REPORT.md`。
- **绝对禁区**：`AGENTS.md`、`DESIGN.md`、`docs/`、`packages/`、`scripts/`、`prototype/`、其他 `experiments/*`、根目录 `package.json`；**严禁** `git commit` / `git push`；严禁使用任何真实客户数据。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [x] **`[AI]` 严禁正则硬解制度变更与语义冲突**：规则冲突、来源支持/反对与影响传播必须基于显式图谱边、实体 ID 与结构化字段，严禁按节点标题字符串或正则硬匹配。
- [x] **`[后端]` 严禁跨客户串读与 `draft` 泄漏**：`daily_graph` MCP 仅由宿主绑定当前 `projectId`（工具 schema 禁止模型传 `projectId`），并硬过滤仅返回 `confirmed` 状态；`制造项目` 请求 `医药项目` ID 必须硬拒绝并记审计（绝不返回空数组冒充“没有”）。
- [x] **`[后端]` 不吞错、不覆盖人工修改**：禁止空 `catch {}`；AI 提案永不静默覆盖人工编辑/锁定的节点；历史签认快照保留当时显示名，绝不被干系人改名篡改。

## 6. 验收清单与分级证据
1. **三层存储与 SQLite WAL + FTS5 双时态检索**：按 `(validAt, recordedAt)` 精确查询任意历史截面，FTS5 全文检索严格受 `projectId` 隔离。
2. **《报销制度 v1 → v2》精准影响传播**：更新 `rule_official_01` 后仅直接关联节点与验收项（如 `AC4`）标为 `needs_review`，无关节点（如 `SAP 接口`）与已冻结历史签收保持不变；`F1 01:24` 反对意见仅记入分歧绝不充当已确认规则支撑。
3. **只读 `daily_graph` MCP 防注入与隔离对抗**：真实 stdio 通信；测试提示词注入试图传入 `projectId`、`draft`/`rejected` 节点泄漏、跨客户节点 ID 探测，全部硬拦截并入审计轨迹。
4. **同名外部干系人防串权与离任交接阻断**：构造与内部 FDE `张三` 同名的客户对接人，验证稳定 `entityId` 关联与权限完全隔离；标记仍有未完任务的 `陈浩` 离任时硬阻断静默删除，必须逐项移交或置未分配；改名同步现行视图而不篡改历史签认快照。
5. **人工修订锁定防 AI 静默覆盖**：人工锁定某节点后，AI 新提案只能生成差异 `draft` 待审，主节点内容完好保留。
6. **第三层认知记忆 `fail-open` 与注入定界符护栏**：模拟外部记忆服务超时/抛错时主流程正常继续（`fail-open` + 告警），召回内容强制包裹不可信数据隔离标记。
7. **`REPORT.md` 实测汇总**：列明全部断言、边界与里程碑 4 建议。
- [x] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [x] Tab 2（Claude）跨家族只读质检通过（`ctx_4a81f613f4ae`）且确认零写入

## 7. 验证命令与实测结果
- **分支与合并**：`weitongxucc-dev/005-exp-p0-3-bitemporal-isolation @ 9c07553`（11 个新增文件，零外部依赖），已合入 `main`。
- **实验报告**：[REPORT.md](../../../experiments/p0-3-bitemporal-isolation/REPORT.md)
- **宿主机硬门禁（均 `exit 0`）**：
  - `node scripts/check-governance.mjs` → `Governance check PASSED`
  - `npm --prefix experiments/p0-3-bitemporal-isolation test` → **`13 pass / 0 fail / 0 skipped`**（耗时 `835.94ms`）
- **Tab 2（Claude）跨家族只读质检**：`dispatchId=ctx_4a81f613f4ae`（`msg_b12bf82b265b`），零写入核验 `11/11`，5 维裁决：`工程实现=PASS WITH NOTES / 功能完整性=PASS WITH NOTES / 与PRD一致性=PASS / 产品设计合理性=PASS / 用户体验=PASS / 总裁决=PASS WITH NOTES`。
- **非阻断备注登记（责任人：里程碑 4 图谱与记忆底座施工单）**：
  1. `server.mjs:90` 运维日志 `stderr` 含原始错误码（非 UI 文案，正式版不透出前端）；
  2. `server.mjs:26-29` / `schema.sql:124-127` 拒绝审计待在 `E4` 调用层补记被探测 `nodeId`/`query`；
  3. `graph.mjs:99,106` 本轮仅覆盖一跳依赖与 `v1→v2` 一轮，多跳传播与真实 `Hindsight`/`Mem0`/LLM 插件隔离留待里程碑 4 实测。
