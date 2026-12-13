# Windows 群聊到同一份文档的验收

用接入 #100、#101 及右栏批注的 Windows 便携包运行。测试不注入模型服务。它只预置合成工作区和供应商设置，由包内宿主读取其隔离的 Windows DPAPI 密文，再通过正式供应商协议发送。课题和两份同名文件都是合成内容。

从仓库根目录在 PowerShell 7 运行，`-DailyExe` 指向总控构建的候选文件。

```powershell
$dailyCandidate = (Resolve-Path 'apps/workbench/release/Daily-0.4.12-win-x64/Daily.exe').Path
pwsh -NoProfile -File apps/workbench/test/windows-live-group-document.ps1 -Mode sse -DailyExe $dailyCandidate -Shots 'apps/workbench/.local/group-document-sse'

$env:DAILY_LIVE_DEEPSEEK_KEY = Read-Host -MaskInput '输入本次验收获准使用的临时 DeepSeek 密钥'
try {
  & apps/workbench/test/windows-live-group-document.ps1 -Mode deepseek -DailyExe $dailyCandidate -Shots 'apps/workbench/.local/group-document-live'
} finally {
  Remove-Item Env:DAILY_LIVE_DEEPSEEK_KEY -ErrorAction SilentlyContinue
}
```

真实模式在当前 PowerShell 进程内封装密钥，清掉明文环境变量后再启动 Node。托管进程只得到测试专用的 DPAPI 密文。真实端点固定为 DeepSeek，模型固定为 `deepseek-flash`。脚本验证两个参与者、汇总和两条批准的批注一共五轮生产供应商回执。回执只记模型和用量，无密钥、HTTP 请求头或原始响应。CLI 回退会触发失败。

标准流程从原群话题点击「分工协作」，用真实选择器为两位助手和汇总选择模型。两位参与者各须在同一群话题可见至少两次不同的正文增量。随后打开汇总交付的第二份同名正文，向两位助手发不同选段，第三条不授权。接受一项、拒绝一项，核对修订稿内容、原件字节、原始下标、版本、处理结果和零正式事项。未提供测量记录的意见保持「需确认」。

模式边界

- `sse` 使用隔离回环响应，验证生产客户端发送流式请求、处理增量与用量。回环只接受预期的合成请求。没有调用在线模型。
- `deepseek` 使用正式 HTTPS 供应商。当前验收线程无临时授权，在线回执由总控执行。
- 仅有 `a899c26` 时，正式供应商依然请求 `stream: false`。同时需要集成版把批注冻结到供应商绑定，并在群话题展示助手正文增量。脚本的连接和输出断言会显示这些缺口。

截图写在 `-Shots` 指定目录，包括选模、流式输出、同一交付物、批注取舍和修订稿。失败时保留 `failed.png` 与失败阶段。
