# Daily 仓库协作指南

## 开工核对与读取顺序

开工、恢复或集成前运行 `git rev-parse --show-toplevel`、`git status -sb`、`git worktree list`，核对分支、HEAD 与未提交内容。

**现行唯一权威文档（按顺序按需读取）：**

1. `AGENTS.md`（本文件）：协作铁律、红线与校验入口
2. [docs/PRD.md](docs/PRD.md)：Daily v1.0 唯一产品总纲（定位、不变量、信息架构、65 项总谱、Cut List、三次实战验收）
3. [docs/PRODUCT-DECISIONS.md](docs/PRODUCT-DECISIONS.md)：产品标杆借鉴、FDE 四阶段方法论依据、已拍板交互红线与待决产品问题
4. [docs/DATA-CONTRACT.md](docs/DATA-CONTRACT.md)：状态分类、字段唯一权威、核心数据关系、同步幂等与 `TraceSpan` 契约
5. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) 与 `docs/adr/`：生态复用边界、安全边界与架构决策记录
6. [docs/METHODOLOGY.md](docs/METHODOLOGY.md)：轨迹级功能拆解与四路径闭环验收手册
7. [docs/specs/](docs/specs/README.md)：按功能点分册的轨迹级详细规格
8. [docs/ROADMAP.md](docs/ROADMAP.md)：当前单线排期板
9. [apps/workbench/DESIGN.md](apps/workbench/DESIGN.md)：现行视觉令牌与组件规则

> **禁读归档**：`docs/archive/` 仅保存历史快照、旧路线图、旧验收与旧截图（已打保护标签 `archive/pre-v1-reset-2026-12-27`）。AI 在规划、检索、编码与派工时**禁止**将 `docs/archive/` 当作现行依据，除非用户明确指定回查某份历史材料。

## 核心产品定调

- Daily 是面向 **1–2 名 FDE 与交付团队**、以 **Bot 为一等公民**的 AI 原生全生命周期工作台：从客户需求、现场取证、企业建模、诊断决策到软件研发交付、客户签收与业务指标改善。
- **核心防偏航原则**：不把「Bot 是一等公民」做成庞大的配置后台。FDE 每天打开 Daily 应聚焦客户业务问题、产品方案与关键决策，而不是整天维护模型、技能、连接器和工作流。
- Plane 与 Multica 仅为历史参考，不属于 Daily 运行依赖；`packages/plane-adapter`、`packages/plane-reuse`、`upstream/plane` 保持隔离。

## 协作铁律

1. **单线闭环，先规格后代码**：同一时间只推进 1 个明确目标。未经 [docs/specs/](docs/specs/README.md) 写出轨迹级规格并经用户确认，**禁止**编写对应业务代码。取消无授权的多线程并行抢改。
2. **禁止 AI 自产自销扩票**：AI 发现边缘问题时仅列为待评审建议，严禁自行批量开票并顺手修改超出授权范围的代码。
3. **半页 ADR 准入门**：凡涉及「新增功能域」「自研 vs 复用成熟生态」「持久化存储变更」「AI 意图/交付契约变更」，必须先在 `docs/adr/` 写入半页 ADR 并经用户拍板。
4. **文档直接覆盖更新**：规则变更时直接改所属唯一活文档，严禁在末尾追加“某月某日历史快照”。

## 工程与安全红线

1. **禁止用正则替代语义理解**：严禁用手写正则猜测自然语言意图、区分追问与交稿、忽略否定语义或驱动多 Bot 分工。确定性操作走明确 UI/协议，语义判断交真实 Harness/结构化契约。
2. **薄接入生态，不重造底层轮子**：底层执行接管本机 Harness（Claude Code / Codex / Kimi / OpenCode / ACP），**禁止**自建多模型供应商管理/DPAPI 凭据库、CI/CD 流水线、部署平台、数据库迁移平台、线上 APM 监控或低配 Figma。但对外接入边界必须按轨迹级精度设计。
3. **不吞错、不偷扫**：禁止空 `catch {}` 忽略持久化/写盘失败（保存失败必须阻断成功回执）；禁止在用户主动操作前静默扫描其他 AI 工具的历史对话。
4. **未知副作用不自动重放**：跨系统写入超时或断连必须结算为 `unknown` 并交人工对账，严禁自动重试造成重复副作用。
5. **凭据与隔离红线**：凭据、API Key、客户原件不得进入 Renderer、源码、提交、日志或报告；跨客户项目严禁直接读取彼此资料；本地 CLI 凭据永不上云。
6. **尊重协作者改动**：不使用 `reset`、`checkout`、`restore` 或批量进程操作丢弃工作；未获明确授权不得自动合并、变基、推送、安装或清理其他工作树。

## 仓库结构与校验命令

- `apps/workbench`：现行工作台（`npm start` 启动桌面窗，`npm run workbench:host` 仅启动宿主，`npm run test:workbench` 运行工作台测试）。
- `apps/desktop`：早期研究与审计原型（`npm run build:desktop`）。
- `packages/contracts`、`packages/runtime`、`packages/connectors`：共享契约、运行时与连接器库。
- `packages/plane-adapter`、`packages/plane-reuse`、`upstream/plane`：隔离参考层，不得接入默认启动或测试路径。
- **验证要求**：修改文档时核对链接、归属与 `git diff --check`；修改代码时按影响范围运行 `npm test`、`npm run typecheck`、`npm run build:desktop` 及 `npm run test:workbench`（根级测试当前尚未完全覆盖 `apps/workbench`，待后续 ADR 统一）。

## 测试与交付纪律

- 每个功能必须按 [docs/METHODOLOGY.md](docs/METHODOLOGY.md) 走通**四条路径**（正常完成、反向核对、异常恢复、修改重开），涉及自然语言入口必须附**对抗反例集**。
- 修 Bug 优先在最近已有测试中补充失败用例，不随意堆砌碎片测试文件；删代码同步删对应测试。
- 严格区分示例/模拟、本地真实运行、外部真实服务与客户现场验证，**不得以演示页面、模拟审批或构建绿灯冒充真实交付**。
- 提交使用简短 Conventional Commit；构建验收产物必须绑定唯一 Git Commit 摘要。
