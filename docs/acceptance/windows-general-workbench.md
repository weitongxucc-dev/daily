# Daily 0.4.5 · Windows 多助手工作台验收

2026-12-12，在 Windows x64 的正式工作台使用隔离档案、合成资料和本地归档引擎。每项桌面回归均从同一份便携程序启动，独立测试空间互不共享数据。未升级用户的个人试用安装。

## 从日常委派到专业交付

| 场景 | 实测结果 | 可以复核的记录 |
| --- | --- | --- |
| #66 个人使用 | 私信整理读书会材料，追问后读第二稿，零正式事项、零现场问题。按需安装 FDE 团，重复安装不复制，重启后定制与权限保留。 | [新空间](../screenshots/issue66-daily-start.png) · [市场](../screenshots/issue66-optional-fde.png) · [安装后](../screenshots/issue66-fde-added.png) |
| #67 花园开放日会议通知 | 群内无点名不执行，访客无权。取消、原文变更都没有启动任务。确认后同一请求重送，主责仍只有一次，另一位复核指定稿。原话题两份回复、零事项。 | [交办范围](../screenshots/channel-handoff.png) · [两份回复](../screenshots/channel-reviewed.png) · 原消息 7167fc4e-030a-4fc1-ae35-6ac750490aa6 |
| #68 只有原件 | 私信和频道点名分别只发 I-01.wav、W-17.xlsx，未预置转录。未安装语音模型时提示缺失，首稿只有 8 处表格引文。取消不重跑，确认补时间戳后同任务二稿有 9 处，核对 00:09 和记录表 B2、C2。撤回后老入口不能重新授权，由宿主回归验证。 | [缺失](../screenshots/attachment-68-pending.png) · [补录后](../screenshots/attachment-68-resumed.png) · 私信 e9b47e2c-68b7-4338-901f-82ce4925a3d1，频道 8aaff81c-ff32-4db4-99a7-11551321c45e |
| 专业交付回归 | 另起隔离档案，使用预置转录与同一张 W-17。09:00 到 09:12 用时 12 分钟，不能从这一单推算整体超时率。审查、定案、受控写入、重启核对、配对测试身份签收 v2 后保留内部 v3。实际写入一次。取消后不写，不确定只核对。 | 工单 50cad6b9-4741-4a6d-ad47-9e0451fc8006，原话题 b437969d-ec39-416c-9b04-19982eabbded，回执 11ce6e1e-58de-425b-80e9-fa8f06fc90e2 |
| 恢复 | 三次启动均使用不同桌面与宿主进程，找回助手、频道、话题、附件和事项。首屏模拟临时读取失败后可重试。 | [重启结果](../screenshots/windows-first-use-reopened.png) |

以上覆盖 [PRD](../product-requirements.md) 的日常、单次交办、手动补稿和恢复路径。尚需验证 #69 多人分工汇总、#23 真实语音识别、#70 普通用户和 #18 顾问的真人试用。本轮没有调用云模型或接触真实客户。

## 身份、文字和动作

[浅色](../screenshots/daily-light.png) · [新建助手](../screenshots/daily-portrait.png) · [深色 125%](../screenshots/daily-dark.png) · [720px 窄窗](../screenshots/daily-compact.png) · [设计规则与参考](../../apps/workbench/DESIGN.md)

![任务进入执行、等待补充、交稿三个状态时的短反馈](../screenshots/daily-motion.gif)

上图由打包版动效模块按测试状态逐帧渲染，并排循环便于比较。真实交办回归另检查了任务卡收到交稿事件。状态由文字表达，刷新不重播历史稿，系统减少动态效果会立即中断。形状、颜色、取消修改、改名、成员和消息一致性、窄窗无横向溢出均有回归。

## 复测

在仓库根目录的 PowerShell 执行。工作台套件共 136 项，135 通过，1 个 Unix PATH 发现测试在 Windows 跳过。根测试、类型检查及兼容桌面构建通过。

```powershell
npm.cmd --prefix apps/workbench run build:win
$env:MIRADESK_TEST_EXE = (Resolve-Path apps/workbench/release/Daily-0.4.5-win-x64/Daily.exe).Path
node apps/workbench/test/bot-portrait-ui.mjs
node apps/workbench/test/channel-handoff-ui.mjs
node apps/workbench/test/attachment-readiness-ui.mjs
npm.cmd run test:windows-journeys
node apps/workbench/test/first-use-windows-ui.mjs
npm.cmd run test:workbench
```
