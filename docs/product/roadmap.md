# Daily 当前排期（单线板）

- **更新日期**：2027-01-02
- **原则**：同一时间只推进 **1 个明确里程碑**；v1.0 收紧为**单人 FDE 本地优先（最小可赢切面）**，未完成设置体系定稿与前置实验前不盲目铺业务代码。

## 当前所处位置

- [x] **里程碑 0 · PRD 与文档治理定案**（已本地提交 `281950f`，保护标签 `archive/pre-v1-reset-2026-12-27`）
- [x] **里程碑 1 · 第 1 批轨迹级规格定稿**：
  - [F1–F4 快捷会议、双轨原音 ASR 与行动转办](specs/F1-F4-quick-meeting-and-asr.md)
  - [G3 / G5 渐进式客户组织架构与企业流程图谱 MCP](specs/G3-G5-org-and-process-graph.md)
  - [B / C 多 Bot 编队、语义分工、并行干预与团队合稿](specs/B-C-multi-bot-orchestration.md)
  - [D1–D5 / K3 统一收件箱、审批闸门、提案与 `unknown` 对账](specs/D1-D5-K3-inbox-approval-reconciliation.md)
- **里程碑 1.5 旧原型**。V6 已冻结，原有演示与测试只对应旧版本（`9406163`）。五条核心旅程转入[当前版本验收矩阵](../design/workbench-v1-prototype.md)，不再以修改 V6 为前置任务。

## 当前里程碑 2 及后续顺序

1. **里程碑 2 · 旧代码退役、架构定案与设计收口（[ADR-004](../decisions/004-retire-legacy-code-and-rebuild-core.md) · [ADR-005](../decisions/005-v1-core-tech-architecture.md) 已采纳）**
   - [x] 已建立永久保护标签 `archive/pre-code-cleanup-2026-12-27` 与令牌基线 `docs/design/tokens-baseline.md`；
   - [x] **并行线 A（Orca Tab 1 Codex → Tab 2 Claude）**：执行施工单 [001-retire-legacy-code.md](../specs/archive/001-retire-legacy-code.md) 彻底删除退役代码（已合入本地 `main`，宿主机硬门禁 28/28 与 Tab 2 Claude `PASS WITH NOTES` 已归档）；
   - [ ] **并行线 B（Open Design 视觉定稿）**：主理人在 Open Design 定稿 6 张核心高保真页面并落盘 `docs/design/`；
   - [ ] **并行线 C（设计收口）**：完成「全产品 4 层设置与控制体系」逐项定稿，并核对 5 大核心专题（成员管理 / 单聊 / 群聊 / 统一看板 / 单人管多项目）无逻辑断点。
2. **里程碑 2.5 · 7 项单人本机 P0 前置技术实验（先证伪底座，再大干编码）**
   - [x] `P0-1` **双 Agent 零传话协作（12 条验收）**：已完成本机确定性底座验证（`15/15`、Tab 2 `PASS WITH NOTES`），归档见 [002-exp-p0-1-dual-agent.md](../specs/archive/002-exp-p0-1-dual-agent.md) · [REPORT.md](../../experiments/p0-1-dual-agent/REPORT.md)（联网双模型联调留待里程碑 4）；
   - [x] `P0-2` **多 Bot Token 经济性对照实验**：已完成 4 模式同题对照、共享事实节省率（`76.11%`）、四口径账单与 `0 Token` 监听（`9/9`、Tab 2 `PASS WITH NOTES`），归档见 [006-exp-p0-2-token-economics.md](../specs/archive/006-exp-p0-2-token-economics.md) · [REPORT.md](../../experiments/p0-2-token-economics/REPORT.md)；
   - [x] `P0-3` **双时态上下文与跨客户隔离实验**：已完成 WAL/FTS5 双时态切片、精准 `needs_review` 传播、只读 `daily_graph` MCP 隔离与第三层 `fail-open` 验证（`13/13`、Tab 2 `PASS WITH NOTES`），归档见 [005-exp-p0-3-bitemporal-isolation.md](../specs/archive/005-exp-p0-3-bitemporal-isolation.md) · [REPORT.md](../../experiments/p0-3-bitemporal-isolation/REPORT.md)；
   - [x] `P0-4` **调度核心三路线对比与休眠/重启/`unknown` 恢复**：已完成 A/B/C 三路线同负载 `8/8` 故障恢复对比（推荐路线 A：租约 + 单步预算 + 本机 SQLite WAL，Tab 2 `PASS WITH NOTES`），归档见 [004-exp-p0-4-scheduler-recovery.md](../specs/archive/004-exp-p0-4-scheduler-recovery.md) · [REPORT.md](../../experiments/p0-4-scheduler-recovery/REPORT.md)；
   - [x] `P0-5` **真实 GitHub 研发交付与 `#42/#44` 退回复验**：已完成本地 bare Git 仓 + 双隔离 worktree、六层门禁、`unknown` 零重放与 `gh` 只读探测（`11/11 + probe`、Tab 2 `PASS WITH NOTES`），归档见 [007-exp-p0-5-github-delivery.md](../specs/archive/007-exp-p0-5-github-delivery.md) · [REPORT.md](../../experiments/p0-5-github-delivery/REPORT.md)（真实远端 GitHub 联调留待里程碑 4）；
   - [x] `P0-6` **高标准双轨采音、本机实时 ASR 与会中副驾驶验证**：已完成双轨预检、分段恢复与禁网离线 `whisper-cli` vs `MLX Qwen3-ASR 0.6B 4bit` 同台对照（`10/10`、Tab 2 `PASS WITH NOTES`），归档见 [003-exp-p0-6-meeting-asr.md](../specs/archive/003-exp-p0-6-meeting-asr.md) · [REPORT.md](../../experiments/p0-6-meeting-asr/REPORT.md)（真机双人线上通话人工复测留待里程碑 4）；
   - [x] `P0-7` **统一看板控盘实验**：已完成单一 `WorkItem` 权威源、3 项目 36 项并发与零 LLM 首页精准降噪（`7/7`、`36→5` 降噪 `86.11%`、`P95=0.0224ms`、Tab 2 `PASS WITH NOTES`），归档见 [008-exp-p0-7-board-control.md](../specs/archive/008-exp-p0-7-board-control.md) · [REPORT.md](../../experiments/p0-7-board-control/REPORT.md)。
3. **里程碑 3 · 清洗 GitHub 现有 32 张开放 Issue**
   - [x] 已于 2026-12-29 完成全量清洗：`32 → 15` 张开放 `v1.0-core`（14 张打 `deferred` 附说明关闭，3 张已完成/取代关闭），无失败/未知回执。
4. **里程碑 4 · 渐进构建 v1.0 最小切面并跑通终极出厂验收**
   - [x] **阶段 1 · `apps/host/` 核心底座**：已完成单一 SQLite 12 对象权威、4 层×5 铁律设置、只读引擎探测、单 Bot `E4` 执行与仅回环 HTTP API（`20/20`、零外部依赖、Tab 2 `PASS WITH NOTES`），归档见 [009-m4-stage1-daily-host-core.md](../specs/archive/009-m4-stage1-daily-host-core.md)；
   - [x] **阶段 2 · 路线 A 租约、暂停恢复与 `unknown` 对账**：已完成增量迁移 `v1→v2`、中文 FTS5 `trigram`、单步租约/检查点续跑/预算熔断、休眠恢复与 `unknown` 零重放人工对账（`41/41`、Tab 2 `PASS WITH NOTES`），归档见 [010-m4-stage2-lease-recovery-unknown.md](../specs/archive/010-m4-stage2-lease-recovery-unknown.md)；
   - [x] **阶段 3 · 长期身份、双时态事实、只读图谱 MCP 与脱敏成长经验**：已完成 `v3` 迁移、SOUL 不可变版本与回滚、单真值队列、双层脱敏与指纹拉黑、双时态截面与精准传播、宿主绑定 stdio `daily_graph` MCP 及记忆 `fail-open`（`53/53`、Tab 2 `PASS WITH NOTES`），归档见 [011-m4-stage3-identity-graph-growth.md](../specs/archive/011-m4-stage3-identity-graph-growth.md)；
   - [x] **阶段 4 · 双 Bot 零传话协作（`AgentMail` MCP）、独立复核、四口径成本账本与 `0 Token` 监听**：已完成 `v4` 迁移、`busy_timeout=5000`、`AgentMail` MCP 与 `B6` 七护栏、结构化独立复核（禁自批）、四口径成本账本、`0 Token` 事件监听与租约心跳（`70/70`、零外部依赖、Tab 2 `PASS WITH NOTES`），归档见 [012-m4-stage4-dual-bot-collab-cost.md](../specs/archive/012-m4-stage4-dual-bot-collab-cost.md)；
   - [x] **阶段 5 · 统一 4 列看板、`Fdeer` 零模型首页控盘与快捷会议宿主核心**：已完成 `v5` 迁移、统一看板与三点依赖校验、`Fdeer` 零模型首页控盘（`36→5`、`FP=0 FN=0`、`86.11%`）、快捷会议双轨原音/批次副驾驶/双时间幂等转办及 `012` 备注 1、2 收口（`83/83`、零外部依赖、Tab 2 `PASS WITH NOTES`），归档见 [013-m4-stage5-board-home-meeting-host.md](../specs/archive/013-m4-stage5-board-home-meeting-host.md)；
   - [x] **阶段 6 · 6 层混合交付闭环、`#42/#44` 防撞车与 `BX-0681` 终极出厂演练**：已完成 `v6` 迁移、6 层混合交付门禁、本地 bare Git 双 worktree `#42/#44` 与先落盘 `unknown` 零重放、脱敏客户视图、`013` 备注 1、2 收口及三轮连续出厂演练（`92/92`、零外部依赖、Tab 2 `PASS WITH NOTES`），归档见 [014-m4-stage6-delivery-closure-factory-drill.md](../specs/archive/014-m4-stage6-delivery-closure-factory-drill.md)；
   - [x] **阶段 7 · 真实本机 CLI 执行适配器（`claude / codex / pi / opencode`）、MCP 自动注入、SSE 实时流与宿主守护**：已完成多引擎只读探测、`0o600` 宿主绑定 MCP 注入、`process.ts` 早退回收与自动续租、4 个 CLI 适配器、仅回环 `projectId` 隔离 SSE 及锁文件退避熔断守护（`112/112`、零外部依赖、Tab 2 `PASS WITH NOTES`），归档见 [015-m4-stage7-cli-harness-mcp-sse.md](../specs/archive/015-m4-stage7-cli-harness-mcp-sse.md)；
   - [x] **阶段 8 · macOS 双轨采音侧车、本机离线 ASR 产品化与 `015` 备注收口**：已完成只读 `Probe.swift`/`Capture.swift`、4 层语音策略（收紧不可放宽）、`whisper-cli` 与 `MLX`（`qwen3_asr / sensevoice`）离线管线、SSE `meeting.utterance` 编排及 `015` 全部 3 条备注收口（`135/135`、零外部依赖、Tab 2 `PASS WITH NOTES`），归档见 [016-m4-stage8-audio-asr-sidecar.md](../specs/archive/016-m4-stage8-audio-asr-sidecar.md)；
   - [x] **阶段 9 · Electron 桌面壳、`daily-host` 托管桥接与真实后端竖切片联调**：已完成安全隔离 Electron 壳（`contextIsolation / sandbox`、CSP、冻结 `window.daily`）、`HostSupervisor` 退避熔断与零孤儿退出、按项目隔离 `WebContentsView` 及真实 `apps/host/` 竖切片联调（`host 135/135` + `desktop 12/12` + `test:electron`，Tab 2 `PASS WITH NOTES`），归档见 [017-m4-stage9-desktop-electron-shell-host-bridge.md](../specs/archive/017-m4-stage9-desktop-electron-shell-host-bridge.md)；
   - [x] **阶段 10 · AI 通电（战役 1）：3 层上下文装配、受控可写 Worktree、D3 审批、Fdeer 规划与会中副驾驶真模型接线**：已完成 `v7` 迁移与 `recording` 会议崩溃恢复、`SOUL + 跨项目脱敏成长 + 已确认事实/上游成果` 3 层装配、隔离 bare worktree 受控写与 diff 留证、`D3` 写前人工审批、`Fdeer` 结构化规划与会中副驾驶 `createModelReviewer`（`host 147/147` + `desktop 12/12`，零外部依赖，Tab 2 `PASS WITH NOTES`），归档见 [018-m4-stage10-ai-brain-context-writable-exec.md](../specs/archive/018-m4-stage10-ai-brain-context-writable-exec.md)；
   - [x] **阶段 11 · 核心业务域补齐（战役 2）：多 Bot 讨论与 12 项立项工作稿、项目文档与个人资料库、诚实文件解析、全局检索与原子备份**：已完成 `v8` 迁移、自由会话 0 行首启、并行群聊隔离、12 项工作稿人工锁与盲审、`C14` 表格锚点与不可读文件诚实标注、个人资料库隔离、跨 5 源检索与 `0o600` 原子备份（`host 158/158` + `desktop 12/12`，零外部依赖，Tab 2 `PASS WITH NOTES`），归档见 [019-m4-stage11-discussions-docs-library-search.md](../specs/archive/019-m4-stage11-discussions-docs-library-search.md)；
   - [x] **阶段 12 · 生态与工程闭环（战役 3）：`019` 备注收口、技能系统（`K1`）、连接器审批（`K2`）、任务终端（`N2`）与 GitHub PR/CI 联动（`M3/N3–N5`）**：已完成 `v9` 迁移、`<name>/SKILL.md` 仲裁与显式导入、连接器审后安装与飞书只读、任务子终端持续运行/回收、本地 Git diff 与可注入 `gh` PR/CI 联动及 `redact()` 脱敏加固（`host 179/179` + `desktop 12/12`，零外部依赖，Tab 2 `PASS WITH NOTES`），归档见 [020-m4-stage12-skills-mcp-pty-github.md](../specs/archive/020-m4-stage12-skills-mcp-pty-github.md)；
   - [x] **阶段 13 · 验收评测、可验证导出与采音构建就绪（战役 4）：`019/020` 备注收口、分歧闭环、问题追踪（`H1–H2`）、验收回归套件、脱敏交付包导出（`I1–I2`）与录音侧车编译脚本**：已完成 `v10` 迁移、盲审分歧闭环（未裁决禁冻结）、`/projects/:id/problems` 不可变验收范围、模型无关 Evals 回归套件、`portal()` 脱敏 SHA-256 交付导出及 `build-audio-sidecars.mjs`（`host 190/190` + `desktop 12/12`，零外部依赖，Tab 2 `PASS WITH NOTES`），归档见 [021-m4-stage13-issues-evals-export-audio-build.md](../specs/archive/021-m4-stage13-issues-evals-export-audio-build.md)；
   - [x] **阶段 14 · 桌面端 AI 对话台（基于 `ai-chat-design` Skill）**：已完成自由会话与项目讨论、单框输入器、`@`/`/` 中文紧邻触发、方案 A 引用条溢出、W13 悬停底栏、轮次导航、盲审分歧闭环与 `transport.ts` 脱敏加固（`desktop 27/27` + `test:electron`，Tab 2 `PASS WITH NOTES`），归档见 [022-m4-stage14-desktop-ai-chat-stage.md](../specs/archive/022-m4-stage14-desktop-ai-chat-stage.md)；
   - [x] **阶段 15 · 桌面端完整 E4 执行轨迹（本项目已确认方案）**：已完成 `transport.ts` 轨迹专用脱敏投影、`src/trace/` 筛选/时间轴/55%·45% 分栏（`<500px` 堆叠）/吸顶详情多页签/键盘 `ArrowUp`/`ArrowDown` 与分层 `Esc`/剪贴板兜底及跨讨论精确回跳（仅限本项目内，未升格全局 Skill；`desktop 40/40` + `test:electron` + `host 190/190`，Tab 2 `PASS WITH NOTES`），归档见 [023-m4-stage15-desktop-confirmed-trace.md](../specs/archive/023-m4-stage15-desktop-confirmed-trace.md)；
   - [x] **三大可复用模块设计定稿（`024 / 025 / 026` 已合入 `main`）**：
     - `024` 右侧伸缩工作台（三区统一骨架与 18 类载体）：[right-collapsible-workbench.md](../design/modules/right-collapsible-workbench.md) · 归档 [024-reusable-right-workbench-polish.md](../specs/archive/024-reusable-right-workbench-polish.md)；
     - `025` 模型与执行引擎（双栏主从设置、四口径计费与全站共享锚定 `ModelPicker`；PRD 第 49/131/183 行范围扩展待拍板）：[provider-and-engines.md](../design/modules/provider-and-engines.md) · 归档 [025-reusable-provider-design.md](../specs/archive/025-reusable-provider-design.md)；
     - `026` Bot 与 Bots（主区工作/沉浸对话 + 右侧伸缩栏统一承接档案配置与三入口新建，直连共享 `025` 选模器）：[bot-and-bots.md](../design/modules/bot-and-bots.md) · 归档 [026-reusable-bots-design.md](../specs/archive/026-reusable-bots-design.md)；
   - **待逐页补齐设计确认（暂不动代码）**：快捷会议、资料库。
   - 按 **6 阶段顺序**推进：单 Bot 能工作 → 可靠暂停恢复 → 长期身份/队列/经验 → 双 Bot 协作复核 → 统一看板自驱动 → 端到端客户交付闭环（拿 `BX-0681` 脱敏案例打穿第一次与第二次连续实战交付）。
   - **v1.0 必验 · 场景一「FDE 全程不传话」**：本机宿主内 Claude Code 调研 Bot 与 Codex 开发 Bot 通过 Daily 原生 `AgentMail` MCP 直接完成一次问答、证据核对、任务续办与交接（触发全部安全熔断），FDE 仅在业务决策点介入。
   - **v1.0 终极出厂验收演练（单人本机 · 含第三次实战出厂边界）**：1 位 FDE 在本机同时管理 3 个客户项目 + 多 Bot 并行 + 需求变更 + 1 次执行失败 + 1 次客户退回 + 1 次审查失败 + 1 次设备休眠恢复，要求 **30 秒内找到真正需要自己拍板的事项**且不丢稿、不串客户、不重放外部动作；客户侧完成真实操作、正式签收接管且另一名 FDE 零口头接手即达出厂门槛，跨周/跨月业务指标标为「待观察」持续回访（不拿签收冒充“已改善”）。
   - **v1.5 / v2.0 远期场景（暂不进 v1.0）**：「FDE 不搬运客户原始数据」（独立部署 Headscale / OpenZiti / NetBird 内网执行节点）与多人团队实时云同步。
