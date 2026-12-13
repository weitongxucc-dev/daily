# #93 文档批注分工与逐条审改

验收对象为 `apps/workbench` 的 Windows x64 便携构建 Daily 0.4.12。试跑使用临时工作空间、临时设备配对和合成《科学的春天》。写作助手走 Claude CLI 的流式 JSON 管道，研究助手走 Codex app-server 的 JSON-RPC 管道。两个子进程均使用离线协议夹具，采集实际收到的提示词，固定返回可重复的建议。未调用在线模型。

1. 打开工作频道的文档附件，切换到第二份正文 `附件/科学的春天.md`。打开右栏「文档批注」，留两条选段意见及一条全文备忘。确认过程中保留原聊天、聊天输入草稿和文件选择，没有打开居中对话框。
2. 把第一条分给写作助手、第二条分给研究助手，保留第三条「暂不分发」。确认页按收件人显示意见和引文。实际管道分别只收到各自的意见及引文。交付说明、另一份文件、未选全文备忘及对方引文没有出现在调用中。[分发确认截图](../screenshots/issue93-annotation-confirm.png)
3. 接受写作助手第 1 处建议，拒绝第 2 处。手动标记写作意见已解决。研究意见因缺逐日测量记录保留「需确认」。保存的修订稿只含接受的改动，原正文保留，未产生正式事项。[逐处取舍截图](../screenshots/issue93-annotation-decisions.png)
4. 重启宿主及 Electron 后回到原文，确认意见、决定和处理者仍在。用新请求编号重复提交同一分工，任务和 CLI 调用数保持为 2。
5. 故意延迟一条旧稿回复，收到后核对 v2 正文及 v1 批注。旧回复未应用。让夹具返回非授权引文的修改，宿主将该轮标为失败。通过 HTTPS 配对验证未入封闭群的成员和只读访客均无法写入批注。封闭群内助手移除及群成员版本冲突由宿主测试覆盖。[过期回复截图](../screenshots/issue93-annotation-stale.png)

在 Windows x64 从仓库根目录复跑：

```powershell
npm --prefix apps/workbench ci --workspaces=false
npm --prefix apps/workbench run build:win
$env:MIRADESK_TEST_EXE = (Resolve-Path 'apps/workbench/release/Daily-0.4.12-win-x64/Daily.exe').Path
$env:DAILY_ANNOTATION_SHOTS = (Resolve-Path 'docs/screenshots').Path
node apps/workbench/test/document-annotations-ui.mjs
node --test apps/workbench/test/annotations.test.mjs
```

产品入口在阅读器右栏，当前兼容入口覆盖已有 Markdown 阅读器。分发支持 Codex 和 Claude。单次最多分发 25 条，每条最多发送 2 万字符。全文写批注可使用 20 万字符以内的正文。公共原文的修订副本仅本人可见，私信及封闭群原文的修订副本继承原件可见范围。分发须经过明确确认。

#91 可将 `canComment` 对应的 `onComment(target)` 转给 `reading.writing?.onComment(target)`。构造 `writingReview` 时传 `externalComment: true` 即使用 #91 的单一按钮。独立接入可从 `public/document-annotations.js` 使用 `openDocumentAnnotations(target, options)`，并在切换正文时调用返回控制器的 `reset()`，在状态更新时调用 `refresh()`。当前分支的实测使用兼容入口，待总控在 #91 集成版验证同一按钮。
