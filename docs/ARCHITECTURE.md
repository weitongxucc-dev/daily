# Daily 架构与生态边界

- **状态**：现行架构原则与决策索引
- **更新日期**：2026-12-27
- **配套文档**：[PRD.md](PRD.md) · [DATA-CONTRACT.md](DATA-CONTRACT.md) · [ADR 0001](adr/0001-harness-first-and-ecosystem-reuse.md)

## 1. 生态能力复用分工（薄接入，不重造）

> 用户可以在 Daily 里完成一百件事，不代表 Daily 要自己实现一百套底层系统。

| 用户需要的能力 | 成熟能力提供方 | Daily 负责什么 |
| --- | --- | --- |
| 使用不同模型 | 用户已有 CLI 订阅 / 本机 Harness / API 网关 | 选择执行者、确认授权范围、记录实际用量回执 |
| 编写和修改代码 | Claude Code、Codex、Kimi Code、OpenCode / ACP | 分配任务与独立 Worktree、提供上下文快照、接收成果与轨迹 |
| 管理代码版本 | Git | 关联任务、分支、Base SHA 与 Commit |
| 管理 PR 与代码审查 | GitHub | 发起获准操作、读取状态、关联审查意见与合并 SHA |
| 运行自动化测试 | 项目测试框架、GitHub Actions / 客户 CI | 获取真实结果、按提交 SHA 判定验收条件 |
| 专业产品与 UI 设计 | Figma 等设计工具 | 提供需求、关联设计稿链接/版本、管理确认 |
| 部署软件 | 客户现有部署平台 | 发起获准发布、核实运行摘要与冒烟结果 |
| 线上监控与告警 | 现有监控服务 | 获取异常、关联版本与客户问题、组织处理 |
| 本地语音转写 | 成熟本机 ASR 引擎（如 whisper.cpp / faster-whisper） | 双轨采音留存原音、时间轴管理、说话人绑定与证据回跳 |
| **客户问题与解决过程** | **Daily** | **完整负责** |
| **Bot 一等公民组织与协作** | **Daily** | **完整负责** |
| **企业图谱与客户业务验收** | **Daily** | **完整负责** |

## 2. 安全、隔离与进程边界

- **Renderer 不碰凭据与系统权限**：文件读写、网络请求、进程执行与凭据访问一律经宿主/主进程授权。
- **本机凭据永不上云**：即使开启团队空间云端同步，本机 CLI 登录态、API Key、临时执行令牌也严格留在本机受控存储中。
- **客户项目隔离**：同一 Bot 跨项目执行时按项目授权收窄工具、资料与图谱 MCP；内置企业流程图谱只暴露当前项目已确认（`confirmed`）条目。
- **Plane 隔离**：Plane 与 Multica 仅作概念参考，`packages/plane-adapter`、`packages/plane-reuse`、`upstream/plane` 不得进入默认启动、运行、测试或验收路径。

## 3. 架构决策记录（ADR）索引

| 编号 | 决策主题 | 状态 |
| --- | --- | --- |
| [ADR-0001](adr/0001-harness-first-and-ecosystem-reuse.md) | 采用本机 Harness 控制面与生态复用，停止自建多模型供应商与 DevOps | 已确认 |
| `ADR-0002`（待议） | 现有仓库代码增删改路线（原地冻结瘦身 vs 新建干净 TS + SQLite + React 核心） | 待第 3 步拍板 |
