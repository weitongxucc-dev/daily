# Windows 右栏自动打开主稿

候选包为 Daily 0.4.13 Windows x64 便携版。两条验收使用独立临时档案和合成《科学的春天》素材。单会话用本地 Claude 协议夹具，群组用走供应商 HTTP 适配层的回环 SSE。截图中的模型和用量来自夹具。

| 验收 | 结果 | 截图 |
| --- | --- | --- |
| 前台私信与话题 | 新稿落盘即打开正文。草稿和输入焦点保留，话题回复框继续可用。刷新未重开已关稿件，来源会话在消息「更多」中。 | [私信](../screenshots/issue106-dm-auto-open.png) · [原话题](../screenshots/issue106-topic-and-reader.png) |
| 后台、窄窗口与已有编辑 | 后台完成只保留文件入口。窄窗口可手动打开并关闭。另一稿落盘时保留当前未存编辑。 | [后台文件行](../screenshots/issue106-background-closed.png) |
| 文件身份与版本 | 私信两个同名且无明确主稿的文件等待选择，路径可区分。可手动重开第 1 稿。纯文字答复没有文件入口。 | [重开第 1 稿](../screenshots/issue106-reopen-v1.png) |
| 两助手与可选汇总 | 选择两位助手并另设汇总后，各助手流式增量分别出现。右栏唯一打开事件指向所交第二个同名文件。该文件可分发两条批注，第三条留在本地。采纳一句、拒绝一句后另存，原稿保留，事项为零。 | [群组主稿](../screenshots/issue106-group-main-file.png) |

默认分工无汇总，独立步骤保留署名。省略 `summaryAssistant` 的旧客户端沿用原总控汇总。只有多个文件且回执声明准确的 `primaryFile` 路径时，自动选择某一个文件。

```powershell
npm --prefix apps/workbench run build:win
$env:MIRADESK_TEST_EXE = (Resolve-Path 'apps/workbench/release/Daily-0.4.13-win-x64/Daily.exe').Path
$env:DAILY_AUTO_DELIVERY_SHOTS = Join-Path $PWD 'apps/workbench/.local/issue106-reader'
node apps/workbench/test/chat-delivery-ui.mjs
& apps/workbench/test/windows-live-group-document.ps1 -Mode sse -DailyExe $env:MIRADESK_TEST_EXE -Shots (Join-Path $PWD 'apps/workbench/.local/issue106-team')
```

选模兼容回归 `chat-model-picker-ui.mjs` 也用同一便携包通过，覆盖来源会话新入口、重启后队列、部分失败重试、可选汇总及配对降权。模型调用均由本地夹具执行。

自动打开覆盖 Markdown 和纯文本。UI 实测覆盖单窗口内的会话切换、刷新、窄窗口和已有编辑。空间切换、在线撤权、实际断线恢复、Windows 125%／150% 缩放、Office 和真实 DeepSeek 由集成候选复验。自动打开策略单测核对无可见文件、撤回输入、旧事件、分稿及汇总的选择边界。
