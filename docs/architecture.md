# 系统架构与目录地图 (architecture.md)

> 严控 100 行以内。只写“模块边界、生态分工、数据流向与不可违背的架构铁律”，不抄写具体函数实现。

## 1. 技术栈与运行形态
- **新核心路线（v1.0 单人 FDE 本地优先，待设置体系定稿与前置实验后启动，见 [ADR-004](decisions/004-retire-legacy-code-and-rebuild-core.md) · [ADR-005](decisions/005-v1-core-tech-architecture.md)）**：双进程解耦——`apps/desktop/`（Electron 纯界面壳 + React 19 + TypeScript）+ `apps/host/`（独立常驻后台 `daily-host`，Node + TS + 单一 SQLite WAL/FTS5，零云同步服务端，关窗不断活，支持未来迁移远端节点）。
- **历史代码基线**：旧 `apps/workbench/`、`apps/desktop/`、`upstream/plane/`、`packages/plane-*` 已封存于标签 `archive/pre-code-cleanup-2026-12-27`，已通过 [001-retire-legacy-code.md](specs/archive/001-retire-legacy-code.md) 退役删除。
- **暂留共享库（`packages/`）**：`contracts`、`runtime`、`connectors`（TypeScript，零依赖 Node 22 原生测试，新核心按 9 项缺口迁移至 SQLite 与统一 `WorkItem`）。
- **低保真交互原型（`prototype/`）**：单文件本地 HTML 走查稿，不接真实模型或外部服务，不替代正式代码。

## 2. 目录职责与依赖铁律
- `apps/desktop/`（前端视图壳）：只放界面与交互，严禁直接读写底层文件系统、数据库或持有凭据。
- `apps/host/`（独立后台 `daily-host`）：单一 SQLite 12 对象权威、调度与恢复、Harness 适配、Built-in MCP 与事件监听，严禁反向依赖前端 DOM。
- `packages/contracts/`、`runtime/`、`connectors/`：暂留共享契约、运行时与连接器边界，待新核心选型复用或替换。
- `scripts/`：仓库治理、硬门禁检查（[check-governance.mjs](../scripts/check-governance.mjs)）与自动化脚本。
- `docs/product/`：长期产品真值（PRD / 方法论 / 67 项功能规格）；`docs/specs/`：一次性 Issue 施工单。

## 3. 生态能力复用分工（薄接入，不重造）
| 用户需要的能力 | 成熟能力提供方 | Daily 负责什么 |
| --- | --- | --- |
| 模型与编程执行 | 用户已有 CLI / Harness（Claude Agent SDK、Codex 官方协议、**`Pi Agent` (`pi --mode rpc`) 承接纯 API 模型与通用 Loop**、OpenCode/ACP） | 能力探测、选执行者、确认授权、关联工作目录、收成果与轨迹（含外部副作用断线禁盲切重跑） |
| 代码版本 / PR / CI | Git、GitHub、客户 CI | 发起获准操作、读取状态、按提交 SHA 判定验收 |
| 设计 / 部署 / 监控 | Figma、现有部署与监控服务 | 关联链接与版本、审批发布、核实摘要与冒烟结果 |
| 本地语音转写 | 本机 ASR（如 whisper.cpp / faster-whisper） | 双轨采音留存原音、时间轴、说话人绑定与证据回跳 |
| 文档 / 多维表 / 表格 / PPT / 导图 / 画板 | 开源内核（TipTap/BlockNote、TanStack Table、React Flow、Excalidraw、Markmap、SheetJS、Marp/PptxGenJS）+ 飞书/Office | 开放格式落盘、证据锚点、活文档冲突提示与 Bot 协作 |
| 飞书 / 钉钉 / 企微与客户旧网页 | 官方 OpenAPI / MCP（优先）+ 受控 Chrome / Playwright MCP（无 API 兜底） | 按项目隔离 Profile、人扫码登录、写前审批、截屏留证与 unknown 对账（右侧工作区内置按项目隔离的 Electron WebContentsView 预览与批注标签；不从零自研独立通用浏览器软件） |
| 文件解析 / 数据沙箱 / 脱敏导出 / 接口与录屏取证 | Docling/MinerU、Python/DuckDB MCP、只读 DB/OpenAPI MCP、Pandoc/Typst、系统 Keychain 与录屏 | 证据坐标绑定、脚本哈希复算、本机脱敏映射与按客户项目物理隔离 |
| 跨工具记忆与跨进程 Agent 互通 | 个人/认知记忆可选 MCP（**`Hindsight` MIT**、OpenMemory/Mem0 Apache 2.0、Obsidian、自带 Nowledge Mem）；跨进程对齐 A2A（Apache 2.0）或可选 Nowledge Bridge | 客户项目正式共享记忆（含 `validFrom / recordedAt` 双时态事实）与本地轻量 Bot 互问（`AgentMail` MCP）由 Daily 内置并按 `projectId` 物理隔离 |
| Token 经济性与 AI 质量评测（Evals） | 底层 SDK / API 原始用量回执与本地脱敏回归样本套件 | 区分订阅/API/估算/本地 4 类口径（未知标未知）、核算「每份合格成果平均成本」、换模型/改规则自动回归 |
| 跨设备/客户内网组网与 Agent 网关（P1/P2） | Headscale（BSD-3）/ OpenZiti（Apache 2.0）或独立部署 NetBird；`agentgateway`（Apache 2.0）/ LiteLLM（MIT） | 首期仅留四位置接口零外挂；内网/团队治理需求按独立外挂与只读 MCP 接入，严禁打包 AGPLv3 服务端 |
| **客户问题、多 Bot 协作、企业图谱与业务签收** | **Daily** | **完整负责** |

## 4. 核心数据流（一句话链路）
- 用户输入 / 会议原音 → 前端状态层 → 本机宿主 IPC / HTTP → 授权校验 & Harness / 只读 MCP → 结构化结果、轨迹记录与原子持久化。

## 5. 不可随意变更的架构与安全约束
- **绝不重造轮子优先级**：`MCP / Skill / Tool 联动` > `成熟开源组件或设计` > `仅自建 Daily 不可替代的核心业务层`。
- **Renderer 隔离**：凭据、API Key、客户原件与本机 CLI 登录态严禁进入 Renderer 或云端同步。
- **跨客户隔离**：内置只读企业流程图谱 MCP 仅暴露当前项目 `confirmed` 条目，严禁跨客户查询。
- **执行层四位置解耦**：业务对象与任务生命周期不与单一本机 CLI 强绑定，架构兼容 `本机 Agent / 团队共享设备 / 客户内网 / 获授权云端 Agent`（首期落本机）。
- **不吞错与未知不对账不重放**：持久化失败阻断成功回执；跨系统写入超时标 `unknown` 交人工对账。
- **决策索引**：[ADR-001](decisions/001-harness-first-and-ecosystem-reuse.md) · [ADR-002](decisions/002-fde-four-stage-and-low-load-ux.md) · [ADR-003](decisions/003-fde-workspace-artifacts-and-no-feishu-rebuild.md) · [ADR-004](decisions/004-retire-legacy-code-and-rebuild-core.md) · [ADR-005](decisions/005-v1-core-tech-architecture.md)。
