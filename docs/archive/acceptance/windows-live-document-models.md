# Windows 文档与模型独立验收

文档候选使用 #99 的 `571ba4cf5d92a8457609d8cf7866252b2a35b0f0`，构建 Windows x64 Daily 0.4.12 便携包。只用合成《科学的春天》、临时工作台档案和临时 CLI 桥。两份正文的文件名相同，目录、正文和交付说明互异。

## 文档验收

实际 Windows 便携包已通过 `fixture` 和 `relay-fixture`。检查第二份正文的版本及路径、刷新后定位、分给两位助手的精确引文、第三条不发送、一处接受一处拒绝、缺证据保持待确认。另存后编辑表格，关闭宿主和 Electron，重启恢复同一张草稿并保存为私人 v2。两份原件及私人 v2 下载逐字节核对，原定稿保持 v1，正式事项为零。独立的合成失败任务验证「未收到反馈」和「重试此条」提示，原文保持原样。

模式和证据边界

- `fixture` 通过本机 Claude 和 Codex 协议夹具返回确定内容。未发送 HTTP 模型请求。
- `relay-fixture` 通过同一回环转发，并用受控 HTTP 响应代替供应商。两个回复的请求模型、上报模型和用量在转发回执分别记录，并与工作台记录核对。Codex 适配器记录用量，实际模型以服务回执为准。
- `deepseek` 通过两套测试 CLI 桥和受限回环转发访问 DeepSeek 的 HTTPS 接口。仅绑定两条精确合成提示，每条最多发送一次。工作台、测试子进程和回执只接收必要的测试数据。凭据由转发进程使用，上游错误正文丢弃。未注入 `DAILY_LIVE_DEEPSEEK_KEY` 时在发出请求前退出。本次执行没有访问在线模型。
- 合成失败与真实模式使用同一断言。无回复场景由本机夹具触发，不会向供应商增加调用。

从仓库根目录在 PowerShell 7 构建并复跑

```powershell
npm --prefix apps/workbench ci --workspaces=false
npm --prefix apps/workbench run build:win
$env:MIRADESK_TEST_EXE = (Resolve-Path 'apps/workbench/release/Daily-0.4.12-win-x64/Daily.exe').Path
$env:DAILY_DOCUMENT_JOURNEY_SHOTS = Join-Path (Get-Location) 'apps/workbench/.local/document-model-live'
$env:DAILY_DOCUMENT_JOURNEY_MODE = 'deepseek'
$env:DAILY_LIVE_DEEPSEEK_KEY = Read-Host -MaskInput '输入有权用于本次验收的临时 DeepSeek API 密钥'
try {
  node apps/workbench/test/document-same-file-journey.mjs
} finally {
  Remove-Item Env:DAILY_LIVE_DEEPSEEK_KEY
}
```

默认两个助手请求 `deepseek-flash`。可选 `DAILY_LIVE_DEEPSEEK_WRITER_MODEL` 和 `DAILY_LIVE_DEEPSEEK_RESEARCH_MODEL`，可使用 `deepseek-flash` 或 `deepseek-v4-pro`。切换 `DAILY_DOCUMENT_JOURNEY_MODE` 为 `fixture` 或 `relay-fixture` 可离线复跑。输出中的 `mode` 和 `model` 指明实际运行方式。[DeepSeek 模型与接口](https://api-docs.deepseek.com/) · [JSON 输出契约](https://api-docs.deepseek.com/guides/json_mode/)

截图可用 `DAILY_DOCUMENT_JOURNEY_SHOTS` 指定目录。验收比较 `01-second-file.png`、`02-review-decisions.png`、`04-recovered-draft.png`、`05-original-final.png` 及 `06-no-feedback.png`。转发门禁可用 `node --test apps/workbench/test/annotation-deepseek-relay.test.mjs` 单独复跑。

## #100、#101 与 #75

这两套验收在各自具备功能的便携包运行。固定的 #99 包尚无模型供应商目录和聊天选择器，准备脚本会在检查候选能力时退出。

- #100 的 `node apps/workbench/test/windows-provider-settings-acceptance.mjs` 走设置界面、Windows DPAPI 和本机回环模拟服务。检查连接、枚举与最小实测各自的回执，配置与实际上报模型、已知和未知用量、鉴权、限额、服务不可用、访客与协作者、停用及更换端点不沿用凭据。该脚本把随机测试密钥预置进隔离档案的 DPAPI 存储，Windows 原生输入框需独立收尾验收。可设 `DAILY_PROVIDER_ACCEPTANCE_SHOTS`。
- #101 的 `node apps/workbench/test/windows-model-selection-journey.mjs` 用 `startHost({ models })` 注入隔离目录和执行服务。它覆盖两次实际桌面发送、同名模型区分、窄窗与键盘、群内逐助手分配，以及 #75 的排队冻结、撤回一条、取消运行并重启续跑、模型别名与用量、额度耗尽、撤权，停用时记录任何意外的旧 CLI 回退。可设 `DAILY_MODEL_ACCEPTANCE_SHOTS`。这条脚本验证选择和运行契约，合并版应再以 #100 的正式供应商服务替代注入服务复跑。
- 共同的复测应在同一合并包验证设备降权、跨空间、供应商失效、恢复助手默认、不同话题互不污染，并核对原话题中的模型回执。延迟超时、原生凭据录入、联机模型费用及在线服务稳定性需实机确认。
