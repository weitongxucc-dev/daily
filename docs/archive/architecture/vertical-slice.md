# Daily 本地原型：执行与证据链

## 目标

本文记录现有本地原型的验证边界；以下执行链测试不代表 [PRD](../../consulting-problem-delivery-prd.md) 要求的诊断、跨设备委派与业务消项已经验收。

```text
Daily Issue
→ Run
→ Connector
→ Evidence
→ Context Package
→ Solution Issue / Deliverable
```

## 当前已落地

- `JsonFileIssueStore` 在本地保存 Daily Issue，桌面客户端不需要 Plane 服务即可启动和运行。
- `JsonFileWorkspaceStore` 保存 Workspace、Project、Stage 和 Issue Type，并支持从桌面端创建 Issue 和自定义 Issue Type。
- `JsonFileRunStore` 将 Run 和事件写入版本化 JSON 快照，支持客户端重启后恢复。
- `SingleAgentRunCoordinator` 负责 Run、ConnectorCall 和 Evidence 的最小血缘链路。
- `LocalFilesConnector` 可以读取授权本地工作区中的文本文件，并生成带来源、覆盖范围、限制和未知项的 Evidence。
- `JsonFileAgentStore` 保存 Agent Registry，Issue 创建时可以选择已注册 Agent。
- Context Package 支持审核状态更新，审核后的上下文可以生成并持久化 Markdown Deliverable，桌面端可直接预览和导出交付物。
- `SquadRunCoordinator` 支持顺序和并行策略，将子 Agent Run 的 Evidence 汇总到 Squad Run 和父 Run。
- REA Connector 支持受控 CLI Transport。测试可显式注入 Mock transport，桌面端只有在用户配置 CLI 后才启动真实本地进程。默认 Mock 结果不作为真实 Agent Provider 的验收证据。
- Solution Issue 会保存来源 Issue 和已审核 Context Package 的关系，审核、Solution Issue 和导出动作均写入本地 Audit。

`packages/plane-adapter` 中的 Plane API 代码属于隔离的未来兼容层，不属于本纵向闭环，也不作为当前验收条件。

## P0.3 端到端验收

`packages/runtime/src/p0.3-acceptance.test.ts` 由根目录 `npm test` 间接执行，覆盖以下链路。

| 验收项 | 断言 | 测试来源 |
| --- | --- | --- |
| 单 Agent | Run 状态、ConnectorCall、Evidence 血缘和事件顺序 | `MockReaTransport`，不会读取目标路径 |
| Squad Run | 并行子 Run、角色顺序、父 Run 和汇总 Evidence | `MockReaTransport` |
| REA CLI 失败 | 非零退出转为 `rea_cli_failed`、Run `failed`，stderr 不进入错误 | 临时可执行 shell protocol fixture，不是真实 REA |
| Evidence 汇总 | Squad Evidence 去重后写入 Squad Run 和父 Run | `MockReaTransport` |
| Context 审核 | Evidence 从 `normalized` 变为 `approved`，Context 从 `draft` 变为 `approved` | 本地 JSON store |
| Solution Issue | 保存 `parentIssueId` 和 `inputContextPackageIds` | 本地 JSON store |
| Deliverable 导出 | 保存 Markdown 内容，导出成功后拒绝覆盖同名文件并写入 Audit | 本地 JSON store 和临时文件 |

验收测试没有调用真实 REA 服务。真实 CLI 只会在桌面端设置 `reaCli` 后，通过 `DailyRuntimeService` 启动用户配置的本地命令。实际 CLI 的命令、版本和 provider 结果需要在目标设备上另行记录。

## 审核到交付的桌面复跑

在本地 Electron 桌面用 I-01／W-17 合成材料完成单 Agent 和 Squad 的交付链路。验收记录包含宿主门禁、来源关系和重启后的 Audit。[#5 验收记录](../acceptance/issue05-reviewed-context-delivery.md)

## 故障状态和恢复

- Connector 成功时，Run 依次经历 `queued → dispatched → running → completed`，Evidence 保留来源、覆盖范围、限制和未知项。
- REA CLI 非零退出、超时、无效 JSON、无效结果和输出超限分别映射为 `rea_cli_failed`、`rea_cli_timeout`、`rea_cli_invalid_json`、`rea_cli_invalid_result` 和 `rea_cli_output_too_large`。协调器会将当前 Run 转为 `failed` 并记录 `run.failed` 事件。
- Squad 子 Run 失败时，已完成子 Run 的 Evidence 仍会汇总，Squad Run 转为 `failed`，可通过新的幂等键重新排队。
- Context Package 未处于 `approved` 时不能创建 Solution Issue 或 Deliverable。导出目标必须是绝对路径且以 `.md` 结尾，已有文件不会被覆盖。

## 本地数据迁移

所有当前 JSON 快照都带有固定 `version: 1`，包括 `workspace.json`、`issues.json`、`runs.json`、`evidence.json`、`context-packages.json`、`deliverables.json`、`audit.json`、`squads.json` 和 `squad-runs.json`。启动时只接受版本 1，未知版本会停止加载并保留原文件，避免静默丢失字段。

后续 schema 变更需要新增显式迁移步骤。迁移应先把原文件复制到同目录备份，再将每个快照转换到目标版本，使用临时文件写入并原子替换，最后重新打开 Store 验证版本和关键 ID。迁移失败时保留备份和原快照，界面显示阻塞状态，不能把半成品快照当作空数据继续运行。

## 验收

同一个 Run 在客户端重启后仍可查询。一次 REA 分析需要同时产生 Run 完成记录、ConnectorCall 记录和带来源的 Evidence。核心闭环不要求 Plane 配置。未来外部适配器若单独启用，必须另行验证事件幂等和冲突恢复。
