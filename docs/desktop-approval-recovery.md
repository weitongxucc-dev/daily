# 独立桌面 Run 审批与恢复

在事项里的「执行历史」选择 Run。具备写权限的 Connector、声明须审批的能力，以及 Agent 配置的高风险动作会进入待审批。展开「审批参数」查看脱敏后的请求。关闭桌面再打开同一事项，批准或取消仍作用在原 Run。顺序小组在待审批的子 Run 停下，完成该子 Run 后可继续小组，已完成的子 Run 保留证据与回执。

「审批与执行审计」显示 Connector、能力、调用 ID、审批人、审批时间、事件及错误码。确认写入未生效且 Connector 允许重试时，「重试 Run」会回到待审批。写入已发出但结果无法确认时显示 `connector_outcome_unknown`，「核对写入回执」只读取原操作的回执。已取消的审批保留拒绝决定。

GitHub 拉取请求交付按本次请求的标记核对已有 PR。未找到唯一匹配、旧 PR 缺少标记，或 Connector 缺少回执查询能力时，Run 保留结果待确认。该自动核对覆盖 GitHub 拉取请求，分支创建的不确定结果需人工核对。敏感输入按 Runtime 现有脱敏策略保留摘要，恢复所需的原始输入须由获授权的来源提供。[GitHub 拉取请求查询接口](https://docs.github.com/en/rest/pulls/pulls#list-pull-requests)

## Windows 验收结果

| 场景 | 实测 |
| --- | --- |
| 单 Agent 待审批时退出并重启 | 批准前 0 次调用。批准后再送同一审批，1 次调用、1 次落盘、1 份 Evidence |
| 单 Agent 确认未写入的失败 | 重启后重试并重新批准，总计 2 次尝试、1 次落盘、1 份 Evidence |
| 单 Agent 取消后重启 | 审计保留拒绝决定，旧批准被拒，0 次写入 |
| 顺序 Squad 在首个子 Run 落盘后退出 | 取走回执时进入结果待确认，恢复回执后完成原子 Run。累计 1 次写入、1 份 Evidence |
| 取消顺序 Squad 的下一子 Run | 重启后保留取消状态，重复批准被拒，下一子 Run 仍为 0 次写入 |

W-17 证据记录 09:00 提交、09:12 首次响应、耗时 12 分钟与时限 30 分钟，原件定位为 `W-17!A2:D2`。

## Windows 复跑

脚本启动真实 Electron 主进程和生产 Renderer，通过正常 IPC 与 UI 批准、恢复、取消。受控 Connector 读取合成 I-01 与 W-17 数据，通过独占创建实际写入隔离目录，记录调用次数。崩溃测试在落盘后、Run 与 Evidence 落库前退出主进程，再从同一用户目录打开。验收使用本机文件系统和合成数据。GitHub 的查询与匹配另由 Connector 测试覆盖。

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run build:desktop
node apps/desktop/test/approval-ui.mjs
```

[待审批](screenshots/desktop-approval-pending.png) · [失败与错误码](screenshots/desktop-approval-failed.png) · [恢复审计](screenshots/desktop-approval-recovered.png)
