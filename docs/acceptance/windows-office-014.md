# Windows 0.4.14 · 办公原件、聊天协作与右栏改稿

2026-12-13 在 Windows x64 的同一份 Daily.exe 和包内宿主上执行。使用独立档案、合成材料和隔离身份。技术验收对应 [工作台设计 v3](../../apps/workbench/DESIGN.md) 和 #105–#108。新人试用和次周回访由 #70 单独跟进。

## 从三份原件到一份通知

通过资料库导入三份真实格式的合成文件，分别打开预览，再从写作助手私信勾选三份原件。问题只提供所需字段，不写答案。模型响应包含 Word 的小组代号「银杏灯塔」、PowerPoint 第 2 页的「青竹楼405室」和 Excel 场次!B2 的 137 个名额。通知留在聊天中，未误开文件。 [Word](../screenshots/office014-office-docx.png) · [演示文稿](../screenshots/office014-office-pptx.png) · [工作簿](../screenshots/office014-office-xlsx.png) · [回答](../screenshots/office014-office-result.png)

这里验证的是提取正文、幻灯片可见文字和单元格保存值。演示顺序按文稿关系读取，跳过隐藏页和备注。Word 和 PowerPoint 解析依赖 Python 3。本次未验证图片识别、公式重算、版式还原或直接编辑原生 Office 文件。

## 同一套聊天与文档体验

1. 写作助手直接写《科学的春天》。追问「输出成 .md 文档」后，原文不变，只生成一个 Markdown 副本，不额外调用模型。文件在聊天旁自动打开。[私信和右栏](../screenshots/office014-office-export.png)
2. 在预建的测试群和原消息上通过界面选择助手及模型，写作、研究各自回复，另启汇总。界面捕获 9 次及 7 次不同的正文长度。两个同名文件中只自动打开指定的乙组/课堂/科学的春天.md，文件下标为 1。[分工](../screenshots/office014-01-group-model-selection.png) · [流式回复](../screenshots/office014-02-streaming.png) · [主稿](../screenshots/office014-03-same-delivery-reader.png)
3. 在正文上选两段分别批注。第三条意见保留在本地。对授权的两条建议一取一舍，另存新稿。原稿 405 个字符未改变，正式事项为零。[逐条决定](../screenshots/office014-04-annotation-decisions.png) · [新稿](../screenshots/office014-05-revised-document.png)

正式供应商通过 HTTPS 请求 DeepSeek，7 次调用的请求模型及回报均为 deepseek-flash。下表为最终通过的单次走查，未累计开发期间的复跑。计数取自供应商。

| 操作 | 输入 token | 输出 token |
|---|---:|---:|
| 三份办公文件 | 512 | 1684 |
| 私信作文 | 432 | 498 |
| 交稿、复核、汇总 | 663 / 653 / 1095 | 1358 / 451 / 2099 |
| 两条批注 | 223 / 187 | 260 / 448 |

私信源稿 c58cd3ed-d7b7-420b-a461-0a98c014c1f3，导出 29e05fbb-286c-4783-85ed-0de1908a6345。群主稿 0d138e36-bd11-4fc3-887d-098f526ecd8f，另存 e2d8cbff-a9ae-497c-8899-2251547c760d。

## 受控回归与发布范围

| 场景 | 验收结果 |
|---|---|
| #105 | 澄清零稿、重启只保留一个答复口、Tab 正常移焦、双稿询问版本。流式同一消息首次获得真实文件也能开稿，上滚后保持位置。[澄清](../screenshots/office014-after-clarification-zero-drafts.png) |
| #106 | 前台私信和话题保留输入与焦点，后台、旧版重放、多文件无主稿、已有编辑都不覆盖右栏。验证了正文和源码定位、两次原始下载与撤权。自动打开面向可读的 Markdown 和纯文本，Office 原件由用户点开。 |
| #107 | 左上角就地选择，两个「安装自检」空间按归属区分，切回保留原草稿、滚动位置和模型。真实 HTTPS 配对只读写入及失效选模返回 403。断线和故障使用受控条件。[同名空间](../screenshots/office014-09-space-same-name.png) |
| #108 | 实测输入和正文 13/21 px、字重 400，标题 16/22 px、字重 600，时间 12/18 px。通过 Electron 指定 125% 和 150% 并检查实际像素比，浅色 1260 和深色 760。中文组合输入用事件模拟，未改变 Windows 系统缩放，未替代真人输入法走查。 |
| 日常和专业回归 | 日常原话题追问、重启重读第 2 稿无正式事项。I-01/W-17 同一事项 a6fe8887-b3a4-409b-ab94-9250f0bcd3a1 走到独立配对身份签收 v2，内部 v3 不外泄，撤销后返回 410。使用受控本地执行和合成客户身份。 |

根测试、类型检查、桌面构建和 Windows 打包通过。工作台 185 项通过，1 项非 Windows 引擎路径测试跳过。受控模型、SSE 与故障测试不计入上面的真实调用。

## 复跑

在仓库根目录执行。用独立的测试 Python 环境安装 python-docx、python-pptx、openpyxl 生成样本。真实测试需在当前进程安全注入 DAILY_LIVE_DEEPSEEK_KEY，调用会消耗额度。未提供时跳过真实请求，脚本的 sse 模式可单独验证界面。

```powershell
npm.cmd --prefix apps/workbench run build:win
$env:MIRADESK_TEST_EXE = (Resolve-Path apps/workbench/release/Daily-0.4.14-win-x64/Daily.exe).Path
$env:DAILY_OFFICE_SAMPLES = Join-Path $env:TEMP ('daily-originals-' + [guid]::NewGuid())
python apps/workbench/test/office-originals.py $env:DAILY_OFFICE_SAMPLES
if ($env:DAILY_LIVE_DEEPSEEK_KEY) {
  ./apps/workbench/test/windows-live-group-document.ps1 -Mode deepseek
}
./apps/workbench/test/windows-live-group-document.ps1 -Mode sse
foreach ($case in 'clarity-turns','chat-delivery','chat-model-picker','windows-density','document-formats','document-reader','first-use-windows') {
  node "apps/workbench/test/$case-ui.mjs"
  if ($LASTEXITCODE) { throw $case }
}
npm.cmd run test:windows-journeys
```
