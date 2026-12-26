# #5 和 #6 同工单联合桌面验收

Windows Electron 使用同一用户数据目录与工作区，完整走一次 research Issue `AI-6A967B0F`。测试从 #5 留档 `AI-7E42D4DD` 复制 I-01 与 W-17 合成材料，核对文件 SHA-256 后生成新的研究工单。#47 现场原工单 `13202c92-6c49-4001-afd0-ed4d6781acad` 与 #5 留档均保留为来源参考。

| 验收点 | 实测 |
| --- | --- |
| 审批前重启 | 原 Run 恢复到待审批，重启前后 Connector 调用及落盘均为 0 |
| 确认未写入的失败 | 界面和持久化审计保留错误码 `fixture_write_unavailable`，凭据样例被遮盖。重启后原 Run 重试，仍须人工批准 |
| 已落盘但结果尚未登记 | 在实际文件落盘、Run 仍为运行中时退出。重启后核对原文件，只补登记原 Run 的结果 |
| 已完成但 Renderer 尚未收到结果 | Run 与 Evidence 已持久化，Context 尚未生成时再次退出。重启后恢复同一个可见完成结果。共 1 条持久完成事件、1 份成功 Connector 回执、0 条新增重复完成提示 |
| 审核与导出 | 审查采用 W-17 的 09:00、09:12 和 12 分钟结果。原 Run 的同一 Evidence 进入已审核 Context，Solution 继承该引用。审批重送保留 Context v3 和原摘要。实际导出字节与重启后的应用内 Markdown 一致 |

Run 为 `dbcc17d0-cd3b-4d61-950d-f5dad52bdda1`，Evidence 为 `evidence-640cde5a93d8bd90`，Context 为 `context-dbcc17d0-cd3b-4d61-950d-f5dad52bdda1`，Solution 为 `AI-89910F92`。脚本核对来源工作区、research Issue、Connector 幂等键、两个原文发现、批准状态、Solution 及导出的 Run、Evidence 与 Context。包括故障在内共有两次 Connector 尝试，实际落盘一次。

[完整 ID、材料 SHA-256 和审计索引](issue05-06-joint.json) · [实际导出的 Markdown](issue05-06-exported.md)

[初始待审批](../screenshots/issue05-06-approval.png) · [恢复后审计](../screenshots/issue05-06-recovery.png) · [重启后交付物](../screenshots/issue05-06-export.png)

在仓库根目录执行。工作台安装 Playwright 及 Electron 依赖，并构建独立桌面。

```powershell
npm.cmd run build:desktop
node apps/desktop/test/approval-context-ui.mjs
node apps/desktop/test/approval-ui.mjs
```

`DAILY_JOINT_SOURCE` 可指向 #5 留档的材料目录，默认生成相同字节的合成材料。`DAILY_JOINT_EVIDENCE` 可保留 JSON 和导出的 Markdown，`DAILY_JOINT_SCREENSHOTS` 可保留截图。测试为系统文件选择器提供隔离目录，写入由受控 Connector 执行。UI、preload、主进程、Runtime 和审计均走正常入口。真实 GitHub 写入与 macOS 属于独立联验范围。
