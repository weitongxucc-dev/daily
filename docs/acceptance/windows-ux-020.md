# Windows 0.4.20 · 第一阶段交互验收

2026-12-14，在 #144 合入后的 3d8a587 基线上集成三个分支。按 [DESIGN.md](../../apps/workbench/DESIGN.md) 复核 A5、A7、B3、B4、B5、B8 和 C1–C5。Windows x64 便携包使用独立用户目录、合成课堂数据与真实 Electron 窗口。测试凭据只在隔离档案内使用，结束后清除。个人试点安装沿用原有授权通道。

## 先看决策产生的位置

| 场景 | 改造前 0.4.19 | 参考及取舍 | 改造后 0.4.20 |
| --- | --- | --- | --- |
| 恢复默认 | [两个权限重新勾选，未保存](ux-audit-1214/after150.png) | [Mira 助手](https://mira.pro/docs/zh/bots) 的模型与能力分区。Daily 将权限增量单独确认 | [保留单项](ux-020/A01-model-reset-preserves-grant.png) · [新增确认](ux-020/A02-explicit-added-permission.png) |
| 识别同名模型 | [来源截短](ux-020/before-01-model.png) | [Mira 模型](https://mira.pro/docs/zh/models) 的搜索、当前项与品牌图标。Daily 私信常显引擎、型号、推理状态。未知端点不用别名认品牌 | [直连 DeepSeek](ux-020/01-model.png) · [同名收藏](ux-020/A03-wide-favorites.png) · [群内来源](ux-020/A06-distinct-team-sources.png) · [供应商](ux-020/A07-provider-catalog.png) |
| 多助手分工 | [需求与配置](ux-020/before-04-preview.png) | [Orca](https://orca.dev/) 官网用协调者与执行者分栏。Daily 用首屏摘要说明分工、附件、来源、上限和回复位置，保留聊天主线 | [同题配置](ux-020/04-preview.png) · [含汇总人](ux-020/04-confirm.png) · [固定操作区](ux-020/04-roles.png) |
| 消息已读仍需处理 | [收件箱](ux-020/before-inbox.png) | [T3 Code](https://t3.codes/) 官网的工作状态独立显示。Daily 保留按原话题回跳、问询、审批及待核对回执 | [三条待处理](ux-020/after-pending.png) · [核对回执](ux-020/after-receipt.png) |
| 右栏交稿 | [已能打开右栏](ux-020/before-05-team.png) | Mira 把文件身份放在正文之前。Daily 额外明确稿次、交稿人、可编辑副本和格式降级 | [新稿](ux-020/05-team.png) · [重开](ux-020/06-reopen.png) · [右栏打开时换模型](ux-020/05-dock-picker.png) |

改前为同题受控接口或历史复测。竞品以用户提供的 Mira 原图和 T3 Code、Orca 官网可见演示为据，仅比较可观察的入口和层次。三联图留在本机，项目只保存 Daily 合成数据截图。跨产品未做同账号任务、性能或准确率比较。

## DeepSeek 实测

通过界面选中独立验收供应商。请求与供应商回执均为 deepseek-flash。按成功请求返回的输入与输出计数统计，不推算金额。

| 路径 | 次数 | 输入 | 输出 | 观测 |
| --- | ---: | ---: | ---: | --- |
| Excel 及原话题追问 | 2 | 812 | 3435 | [核对甲 3、乙 5](ux-020/02-check.png)，[追问仍得到 8 片](ux-020/03-followup.png) |
| 群聊两人分工及汇总 | 3 | 1729 | 1208 | 写作起草、研究核数、写作汇总。自动打开《科学的春天》Markdown，重启宿主与主窗口后再次定位同稿 |
| 本机运行页的验收要求 | 1 | 430 | 208 | [打开运行页](ux-020/09-running.png) · [回传前核对](ux-020/10-review.png)。界面自动化选乙组、测试提交一次，确认前零回传，确认后 1 条，保留原草稿，停止后原生视图关闭 |
| 合计 | 6 | 2971 | 4851 | 共 7822 Token，正式事项 0 |

模型提供课堂内容和验收要求。运行页由受控服务提供，提交与回传由 Electron 测试执行。没有让模型操控个人电脑。

## 受控回归与复跑

- 根测试、类型检查、研究桌面构建、差异检查通过。工作台 239 项中 238 通过，1 项 Unix 路径检测按平台跳过。第一次并发回归的队列读取遇到 ECONNRESET，测试请求关闭连接复用后完整重跑通过。离线图标回退测试修复档案隔离并重跑通过。
- 成品应用设置 MIRADESK_TEST_EXE 指向 Daily.exe，在 apps/workbench 中逐一运行 node test/文件名。chat-model-picker-ui.mjs 设 DAILY_MODEL_UX020_ONLY=1，覆盖三类已有权限、增权确认、同名来源、临时选择失败保留及成功恢复、收藏和图标降级。应用缩放及视口组合为 [1360 / 100%](ux-020/A04-100-light.png)、[1024 / 125%](ux-020/A04-125-light.png)、[760 / 150%](ux-020/A04-150-dark.png)，各自明暗都测，搜索占位文案对比度检查 ≥4.5。未穷举所有显示器与系统 DPI。
- [协作与恢复](windows-ux-020-b.md) 复跑 team-runs-ui.mjs、pending-actions-ui.mjs。模拟问询、审批、未知引导回执，含已读、重启、撤权和浮岛定位。
- [文件与网页](windows-ux-020-c.md) 复跑 document-reader-ui.mjs、document-formats-ui.mjs、document-same-file-journey.mjs、web-source-pane-ui.mjs、running-preview-ui.mjs。同名稿、逐条取舍和过期写入走受控回归。Office、PDF 依格式提取，保留原文件下载。静态稿、网页取材、本机运行服务分别授权。
- 真实复跑入口为 node test/windows-live-routines.mjs --live dm group preview。DAILY_FULL_DOCUMENT_DPAPI_FILE 仅指向当前用户加密的隔离测试文件，DAILY_ROUTINE_SHOTS 指向独立输出目录。未传 --live 时使用可重复的本机协议夹具。
- Windows 技术验收不计入 #70 的真人或次周数据。#91–#93、#100、#101 保留各自验收范围。#135 未启动。
