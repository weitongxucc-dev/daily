# Windows 群聊到同一份文档的验收

用接入 #100、#101 及右栏批注的 Windows 便携包运行。测试不注入模型服务。它只预置合成工作区和供应商设置，由包内宿主读取其隔离的 Windows DPAPI 密文，再通过正式供应商协议发送。课题和两份同名文件都是合成内容。

从仓库根目录在 PowerShell 7 运行，`-DailyExe` 指向总控构建的候选文件。

```powershell
$dailyCandidate = (Resolve-Path 'apps/workbench/release/Daily-0.4.13-win-x64/Daily.exe').Path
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
- `deepseek` 使用正式 HTTPS 供应商。真实联验由总控在隔离环境执行，见下方回执。
- 0.4.13 集成版对正式会话启用 SSE，将批注绑定到助手的模型来源，群内分别显示增量。

截图写在 `-Shots` 指定目录，包括选模、流式输出、同一交付物、批注取舍和修订稿。失败时保留 `failed.png` 与失败阶段。

## 2026-12-13 · Windows x64 0.4.13 实测

正式便携版 Daily.exe 与包内宿主在隔离测试档案运行。预置群聊、原始需求与两个助手的默认供应商，临时凭据用 Windows DPAPI 封装。通过界面逐个选择模型、确认分工、查看交稿和分配批注。只向官方服务发送合成课堂素材和模型生成的交稿。临时空间随测试退出清理。

### 最终同一轮的回执

群内写作、研究、汇总、两项批注均经正式供应商接口访问 DeepSeek。请求与返回均为 deepseek-flash，未回退到本地 CLI。以下仅计最终通过的一次运行，含排查和复测的总调用次数更多。

| 调用 | 输入 token | 输出 token | 群内正文长度变化次数 |
| --- | ---: | ---: | ---: |
| 写作 | 634 | 856 | 4 |
| 研究 | 624 | 365 | 6 |
| 汇总 | 1019 | 2861 | 交付两份文件 |
| 写作批注 | 223 | 367 | 两处独立修改 |
| 研究批注 | 187 | 384 | 缺逐日测量依据，待确认 |

[选择模型](../screenshots/0413-01-group-model-selection.png) · [群内增量](../screenshots/0413-02-streaming.png) · [打开原文](../screenshots/0413-03-same-delivery-reader.png) · [逐条取舍](../screenshots/0413-04-annotation-decisions.png) · [修订稿](../screenshots/0413-05-revised-document.png)

汇总交付 6460bab8-9510-412e-9740-f9dbf449b939 的第二份文件为「乙组/课堂/科学的春天.md」，源文 428 字符。选择“嫩芽长高了。晴天写下观察。”，接受第一句改成“嫩芽从泥土里探出了头。”，拒绝第二句改成“下午记下观察。”。未授权的第三条批注无任务。修订稿 14f53c73-1536-4d4b-a194-048df5f0582d 与仅替换第一句的预期全文严格相等，两个原文件均未改变，零正式事项。

### 复测发现和边界

- 首次真实运行中，参与者都生成了整套文件，原聊天无法看到各自流式正文。已在群需求之后重申当前分工，只由汇总人整合交稿。另一次模型将文学润色判为事实变更，保留了待确认结果。最终用例明确作者提供的是虚构文案，研究助手仍须核对实际数据。
- 快速切换两间私信时，旧发送锁会拦住第二次发送。按对话隔离锁，并让同一请求重试时使用原始空间和参数。独立回归覆盖了并行私信、取消、重启续跑、预算耗尽和撤权，未发生自动换源。
- 受控服务覆盖 Windows 原生凭据录入、模型检索、端点切换、流式中止和失败。实际 DeepSeek 采用临时配置，两名助手使用同一款模型。不同来源、同名模型和异常注入分别在独立受控环境验证。
- 文档专项另用 0.4.12 候选以及测试 CLI 桥转发两条真实请求，核对重启后的私人 v2、原定稿 v1 和三份下载。此专项与上表分开计数。
- 根测试、类型检查、桌面构建、Windows 打包和工作台回归均已运行。工作台 176 项通过，1 项 Unix 路径发现用例在 Windows 跳过。
