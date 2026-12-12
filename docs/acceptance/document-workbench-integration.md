# #91 / #92 / #93 文档工作台联验

2026-12-12 在 Windows x64 构建和运行 Daily 0.4.12 便携包。五套界面回归使用同一个 `Daily.exe` 和它内置的宿主，每套使用独立的测试资料和 Electron 档案。包内宿主、主进程、阅读、编辑和批注的 16 项资源逐项比对 SHA-256。

## 复跑

```powershell
npm --prefix apps/workbench run build:win
$env:MIRADESK_TEST_EXE = (Resolve-Path 'apps/workbench/release/Daily-0.4.12-win-x64/Daily.exe').Path
node apps/workbench/test/document-reader-ui.mjs
node apps/workbench/test/document-draft-ui.mjs
node apps/workbench/test/document-annotations-ui.mjs
node apps/workbench/test/file-desk-ui.mjs
node apps/workbench/test/document-formats-ui.mjs
npm run test:workbench
```

| 回归 | 实测结果 |
| --- | --- |
| 阅读 | 同名文件按原始下标区分，资料库、工作区和聊天共享阅读器。目录跳转、源码与正文对齐、源码独立滚动、刷新恢复所选文件和缩放、两次原件下载、旧稿取件与撤权通过。[刷新后的源码定位](../screenshots/document-workbench-source.png) |
| 草稿与版本 | 本机草稿断开重启后从原稿恢复。竞争稿触发对照，保留草稿和采用新版均可继续，回执丢失后重送复用请求。原定稿 v1 保留，私人续稿在同一文档从 v1 到 v2。摘要写入 HTTP 400，访客写入 HTTP 403，事项数为 0。[版本冲突](../screenshots/document-workbench-conflict.png) |
| 批注 | 右栏只有一个「文档批注」入口。切换文件时旧面板收起，第二文件保留原始下标、路径和版本，聊天草稿仍在。分发确认、按范围送两个助手、单条取舍、重启去重、旧版及格式失败反馈和封闭群权限通过。[分发确认](../screenshots/document-workbench-annotations.png) |
| 文件台账 | 既有审阅意见、定位旧版选段及加入问题证据可从同一右栏操作。还覆盖资料库筛选、访客来源、定稿、网页版本、Office 下载及 Git 快照。 |
| 附件格式 | 13 个样本通过。实测 Word、Excel、PDF、图片、文本、Markdown、分隔文本和日志；损坏 DOCX 明确提示失败，仍可下载原件。 |
| 工作台 | 170 项通过，1 项跳过。 |

竞争稿与助手回复使用测试夹具，执行环境为实际便携客户端、宿主与本机 HTTPS 配对。真实外部模型、跨设备草稿同步及安装包签名留待专项验收。
