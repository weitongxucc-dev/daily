# Windows 2026-12-15 第一阶段 · C 线文档验收

候选基线 `c3a16082236deb21623d03b475ca28b248c37183`，Windows 工作台 0.4.20，源码 Electron 45.3.2。用隔离宿主、Electron 档案、TLS 配对访客、合成《科学的春天》和两个本地 CLI 协议助手。上一轮便携包证据见 [Windows UX 020 C](windows-ux-020-c.md)。

| 原票 | 本轮通过 | 待联验或边界 |
| --- | --- | --- |
| [#91 同文件阅读](https://github.com/weitongxucc-dev/daily/issues/91) | 私信、群话题、资料库的所选文件与交付说明分离。同名乙组文件按完整路径跨稿次换序，下标 1 → 0 → 1。标题、预览、复制、批注引文、逐字节下载均核对；目录、缩放、源码并排和独立滚动、刷新定位通过。配对访客撤权后已打开的正文清除并返回配对页，旧下载地址 401，撤权前私稿地址即 404。 | 本候选正式 Windows 包仍待同包复跑。 |
| [#92 草稿与版本](https://github.com/weitongxucc-dev/daily/issues/92) | 断网保存保留私人草稿和表格、引用、未支持语法；关闭并重启恢复。在隔离宿主持久化竞态稿，界面显示冲突及差异，两种取舍均复核；回执丢失可重送去重。原定稿 v1 不被覆盖，私人稿显式保存到 v2，访客写入 403。 | 竞争稿用宿主夹具生成。全链路真实供应商和本候选正式 Windows 包待联验。 |
| [#93 批注分工和取舍](https://github.com/weitongxucc-dev/daily/issues/93) | 两位助手各只收到本条授权意见和引文，第三条未发。两处差异一采纳一拒绝，缺依据仍待确认；没有回复时原文保留并可重试，重开仍见处理状态。宿主专项验证重复确认不重派，旧版本写入和迟到回复无效，全部拒绝不另存，封闭群分别核对审阅者、收件助手和成员版本。 | 助手回稿为确定性协议夹具。真实供应商与本候选正式 Windows 包待联验。 |

联验中四份下载均逐字节一致，原定稿与交付文件未改，事项数为零。首次同文件联验退出时 Windows 临时档案清理返回 `EPERM`。脚本增加释放等待并保留原始失败原因，复跑完整通过。候选业务代码无需修改。

## 复现

源码模式从仓库根目录设置 `DAILY_TEST_SOURCE_ELECTRON` 为 Electron 可执行文件的绝对路径。便携包模式可设置 `MIRADESK_TEST_EXE` 指向候选 `Daily.exe`。Windows 上可在测试进程设置 `GIT_CONFIG_COUNT=1`、`GIT_CONFIG_KEY_0=core.longpaths` 和 `GIT_CONFIG_VALUE_0=true`。

```powershell
$env:DAILY_DOCUMENT_JOURNEY_MODE='fixture'
node apps/workbench/test/document-same-file-journey.mjs
node apps/workbench/test/document-reader-ui.mjs
node apps/workbench/test/document-draft-ui.mjs
$names = @('annotations', 'chat-deliveries', 'html-annotations', 'file-desk', 'library', 'pinned-export')
node --test ($names | ForEach-Object { "apps/workbench/test/$_.test.mjs" })
```

三条 Electron UI 脚本、25 项专项单测通过。分别设置 `DAILY_DOCUMENT_JOURNEY_SHOTS`、`DAILY_READER_SHOTS`、`DAILY_DRAFT_SHOTS` 保存截图。实际截图和日志保存在 `D:/Mira 逆向/Daily-整改-1215/phase1/C`，其中 `document-same-file-journey/07-group-old-reopened-from-library.png` 是换序后的旧稿，`document-reader-ui/reader-access-revoked.png` 是撤权后的配对页，`document-draft-ui/03-version-conflict.png` 是版本冲突。
