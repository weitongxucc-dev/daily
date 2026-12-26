# 一边聊，一边读

2026-12-12 · Windows 个人工作台 0.4.10

## 阅读与编辑

打开聊天交付、话题原件或资料库文件时，主工作区保留原对话，文档占用右边的详情栏。关掉预览恢复原话题、草稿和位置。收窄窗口时先隐藏列表，760px 及以下改为单栏。Markdown 排版编辑和源文切换在右栏完成，保存副本保留原件。确认定稿、外发等独立操作仍有确认步骤。

[聊天和正文](../screenshots/0410-reader.png) · [排版编辑](../screenshots/0410-editor.png) · [工作表](../screenshots/0410-xlsx.png)

参考用户提供的 Mira 分栏截图和 [VS Code 的 Markdown 并排预览](https://code.visualstudio.com/docs/languages/markdown)。本次实现聊天与右栏并行阅读，未做源文与渲染双向滚动。文件类型限制沿用 [0.4.9 验收记录](049-chat-and-documents.md)。

## 回答过程

普通本机问答按 CLI 上报的公开正文增量刷新。首段抵达后就能读，结束时以最终消息替换临时文字。执行状态显示当前动作，点击耗时和步数查看本轮时间线及用量。忽略推理增量、工具入参和子助手内部消息。没有真实增量时等待完整结果。原件核验、诊断、受限任务、结构化文件交付和配对访客不承诺提前显示正文。

[分段到达的回答](../screenshots/0410-chat-stream.png)。conversation-ui 用受控 Claude CLI 分段输入，断言回复未完成时能看第一句且版本数为零，最终只落一稿。Kimi ACP 夹具校验逐段内容和会话隔离。Codex 接入匹配当前轮次和消息的正文事件。本轮没有使用在线模型计费验证。

## 内置浏览器

桌面端输入 HTTPS 网址后，右栏通过 [Electron WebContentsView](https://www.electronjs.org/docs/latest/api/web-contents-view) 载入网页，可前进、后退、重新加载，也可另选外部浏览器。独立临时会话，无工作台预加载脚本，不继承系统浏览器登录状态。关闭浏览视图释放页面。任务交付的静态 HTML 仍走原有受限预览。

embedded-browser-ui 在独立桌面测试中实际加载 [Example Domain](https://example.com/)，验证页面标题、右栏尺寸、会话隔离、无 Node 和工作台接口、聊天输入保留。此处为[子视图单独截图](../screenshots/0410-embedded.png)。无多标签、账号同步、下载管理或助手代操作。

## 回归方法

将 MIRADESK_TEST_EXE 设为打包的 Daily.exe，在 apps/workbench 下用 node test/ 目录中的 .mjs 脚本逐个复验。document-reader-ui 在 1024、1400 和 1500 像素检查阅读器与输入框不相交，验证侧栏编辑、下载、直接发送消息。first-use-windows-ui 从话题打开 CSV，按 Escape 还原输入。document-formats-ui 覆盖 13 个合成样本。file-desk-ui 和 library-paired-viewer 核对版本、审阅、定稿及权限变更。
