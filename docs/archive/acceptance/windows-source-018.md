# Windows 0.4.18 · 从授权取材到指定稿次导出

2026-12-13，Windows 10 x64。集成提交 1c47df3，由 [#128](https://github.com/weitongxucc-dev/daily/pull/128)、[#130](https://github.com/weitongxucc-dev/daily/pull/130)、[#127](https://github.com/weitongxucc-dev/daily/pull/127) 与总控修正组成。测试使用个人档案以外的临时空间、合成网页和课堂资料。运行桌面候选包 Daily.exe，宿主从同包 resources/app 启动。

## 复现一份课堂简报

1. 在写作助手私信选 DeepSeek，附上《课堂记录.xlsx》。记录表 A2 是窗台、B2 是 23，没写组别、日期或温度单位。
2. 在内置浏览器分别打开两张本机 HTTPS 课堂网页。甲组第一天 3 片新叶，乙组第二天 5 片。核对[目标页与有效期](source-018/01-scope.png)，批准后[逐页勾选](source-018/02-draft.png)。加入草稿后再勾选让助手处理并发送。
3. 真实 deepseek-flash 收到三个输入，交付《科学的春天.md》。[右栏报告](source-018/04-export.png)分别列出两组观察和窗台记录，没有将温度分摊到两组。隐藏段落未进入任务或导出文件，未创建正式事项。
4. 从消息里的 Excel 来源点「定位原件」，[B2 定位结果](source-018/05-cell.png)为 23。右栏「导出」选 v1 和 Word，经 Electron 下载保存后用工作台解析器重新读取，核对观察结果、两个网页地址、B2、稿次和审核状态。网页和表格的出处均已解析。

联调先发现私信不能发起双页读取，随后发现文件正文残留编号和网页引用未核实。现已区分私信、话题，网页摘录有独立编号，正文和文件从同一份固定输入解析出处。无效位置保持未核实。出处表示可追溯的输入位置，结论仍需人核对。

| DeepSeek 实测 | 输入 Token | 输出 Token | 合计 |
| --- | ---: | ---: | ---: |
| 首轮，暴露文件编号和脚本基线问题 | 576 | 6904 | 7480 |
| 修复单元格引用后，发现网页标记问题 | 576 | 6105 | 6681 |
| 最终包 | 624 | 4970 | 5594 |
| 三轮合计 | 1776 | 17979 | 19755 |

## 其余验收和边界

| 范围 | 实测证据 | 边界 |
| --- | --- | --- |
| #71 网页 | 原话题草稿保留，页面切换和停止后不交付。登录[交还本人](source-018/03-login-handoff.png)，敏感文本阻止带回。取消路径网页写入和消息发送均为 0 | Windows 桌面两张 HTTPS 页的可见文字，一次 60 秒。未测试外部账号，登录、提交留给本人 |
| #71 记事本 | [核对入口](source-018/01-notepad.png)。真实记事本先停止再授权，回原话题的草稿只含计数、变化和核对时间 | 本机所有者对可编辑公共文本副本授权 120 秒，不回传正文，不自动发送，不支持任意桌面应用 |
| #8 原件 | [混合资料](source-018/mixed-sources.png)、[分页恢复](source-018/source-page-resumed.png)、[历史版本](source-018/fixed-library-version.png)。另用受控助手核对 Word、Excel、带时间戳转录和本地资料库。测试覆盖重复位置、换空间、撤权和撤回 | 本地授权资料。未验证外部知识库连接器同步。离线摘录有范围和缺项提示 |
| #12 稿次 | [签收 v2](source-018/01-pinned-signed-scope.png) 与内部 v3 分开。断网重开 Markdown 与 Word，重读 [Excel 两稿](source-018/04-pinned-xlsx-version.png)，保存前[撤权](source-018/03-revoked-before-saving.png)写入 0 次 | 可转换文本和表格。复杂版式、图片和链接样式可能丢失。实际文件用 Electron 下载到隔离目录，撤权时的保存选择器用替身，未操作系统原生覆盖确认框或 Microsoft Office 桌面程序 |

## 回归入口

根目录运行 `npm test`、`npm run typecheck`、`npm run build:desktop` 和 `npm run test:workbench`。工作台 223 项通过，Windows 跳过 1 项 Unix PATH 用例。应用目录运行 `npm run build:win`，用 MIRADESK_TEST_EXE 指向候选程序，逐个运行 test 目录的脚本。

- windows-live-source-delivery.mjs 默认只核对发送前的草稿，显式 --live 才调用 DeepSeek。临时加密凭据只用于隔离验收，未写入安装档案。
- web71-read-task-ui.mjs、windows-web-citations.mjs、windows-notepad-check.mjs 分别覆盖授权、网页引用、记事本。
- source-records-ui.mjs、pinned-export-ui.mjs 分别覆盖混合来源、固定版本与离线重开。
