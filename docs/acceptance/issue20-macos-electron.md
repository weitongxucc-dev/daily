# #20 macOS 主窗口与 Turn Island 验收

在 macOS 13 Ventura 或更高版本的图形登录会话中，从仓库根目录执行。需要 Node.js 22.15+，命令使用仓库锁定的 Electron 和 Playwright 版本。普通工作台从仓库根目录使用 `npm run workbench:desktop`。[Electron 官方系统要求](https://www.electronjs.org/blog/electron-44-0#removed-macos-12-support)

在 Finder 解压验收包后，也可双击 `docs/acceptance/Start-Daily-20.command`。它在这个验收包内安装依赖，启动同一组手工检查，并将结果写入验收包下的 `issue20-artifacts`。

```sh
npm --prefix apps/workbench ci --workspaces=false
DAILY_MAC_SMOKE_ARTIFACTS="$PWD/issue20-artifacts" npm --prefix apps/workbench run verify:mac -- --manual
```

命令用本次生成的测试授权启动本地回环宿主、临时工作区和 Electron 配置。验收数据为合成 I-01 / W-17；会话扫描也限定到本轮的合成目录。窗口会在自动检查后保留供现场操作，用 Cmd+Q 结束。退出时命令关闭自己启动的宿主并清理临时资料。可省略 `--manual` 做自动回归。

脚本验证主窗口与岛连接同一隔离宿主、岛在主显示器工作区顶部居中并设置为跨空间可见、岛初始不接收键盘焦点。通过 Electron 调用主窗口的关闭操作，再经岛的正常路由打开指定会话，并验证 Dock 激活事件能重新显示主窗口。两张自动截图只包含 Electron 页面内容。原生系统按钮、指针、焦点和 Finder 拖拽分别按下面的手工步骤记录。

## 在 Mac 上操作

1. 核对红黄绿按钮的位置，拖动顶部空白标题区，并试用标题区旁的控件。分别看浅色、深色及跟随系统。记录底壳、白色圆角画布、主窗口最小尺寸和长内容的可读性。用红色按钮关闭主窗口，确认岛仍在，再从岛打开会话或从 Dock 显示主窗口。
2. 打开合成消息的回复话题，检查频道、私信、话题栏和悬停操作胶囊。展开与折叠长消息及长表格。打开「问题闭环」的合成首次响应条目，走查双浮板。打开「企业流程图谱」，定位待审的「首次人工响应」提案。打开本机扫描，导入第一轮夹具生成的合成会话。
3. 切到 Finder，再切换桌面空间。检查岛仍居中，指针进入时展开，移出后收起，并检查透明边缘能点到后方窗口。让 Finder 保持焦点，从岛审批图谱提案或提交两项选择。确认工作台主窗口不抢焦点。点击「补充一句话」的输入框，确认能输入并在提交后释放键盘焦点。五项选择通过「去窗口回答」检查原会话定位。
4. 在 Finder 用「前往文件夹」打开脚本输出的原件路径所在目录。把 `W-17-合成原件.txt` 拖入岛的「补充工单证据」，在工作台打开原件，逐字核对 09:00 与 09:12。
5. 仅在本机已有获准使用的 Claude Code 或 Codex 登录时，使用合成问题真实跑一轮。核对该问题的证据、图谱提案确认结果和原话题回复。记录实际引擎、运行状态和可核对的引用。遇到缺少登录、权限或引擎时，如实记录该项待验。

## 留证

`darwin-session-restore.json` 记录 UTC 时间、平台、隔离宿主进程，以及关闭前后同一会话的空间、来源消息、待回复问题、执行轮次和任务数量。原生操作完成后正常退出，再查看 `darwin-manual.json` 各项实际结果。原生红灯、窗口拖动、焦点及 Finder 的操作仍需分别留证。

保留终端输出的 platform、arch 和 Electron 版本。原生截图应能看到窗口按钮、岛在其他应用或桌面空间的位置，以及实际拖拽和回读。记录每项的结果与阻塞。Windows 可用 `node apps/workbench/test/macos-electron.mjs --windows-smoke` 核对渲染器、同宿主及返回原会话。Windows 输出与既往的 macOS Node 宿主验收均单独记录。
