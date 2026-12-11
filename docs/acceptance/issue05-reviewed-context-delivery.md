# #5 研究上下文到交付的桌面验收

2026-12-11 在 Windows x64 使用构建后的 Electron 桌面、真实 preload／IPC 和持久化仓库。测试脚本在隔离目录写入两个合成输入。I-01.md 记下主管回忆每条工单的首次人工响应均超过 30 分钟，W-17.csv 记录 09:00 提交、09:12 首次人工响应和 30 分钟时限。桌面 Agent 通过内置 Local Files 连接器读取这两个文件。

| 验收项 | 实测结果 |
| --- | --- |
| 未审核门禁 | 单 Agent 与 Squad 生成草稿。通过 preload 直调 Solution Issue 和 Markdown 创建接口均被宿主拒绝，未产生下游数据。 |
| 冲突门禁 | 人工选择 I-01 和 W-17 两条发现，登记「全部超时」与反例之间的冲突。界面禁用批准，宿主也拒绝直接批准请求。选择 W-17 并写明 12 分钟及整体超时率待测后，上下文可批准。 |
| 共享契约 | 单 Agent 和并行 Squad 生成相同的发现与证据引用。每条发现保留实际的 Agent 和 Run 来源，Squad 同一来源材料的两个子 Run 均可追溯。重复汇总保留已审核稿。 |
| 交接与交付 | 研究任务创建 Solution Issue，自动进入下游任务。下游显示已审核的输入 Context、继承证据及上游入口。Markdown 包含两条证据原文、冲突处理意见、Issue ID、Context ID、版本及摘要。实际导出文件与应用内 Markdown 一致。 |
| 重启 | 关闭并重新启动 Electron 后，从 Solution Issue 返回研究任务，回到交付物并逐字比较已保存的 Markdown。Audit 恢复证据审核、上下文创建、冲突登记与决策、上下文批准、交接、交付创建和导出记录。 |

该次截图的 Squad 血缘为 `AI-83AA9071` → `context-squad-run-c3f8b515-443a-44e8-a0e9-45c13c1ff631` v3 → `AI-A44579FD` → `deliverable-1564b19b-61e8-429c-9410-a2574aa66c79`。Local Files 将两份材料保存在同一个 Evidence `evidence-33623a127462768c` 中，Context 按文件展示两条原文发现。

[未决冲突与批准门禁](../screenshots/issue05-context-conflict.png) · [重启后的方案交付](../screenshots/issue05-solution-deliverable.png)

## 复跑

在仓库根目录执行。Electron 测试使用工作台已有的 Playwright 依赖，环境变量可指向已安装的 Electron 可执行文件。

```powershell
npm --prefix apps/desktop ci --workspaces=false
npm --prefix apps/workbench ci --workspaces=false
npm run build:desktop
node apps/desktop/test-reviewed-context.mjs
```

设置 `DAILY_TEST_ELECTRON` 可覆盖 Electron 路径。设置 `DAILY_CONTEXT_SHOTS` 可将截图写入指定目录。根目录 `npm test` 还覆盖现有资料、冲突决策、无关上下文拒绝、重复汇总、导出和重启后的 JSON 记录。

测试只为系统文件选择器设定隔离的输入与输出路径。Agent 使用确定性的本地文件读取，业务冲突由负责人登记和审核。此验收覆盖本地 Electron 原型的 Context Contract 和 Markdown 交付，统一工作台、真实外部推理服务与审批恢复在各自流程验收。
