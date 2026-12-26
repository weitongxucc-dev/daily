# #92 正文编辑与草稿恢复验收

2026-12-12 在 Windows x64 运行正式 `apps/workbench` 的 Daily 0.4.12 便携构建和实际宿主。使用隔离 Electron 档案、临时资料目录、测试授权和 HTTPS 配对。验收材料为合成的《科学的春天》，其中包含多个文件、BOM、CRLF、引用、表格、参考链接和带空行的代码围栏。

## 复跑

从仓库根目录运行以下 PowerShell 命令。需要已有的 Workbench Electron 与 Playwright 依赖，以及本机 Chrome。

```powershell
npm --prefix apps/workbench run build:win
$env:MIRADESK_TEST_EXE = (Resolve-Path 'apps/workbench/release/Daily-0.4.12-win-x64/Daily.exe').Path
$env:DAILY_DRAFT_SHOTS = Join-Path $PWD 'apps/workbench/release/issue92-evidence'
node apps/workbench/test/document-draft-ui.mjs
node apps/workbench/test/document-reader-ui.mjs
node --test apps/workbench/test/document-draft.test.mjs apps/workbench/test/library.test.mjs
```

1. 在工作频道打开《科学的春天》的 Markdown 文件（原始下标 1）。修改一段，撤销并重做，在源文中插入链接和表格并撤销。返回聊天，再打开这一文件，恢复原有草稿。宿主资料条数没有增加。
2. 关闭宿主后点「保存版本」，确认断开提示和草稿仍在。退出 Daily，重新启动宿主和 Daily，在原文件重开草稿，确认正文一致。[重启恢复截图](../screenshots/issue92-recovered.png)
3. 第二位助手的竞争稿由隔离夹具用生产 `complete()` 状态转换写入，Markdown 改到原始下标 0。再保存时并排显示「我的草稿」「助手新版」和浅色标记，行号和技术差异默认收起。用「保留我的草稿」确认后才保存私人续稿，原定稿仍是 v1。再次从旧稿编辑，改用「采用新版」，回到阅读再打开，确认采用的正文仍在本地草稿中。[版本冲突截图](../screenshots/issue92-conflict.png)
4. 模拟私人续稿已由宿主落盘、界面未收到回执。重启宿主和 Daily 后从同一草稿重送，校验请求编号和续稿 ID 相同，宿主只有一份 v1。修改续稿的表格单元格并显式保存，验证同一文档从 v1 到 v2，v1 可在版本接口读回。逐字节核对两个版本中其余 Markdown、BOM、换行和原定稿。用 -1 尝试写交付摘要，宿主返回 HTTP 400。
5. 以只读访客从 Chrome 经实际 HTTPS 配对打开共享稿。界面无编辑入口，访客看不到私人续稿，直接提交写命令为 HTTP 403。本轮正式事项数为 0。[只读访客截图](../screenshots/issue92-viewer.png)

## 接入与边界

- `reader.edit` 从现有阅读器的选中文件适配。#91 可直接将 `{docId,fileIndex,revision,path,text}` 传给 `openReaderDraft(target)`。文件下标取 `doc.files` 原始位置，直接正文用 -1 和 `doc.filePath || doc.title`，版本分别使用任务稿次和资料修订号。
- `doc.revise` 在宿主事务中校验身份、文档可见范围、原始下标、路径和当前版本。本人未定稿文本走现有历史机制，助手交付、共享稿或定稿显式保存为本人续稿。自动保存留在当前设备的本地档案。
- 竞争稿的文字由夹具提供。真实外部模型、安装包签名、跨设备草稿漫游及 #91 合入后的完整链路留待联合验收。按版导出归 #12。
