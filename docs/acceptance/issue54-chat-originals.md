# 私信和频道里的附件取证

在 Windows 正式 Daily 工作台中，向同一个助手分别发起私信和频道 @。两个入口使用同一套合成原件 I-01.wav 和 W-17.xlsx。用户只选择原件并提出核对要求，消息正文没有提供访谈结论、表格数据或响应时间。

| 入口与轮次 | 助手获得的材料 | 验收结果 |
| --- | --- | --- |
| 私信，第 1 稿 | I-01 和 W-17 | 原消息收到回复。点访谈引文后音频定位到 00:03；点表格引文分别聚焦 `记录!B2` 的 09:00 和 `记录!C2` 的 09:12。 |
| 私信，第 2 稿 | 撤回 W-17 的会话授权，仅保留 I-01 | 助手说明缺少工单记录。交付正文没有上轮的表值、12 分钟结论或表格引文。 |
| 频道 @，第 1 稿 | I-01 和 W-17 | 回复关联原消息。三个引文均可点击，播放器和表格焦点落到与私信相同的位置。 |
| 频道 @，第 2 稿 | 撤回 W-17 的会话授权，仅保留 I-01 | 助手交付证据缺口说明。没有已撤表格的数据、计算结果或引文。 |

两个首次回复均得出 W-17 的首次人工响应用时 12 分钟，在 30 分钟时限内，并说明单个样本的结论范围。两处对话合计产生四次真实 DeepSeek 响应，服务端返回的模型为 `deepseek-flash`，HTTP 状态均为 200，按执行顺序输出 1112、861、905、861 tokens。整个测试没有生成正式事项。

经 HTTPS 配对的只读成员看得到频道会话，私信对该成员不可见。该成员在两处尝试撤回附件均被拒绝。会话撤权控制助手后续取证，已交付的历史稿保留，原件的资料库访问权限单独生效。I-01 已有时间戳转录，本次覆盖读取和音频定位，语音识别验收另见[访谈转写](issue23-local-interview-transcription.md)。

[私信交付截图](../screenshots/chat-originals-dm.png) · [表格原件定位截图](../screenshots/chat-originals-cell.png)

## 畸形回复回归

集成时曾观察到频道撤权后模型返回 DSML 工具指令。0.4.2 对获准音频和工作表的核对轮次禁用外部工具，限定本轮模型输入。回归通过隔离宿主与受控引擎重放该响应，验证 Daily 在原话题告知用户没有生成核对稿，会话标记为失败，交付数量不变，也不自动重试。Markdown 里的代码示例仍可交付。普通 PDF 文件交付、现场任务和未撤权会话的前稿另有回归覆盖。

## 复跑

在已配置真实模型及相应运行引擎的 Windows 环境，从仓库根目录执行。脚本使用隔离的临时宿主与桌面配置。下面的模型名填写该环境实际配置的名称。

```powershell
npm.cmd --prefix apps/workbench run build:win
$env:MIRADESK_TEST_EXE = (Resolve-Path 'apps/workbench/release/Daily-0.4.2-win-x64/Daily.exe').Path
$env:DAILY_TEST_MODEL = '<已配置的模型名>'
$env:DAILY_TEST_ENGINE = 'claude'
node apps/workbench/test/chat-originals-ui.mjs
```

原件与授权的单元回归入口为 `node --test apps/workbench/test/original-evidence.test.mjs`。开发分支运行 `npm.cmd run test:workbench` 的结果为 122 通过、2 跳过、0 失败。根测试、类型检查和 Windows 打包通过。
