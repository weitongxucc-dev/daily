# Windows UX 020 C · 文件、网页与运行页

基线为 `3d8a587ffb0e3f654ce9f4e25761838ea6e88b1e`。在 Windows x64 上构建本线便携包，版本字段沿用 0.4.19，Electron 45.3.2。两位助手使用隔离 CLI 协议夹具。资料为合成的《科学的春天》、W-17、双页幻灯片和本机示例服务。浏览器测试使用隔离 TLS 站点。参照本版 [DESIGN C1–C5](../../apps/workbench/DESIGN.md) 及既有 [0.4.19 运行页验收](windows-routines-019.md)。

## 同场景复跑

| 路径 | 核对结果 |
| --- | --- |
| 群聊 → 乙组 v1 → 乙组 v2 → 资料库 → 乙组 v1 | 同名文件在两稿的原始下标从 1 变为 0，按完整路径切换。群聊草稿在切稿时保留。修复了「列表可见却打不开」的宿主问题。群成员可记最近打开，退群成员和非成员被拒绝。v1 下载逐字节一致。 |
| 资料库 → 各格式原件 | Word 提取正文；PPT 按演示顺序换到第二页，明确标记文字提取；Excel 切工作表、核对 W-17 的 09:00 和 09:12，并说明公式显示已保存值；PDF 切第二页，明确文本层范围；PNG 解码原尺寸；Markdown 保留排版。损坏 Word 和未知附件降级为仅下载。原件下载逐字节核对。 |
| 静态 HTML → 右栏 | 群里自动打开明确主稿，其目录和样式保持正确；焦点与草稿保留。静态 HTML 用独立受限帧，脚本、外部请求与提交保持禁用。 |
| 外网页面 → 来源核对 → 原话题 | 标签保留，显示域名和目的地。取消不改话题草稿，切频道不带旧话题根，跨空间清空原生视图。截图只在本机预览和显式复制；限时阅读遇登录、撤权或换页停止，未发送部分结果。 |
| 运行服务预览 → 确认回传 | 侧栏正文标题显示「本机运行页」、状态与版本，运行编号和端口从详情查看。同源表单仅提交一次，跨端口请求到达数为零。回传取消后零观察；确认后原话题收一条，输入草稿保留。旧端口换运行识别为失效，撤回授权后本机测试服务仍返回 HTTP 200。 |

## #91、#92、#93 的复核边界

- **#91**。联跑验证选中乙组原始下标 1 后同一阅读目标可刷新恢复，正文与摘要分开，群聊和资料库可按版回查。独立读者实测通过目录定位、源码独立滚动、125% 缩放、刷新恢复、窄窗、两次逐字节下载、配对撤权后旧下载地址返回 401。修复读者工具栏换行后按旧高度恢复源码位置的问题。
- **#92**。同一私人稿的草稿恢复、表格/引用保留、竞争稿冲突后的保留草稿或采用新版、丢回执重试、原定稿 v1 不覆盖、访客写入 403 均已复核。另存后事项为零。
- **#93**。两助手按原引文收件，第三条未分发。接受与拒绝分别生效，缺依据保持待确认，缺回应可重试。宿主专项覆盖重复确认不重派、过期结果不写回、全部拒绝不生成版本。

同包复跑从仓库根目录设置 `MIRADESK_TEST_EXE` 后，使用 `DAILY_DOCUMENT_JOURNEY_MODE=fixture` 运行 `apps/workbench/test/` 下的 `document-same-file-journey.mjs`、`document-reader-ui.mjs`、`document-draft-ui.mjs`、`document-formats-ui.mjs`、`html-reader-entry-ui.mjs`、`web-source-pane-ui.mjs`、`web71-read-task-ui.mjs`、`running-preview-ui.mjs`。

证据位于 `D:/Mira 逆向/.daily-integration-tests/ux-020/C`。同场景前后对照见 `before/formats/xlsx.png`、`final/formats/xlsx.png` 和 `before/run/03-confirm-before-sending.png`、`final/run/03-confirm-before-sending.png`。群稿修复前见 `before/group-library-reopen-blocked.png`，修复后见 `final/documents/07-group-old-reopened-from-library.png`。本机运行页的原生页面与工作台标题分别截取，避免把分层合成为一次画面。

正式集成包的真实供应商回执、真人可用性、Mac 或移动端均需另验。PDF/Office 仍按提取能力降级，远程端口转发和完整 Office 排版编辑仍在本线范围外。上述三个原票继续保留。
