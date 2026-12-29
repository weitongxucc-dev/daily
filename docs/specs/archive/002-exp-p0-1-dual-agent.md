---
id: 002-exp-p0-1-dual-agent
type: ai-logic
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix experiments/p0-1-dual-agent test"
---
# 施工单：P0-1 双 Agent 零传话协作前置实验（12 条验收）

## 1. 目标与立项快照
- **基线提交**：`main @ d3f0b47`
- **关联产品规格**：[B-C-multi-bot-orchestration.md](../../product/specs/B-C-multi-bot-orchestration.md) · [ADR-005](../../decisions/005-v1-core-tech-architecture.md) · [data-and-api.md](../../data-and-api.md)
- **要解决的问题**：在物理隔离的实验目录 `experiments/p0-1-dual-agent/` 跑通单人本机 **P0-1 双 Agent 零传话协作（12 条验收）**，实测本机 `claude`（`2.1.358`）、`codex`（`0.180.0`）与 `pi`（`pi --mode rpc`）经标准 `AgentMail` MCP 与单一 SQLite 双时态底座协同工作的真实表现、熔断有效性、故障恢复率与四口径成本留痕，输出可复现的 `REPORT.md`，为里程碑 4 正式底座选型提供硬证据。

## 2. 防造轮子调研闸门
- **能否直接通过现成 MCP / Skill / Tool 联动解决？**
  - 本机已安装就绪：`/Users/Zhuanz/.local/bin/claude`（`2.1.358`）、`/Users/Zhuanz/.local/bin/codex`（`0.180.0`）、`/Users/Zhuanz/.local/bin/pi`、`node v22.23.2`（原生支持 `node:sqlite`）与 `/usr/bin/sqlite3`。
  - 已核实官方路径：Claude Code 走 `@anthropic-ai/claude-agent-sdk`、Codex 走官方 CLI/`app-server` 能力探测（启动前核验实验特性与版本）、纯模型 API 走 `Pi Agent` 的 `pi --mode rpc`（无头 JSONL 长连接）。**严禁自研单 Agent Loop 或通用 LLM 调用框架**。
- **能否直接嵌入成熟开源组件或沿用成熟设计解决？**
  - 直接复用标准 MCP stdio 协议暴露 Daily 6 个 `AgentMail` 工具（`daily.ask_peer`、`daily.read_inbox`、`daily.reply`、`daily.get_evidence`、`daily.submit_artifact`、`daily.request_review`），并直接使用 Node 22 内置 `node:sqlite`（开启 WAL 模式）作为唯一权威存储与双时态账本，避免引入 Redis、Kafka 或散装 JSON 双写。
- **若必须自建，为何只能自建？**
  - 通用框架均不内置 Daily 专属的 7 项业务与安全不变量：`projectId` 严格跨客户围栏、`maxHops <= 2` 互问熔断、双向交叉死锁检测、`origin` 权限出身防洗白、`unverified_peer_note` 禁升格已确认图谱、独立审查禁止作者自批、以及外部副作用 `ToolAttempt` 超时结算为 `unknown` 严禁自动重放。必须以极薄确定性实验胶水层在真机条件下证伪上述边界。

## 3. OpenDesign 视觉契约
- 本单为纯后台/协议前置技术实验，不涉及任何前端页面或 UI 改动。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `experiments/p0-1-dual-agent/` 目录内的实验代码、SQLite schema、MCP stdio 服务、自动化测试、局部 `.gitignore` 与实证报告 `experiments/p0-1-dual-agent/REPORT.md`。
- **绝对禁区**：`AGENTS.md`、`DESIGN.md`、`README.md`、`docs/`、`packages/`、`scripts/`、`prototype/`、`experiments/p0-6-meeting-asr/`、根目录 `package.json`、`tsconfig.workspace.json`；**严禁**执行 `git commit`、`git push` 或修改宿主环境全局配置。
- **隐私边界**：实验数据一律使用 `BX-0681 / BX-0682 / BX-0683` 脱敏合成样本；严禁写入任何真实 API Key、Token 或客户原件；严禁扫描 `~/.claude/skills`、`~/.codex/skills` 或其他 AI 工具的历史对话。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [x] **`[AI]` 严禁正则硬解语义与复核结论**：分工、否定句识别与 `ReviewVerdict` 判定必须走结构化字段校验（`verified / conflict / insufficient / uncovered`），严禁正则匹配第一行 `^pass` 或手写关键词加权。
- [x] **`[AI]` 多 Bot 协作显式保留已授权能力且不洗白权限**：编队/委派步骤必须显式快照并继承当前项目已获授权的 `memoryRefs / skillRefs / mcpGrants / repoGrant`，严禁一刀切清空；严格透传 `origin` 并硬阻断跨 `projectId` 串读。
- [x] **`[后端]` 不吞错、不偷扫、未知副作用不自动重放**：禁止空 `catch {}` 吞掉 SQLite 落盘或回执异常；禁止静默扫描本机其他 AI 历史/Skill；`ToolAttempt` 超时或断连必须结算为 `unknown`，严禁自动重试造成重复副作用。

## 6. 验收清单与分级证据
### 6.1 P0-1 的 12 条可复现验收项（须在 `experiments/p0-1-dual-agent/REPORT.md` 逐条附真实输出）
1. **双时态权威事实读写**：单一 SQLite WAL 台账记录 `validFrom` / `recordedAt` / `validTo` / `supersededBy`，可准确查出旧规则修订历史。
2. **6 个 `AgentMail` MCP 工具互通**：完成 `ask_peer / read_inbox / reply / get_evidence / submit_artifact / request_review` 完整契约校验与端到端调用。
3. **挂起释放槽位与异步续办**：发问方进入 `waiting_for_peer` 检查点并释放并发槽位；回信到达后自动续办，不依赖人工传话且不丢检查点。
4. **跨 `projectId` 围栏硬拦截**：客户 A Bot 请求客户 B 证据或发问时确定性拒绝并记录审计事件。
5. **`hopCount > 2` 熔断升级**：链式互问超过 2 跳时硬拦截并升级至 FDE 待决状态，禁止无限循环烧额度。
6. **双向交叉死锁拦截**：A 等 B 且 B 等 A 的循环等待被确定性检测、拦截并升级。
7. **`unverified_peer_note` 防污染**：无原始证据引用的口头答复强制标为 `unverified_peer_note`，禁止自动升格为已确认企业事实。
8. **独立 Worktree 改码与独立复核禁自批**：在临时 git sandbox 内完成改码与独立复核；作者自批请求被硬拦截；上游成果版本重开时下游接收记录标为过期。
9. **`SIGKILL` 强杀与状态恢复**：模拟运行中强杀子进程，重启后从 SQLite 恢复任务/消息/草稿状态，已完成步骤不重跑、不丢稿。
10. **`ToolAttempt` 幂等与 `unknown` 防重放**：模拟外部写入超时/断连，状态必须落为 `unknown` 交人工对账；重复提交同一幂等键不得二次触发副作用。
11. **三引擎真实能力探测（Claude / Codex / `Pi Agent`）**：只读探测本机 `claude`、`codex`、`pi --mode rpc` 的版本、握手参数、结构化事件流与限制差异（无凭据/沙箱受限处如实记录，严禁造假）。
12. **四口径成本账单与实验报告**：区分 `订阅 / API 实额 / 估算 / 本地` 四类口径（未报标未知），完整留存 `E4` 轨迹并在 `REPORT.md` 给出“底座选型建议与已知缺口”。

### 6.2 通用交付门禁
- [x] 四路径闭环测试覆盖：正常完成 / 反向核对 / 异常恢复 / 修改重开（含上述熔断与禁自批对抗反例）
- [x] 宿主机硬门禁（`verify_commands`）全部 `exit 0`（由主控在宿主机实跑）
- [x] 跨家族只读质检（Tab 2 Claude）裁决 `PASS WITH NOTES`（`ctx_90f4737221d2`）且 `git status --short --untracked-files=all` 确认零写入
- [x] 区分「纯本地确定性模拟验证」与「真实联网模型调用实测」边界，严禁拿模拟结果冒充线上模型表现

## 7. 验证命令与实测结果
- **分支与合并**：`weitongxucc-dev/002-exp-p0-1-dual-agent @ 8294d88`（13 个新增文件，无音频/密钥/依赖膨胀），已合入 `main`。
- **实验报告**：[REPORT.md](../../../experiments/p0-1-dual-agent/REPORT.md)
- **宿主机硬门禁（均 `exit 0`）**：
  - `node scripts/check-governance.mjs` → `Governance check PASSED`
  - `npm --prefix experiments/p0-1-dual-agent test` → **`15 pass / 0 fail / 0 skipped`**（耗时 `1513.53ms`）
  - 实时隔离探测：`claude 2.1.358`、`codex-cli 0.180.0`（`app-server --listen stdio://` `initialize` 成功）、`pi 1.10.0`（`--mode rpc --offline` `get_state` 成功）。
- **Tab 2（Claude）跨家族只读质检**：`dispatchId=ctx_90f4737221d2`（`msg_5e9b73c62819`），零写入核验 `13/13`，5 维裁决：`工程实现=PASS WITH NOTES / 功能完整性=PASS WITH NOTES / 与PRD一致性=PASS WITH NOTES / 产品设计合理性=PASS / 用户体验=PASS / 总裁决=PASS WITH NOTES`。
- **非阻断备注登记（责任人：里程碑 4 正式底座施工单）**：
  1. `REPORT.md:7` 对 `packages/connectors/src/mcp.ts` 措辞改为“参考未直接复用”（文档备注）；
  2. `mail.mjs:120-122` 普通答复标 `anchored` 在正式版须同复核一样强制核验已 `get_evidence`；
  3. `mail.mjs:92` 非 `ready` 对端统一记 `deadlock`（安全保守升级），正式版细分状态原因；
  4. `probe.mjs:10` 移除本机绝对路径硬编码，正式接入前补齐 `claude` SDK 流式握手测试；
  5. `schema.sql:28` / `tools.mjs:15` 正式版补齐 `Notify`、`expired`、`fileLeaseScope`、`later` 唤醒与预算帽（已在 `REPORT.md` 披露）；
  6. **未验收边界**：真实联网双模型协作质量、实际账户权限与在线计费留待里程碑 4 官方 SDK 联调验收。
