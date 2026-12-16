# Daily 工作台

[产品蓝图](../../docs/product-blueprint-v1.md)定义产品定位与后续分期。本目录包含目前的桌面壳、本地宿主、浏览器界面和命令行入口。

## 从源码启动

使用 Node.js 22.15+，Git 需在系统 PATH 中。在本目录执行：

```bash
npm ci --workspaces=false
npm run desktop:mac
```

macOS 和 Windows 均可使用 `npm run desktop`。macOS 实机验收可运行 `npm run verify:mac -- --manual`，步骤见[主窗口与 Turn Island 验收说明](../../docs/acceptance/issue20-macos-electron.md)。用 `node host.mjs` 启动宿主后，也可在浏览器打开 `http://127.0.0.1:43821/`。宿主与单测可直接使用 Node.js。Windows x64 可以用 `npm run build:win` 生成本地便携目录。关闭桌面窗口后，已启动的宿主可继续运行任务。

## 桌面导航

从左侧进入消息、会话、问题闭环、企业图谱、资料库、成员、事项、插件、工作区和自动化。问题闭环和企业图谱分别支持直接打开 `/#loops` 和 `/#graph`。拖动列表右侧边缘可以调宽，Ctrl+B 收起或展开，Ctrl+K 跨模块搜索。在窄屏重复点当前模块可展开列表。「更多」里可以进入发布控制台。

- 成员页提供 9 个助手团和 23 个角色模板。新空间仅有研究助手、写作助手和资料归档员。需要企业交付时，在「成员 → 助手市场 → 助手团」搜索 FDE，查看四位助手的职责，选择引擎并添加到空间。重复添加只补缺少的角色，已有空间的成员与记录原样保留。空间成员可以继续创建助手、会话和自动化。插件的连接器页展示外部工具目录和两个内置能力说明。详情标明当前接入条件。
- 工作区的默认目录由 Daily 管理。可以创建文件、文件夹，导入文本目录，编辑记忆，或在本机查看已绑定的 Git 快照。资料库支持个人收藏、分组、回收与恢复，基础表格可录入、分组和筛选。
- 在「资料库 → 筛选」可组合工作区、来源会话、资料类型和「只看定稿」。同一项目目录的资料派给助手后，交付稿归入该工作区。所有者和管理员打开稿件可标为内部定稿，列表按具体稿次定位，详情可返回来源会话。继续编辑或生成下一稿后，原定稿仍可查看。
- 自动化支持四种示例，以及由表单确认触发时间。事项支持周目标、个人视角、分配规则和工单快照导入。

## 设置字段搜索

打开「工作空间设置」，或在任一设置分区的「搜索设置」输入字段名、别名或作用范围。例如从「空间成员」搜索「字体大小」，按回车会进入「外观与引擎」并聚焦「界面字号」。有多条结果时用上下方向键选择，回车打开。Esc 或「返回设置搜索」可带着原搜索词返回。「清除搜索」恢复分区列表。

结果标有全局、本机、空间或个人。字号随当前客户端保存，空间助手模型由管理员设置，用量按当前身份可见的记录筛选，收件箱关键词属于当前成员。设备配对仅在宿主提供。宿主启用局域网 HTTPS 后可直接定位设备名称和成员，未启用时可定位接入条件。

Windows x64 便携版已用隔离空间核验。宿主将字号设为 125% 后重载，根字号为 20px，并通过设备表单签发配对码。两个独立 Chrome 会话通过回环 HTTPS 配对。管理员用方向键选中助手模型并保存，访客搜索同一词只看到用量筛选。访客保存的个人关键词在管理员会话中为空。管理员降为访客时，已打开的模型表单退回原搜索词。输入「终端字体」显示空结果，可清除后继续。[管理员搜索结果](../../docs/screenshots/settings-search-admin.png) · [访客搜索结果](../../docs/screenshots/settings-search-viewer.png)

在「空间与组网」，管理员可搜索并聚焦对端名片、允许派单的成员、来源邀请，以及当前连接可用的撤权、离网和批准回传按钮。组网面板打开时降级为协作者或访客，原搜索词保留，管理控件移除，仍可刷新当前身份可见的状态。

Windows 联验通过两套隔离宿主完成。配对管理员从搜索进入邀请表单，并用对端名片成功发出邀请。打开组网面板后依次降为协作者、访客，同一 Chrome 会话重送先前成功的邀请请求。复用原请求编号和换用新编号均返回 HTTP 403，宿主仅保留原邀请记录。两个宿主在同一台 Windows 电脑上经回环 HTTPS 连接。[组网邀请字段](../../docs/screenshots/settings-network-admin.png) · [降级后的组网面板](../../docs/screenshots/settings-network-demoted.png)

可用已安装的 Chrome、OpenSSL 与工作台桌面依赖复跑。测试创建临时空间及角色，退出时清理。Windows 便携版在仓库根目录运行以下命令。

```powershell
npm.cmd --prefix apps/workbench run build:win
$env:MIRADESK_TEST_EXE = (Resolve-Path 'apps/workbench/release/Daily-0.4.6-win-x64/Daily.exe').Path
node apps/workbench/test/settings-pages.mjs
```

## 按实际工作流程使用

| 想做的事 | 入口与操作 |
| --- | --- |
| 找助手并交办 | 空频道选择「按职责找助手」，按名字或职责查找。选中后直接在私信输入要求，也可返回原频道。频道输入框继续支持 @ 点名和「派任务」。 |
| 从讨论跟到交付 | 在频道发消息，转为事项，指定负责人、优先级和截止日期。从事项派给助手，回传后可在原消息下查看交付。在看板上完成、重开或查看变更记录。 |
| 同时跟几条线 | 消息页可以只看未读、私信、收藏、话题或收件箱。打开右侧话题继续回复，主频道保持原位。还可以编辑或撤回自己发的消息，在频道发单选或多选投票，打开对话资料查看共享文件与链接。转发保留回原消息的入口。 |
| 给助手补充要求 | 任务页选择「排队发送」或「现在插话」。队列可调序、撤回、暂停。Codex 会在同一轮接收补充。其他引擎将补充设为优先跟进，先保留当前轮的交付。决策卡支持点选或填写。需要登录或系统授权时，可转交本人，到外部应用完成后回来确认。交付后可验收、退回或从某稿派生。 |
| 验证实际改动 | 在会话右侧切换文件、变更与交付，查看仓库文件、工作区差异和两个交付版本的逐行对照。可下载单个文件或该稿的 ZIP。 |
| 复用团队规则 | 在助手页管理 Markdown 技能，按助手启用，派单冻结当时的职责、记忆和规则版本。可以回看旧版本并导出。 |
| 准备材料 | 在资料库新建或编辑 Markdown、核对版本差异、恢复旧稿，导入文本或上传图片、音视频等附件，再在消息或派单中引用。图片可预览，音视频可在浏览器支持的编码下播放。单个二进制附件上限 24 MiB。引擎接收文本和附件元数据。 |
| 定时派活 | 在自动化中选择单次、间隔或五字段 Cron。可编辑、暂停、启用、立即带备注执行，或从运行记录打开对应会话。错过的周期合并为一次；Cron 使用页面显示的宿主时区。 |
| 发布与回滚 | 在发布台选择文本或带顶层 index.html 的交付，生成固定访问地址。准备新版、先看冻结预览，再上线；回滚保持原地址，撤回会关闭该发布及其预览。 |
| 指定客户签收 | 在资料库筛选并打开定稿，选择「将定稿交付给客户」并指定成员和期限。也可在发布控制台的版本记录中选「交付此稿给客户」。启用下方 HTTPS 配对，在该稿生成客户配对码。客户打开配对地址后，可按原文行签收或退回。宿主和空间管理员可在版本记录中回看冻结原稿及回执。[隔离空间验收记录](../../docs/acceptance/issue29-client-receipts.md) |
| 设置成员与设备 | 左下角工作空间设置可管理空间说明、访客、协作者、管理员及设备。设备绑定一个空间和一个成员，可单独撤销。助手私信按成员隔离，包括引用的私有资料、派生会话、附件与历史版本。 |

资料归档员可完全离线运行，用确定的格式整理材料。研究助手接本机 Codex CLI，写作助手接 Claude Code CLI，沿用已登录的账号。两者支持各自可用的模型和推理档位。Codex 使用 app-server 只读线程；绑定 Git 仓库后，可按路径查找文件，分段读取本轮启动时已提交的 UTF-8 文本，单文件上限 250 KB。Claude 使用限制工具的文本模式。Kimi 通过 ACP 接入本机 CLI。模型可返回最多 32 个文本文件，宿主负责写入任务 worktree 并提交。以实际生成交付确认账号可用性。

Windows Electron 使用临时空间和离线资料归档员完成了 W-17 合成请求。试跑覆盖搜索无匹配、取消、返回保留原频道草稿、鼠标和回车选中助手、私信收到第 1 稿，以及原派发入口。[工作频道](../../docs/screenshots/workbench-first-assistant.png) · [职责搜索](../../docs/screenshots/workbench-assistant-picker.png) · [私信交付](../../docs/screenshots/workbench-assistant-private-delivery.png)

从仓库根目录运行 `node apps/workbench/test/first-assistant-ui.mjs` 可复跑。默认使用工作台依赖中的 Electron，可设 `DAILY_TEST_ELECTRON` 指定可执行文件，或设 `DAILY_TEST_ASSISTANT_SHOTS` 将截图写入指定的现有目录。

## FDE 问题闭环与企业图谱

1. 在「问题闭环」新建一条客户问题，或从消息的「更多」把原始线索送入指定闭环。也可以把消息排入现有会话。来源引用保留在目的位置，私信投递继续遵循原有可见范围。
2. 用「请助手参与」邀请诊断或取证助手，或直接派发采集卡。将访谈转录、制度文件和台账导入资料库，再在卡片回填时关联。附件解析支持 PDF 文本层与 XLSX。宿主使用本机 `pdftotext` 和 Python 3，按页、行或工作表与单元格标注来源。Windows 会优先使用 PATH 中的 PDF 取文工具，也能读取 Git for Windows 标准安装目录自带的版本。扫描件需要另行提供 OCR 文本。
3. 在右侧编辑诊断、软件或非软件方案、业务基线及待拆事项。选定方案后生成带诊断版本和证据快照的本地事项。事项执行可继续走原有的派单、交付稿和审查流程。
4. 观察期结束后，在闭环录入观察结果、样本数和客户反馈，再由交付人员决定观察、迭代或消项。全部事项完成后，业务决定仍等待交付人员记录。
5. 在「企业图谱」核对待确认提案、编辑企业事实和查看上下游。已确认的图谱可以导出 JSON 或 Markdown。Agent 用 `daily_graph_query`、`daily_graph_process_trace` 和 `daily_graph_glossary` 读取本空间的确认快照。

### 多助手协作群

1. 打开「成员 → 新建协作群」，勾选至少两位助手，指定总控。也能从已添加的助手团建群。受邀同事可以查看这个群的历史、附件和交稿，个人私信不会自动分享。
2. 在群里直接写需求，附上要用的资料。发送后点「分工协作」。单独 @ 一位助手会交给该助手。按公开职责生成的本机建议可修改，确认前不会调用助手。
3. 指定主责，按人勾选获准使用的附件。需要复核时，在第二人下面指定「先等谁交稿」。总控会拿到所有交稿，稿中可能含原文。预算按调用次数计，两位助手加汇总至少三次，重试也占一次。
4. 在原话题看进度和总控回复。点头像旁的「查看原稿」或引文回查。失败可只重试该步骤。取消或撤回授权会阻止后续步骤，已发出的请求无法收回。选用本地归档时只整理材料和摘录标记，分析或写作请使用已配好模型的助手。

[Windows 分工和汇总验收](../../docs/acceptance/windows-team-coordination.md)

### 录音本地转写

在宿主安装 Python 3 和 `faster-whisper`，准备含 `model.bin`、`config.json` 和 `tokenizer.json` 的本地 CTranslate2 模型目录。在 Windows 桌面「工作空间设置 → 本地转写设置」选择本机模型文件夹、可信 Python 解释器和录音语言，点「自检并保存」。自检会加载模型，失败时保留上次设置。也可以从录音的「本地转写」进入设置。已保存的设置仅在本机各空间共用，优先于旧版 `DAILY_WORKBENCH_ASR_MODEL`、`DAILY_WORKBENCH_ASR_PYTHON`、`DAILY_WORKBENCH_ASR_LANGUAGE` 环境变量。

从私信或频道的「补充转录」启动本机识别，取消会停止本次识别。完成后关闭原件，点原话题中的「用转录继续核对」，确认本轮转录和接收助手。使用外部模型的助手可能将授权文本发给其提供方。FDE 采集卡仅可绑定共享录音的已转录版本；后续修订转录不会改写已绑定的片段。

在资料库上传并打开 WAV 或 MP3，选择「本地转写 → 开始转写」。宿主在 CPU 上识别，将带起止时间的分段存回同一资料。邀请审查时选择该录音的新版本，负责人可以从定案引文跳到原件的分段起点。录音上传上限为 24 MiB，单次转写最多一小时，宿主一次处理一段录音。保留手动转录入口供校对。[#23 实测与复跑](../../docs/acceptance/issue23-local-interview-transcription.md)

### 工单诊断 Provider

在宿主机器启动加载了指令模型的 `llama-server`。例如使用以下命令将自己的 GGUF 模型命名为 `daily-review`。

```powershell
llama-server -m "C:\models\review.gguf" -a daily-review --host 127.0.0.1 --port 8080 -c 4096
```

在工单评论里点名审查助手，选择本轮授权材料，将「诊断方式」切换到「本机 llama.cpp」。填入服务加载的模型标识、温度和本次审查的 token 总额后确认邀请。宿主默认访问 `http://127.0.0.1:8080`，其他本机端口可在启动 Daily 前通过 `DAILY_DIAGNOSIS_URL` 指定。已验证 llama.cpp b13099。

预算按模型模板渲染后的输入和模型输出累计。输入占满剩余额度时，Daily 在推理前暂停；生成达到额度时，Daily 保留用量并暂停交稿。重试继续使用本次邀请的余额。若推理已经发出但服务断开，宿主保留预留额度，避免重复支出。工单「协助审查」可核对配置、输入输出计数和停止原因。负责人仍需核对引文与诊断结论后定案。

从仓库根目录复跑 Windows 工单验收时，先启动上述服务，再运行以下命令。测试用临时空间创建 I-01 合成访谈与 W-17 表格，核对两轮回复、预算停止和重试。

```powershell
npm.cmd --prefix apps/workbench run build:win
$env:MIRADESK_TEST_EXE = (Resolve-Path 'apps/workbench/release/Daily-0.4.6-win-x64/Daily.exe').Path
$env:DAILY_TEST_DIAGNOSIS_MODEL = 'daily-review'
node apps/workbench/test/desktop-pages.mjs
```

## 工单复核写入审批

在原话题打开关联事项。邀请本地审查助手并授权有转录的访谈和 XLSX 台账。台账第一行需包含「工单」「提交」「首次人工响应」「时限（分钟）」，同一工单须唯一。审查交付后，在「协助审查 → 申请本机写入」填入工单编号并选台账。事项负责人或代为确认的委派人可核对待审批卡上的提交时间、首次响应时间、时限、工作表和单元格，然后批准或取消。

宿主将批准后的复核写入数据目录的 `approved-review-writes/<写入编号>.json`。重启后可以从原话题继续处理同一编号。写入成功时，宿主一次性登记一份 Evidence 并在同一原话题回复回执。出现「写入失败」时，卡片显示错误码和原因。确认未写入时可重试，结果待确认时可核对已有回执。卡片保留处理人、状态和时间。

`POST /api/command` 的写入作业沿用事项权限和 `requestId`。每个命令返回 `id`，即写入编号。

| `op` | `params` |
| --- | --- |
| `item.requestReviewWrite` | `{ space, id: itemId, reviewId, doc: workbookDocId, ticket: "W-17" }` |
| `item.approveReviewWrite` | `{ space, id: itemId, write: writeId }` |
| `item.cancelReviewWrite` | `{ space, id: itemId, write: writeId }` |
| `item.retryReviewWrite` | `{ space, id: itemId, write: writeId }` |

从 `GET /api/state` 的 `spaces[].items[].reviewWrites[]` 读取 `status`、`history`、`source`、`result`、`error`、`evidence` 与 `receipt`。W-17 验收输入的台账第 2 行记录 09:00 提交、09:12 首次人工响应、时限 30 分钟。Evidence 内容由 `GET /files/<evidence>` 读取，`receipt` 指向原话题的回复消息。当前写入工具面向宿主管理的本地台账。

Windows 桌面验收使用隔离宿主和合成台账。脚本依次验证待审批时重启、文件落盘后回传前中断、重复批准、取消再重启、写入失败和冲突文件。复跑需要 Python 3 并已安装工作台桌面依赖。可设置 `MIRADESK_TEST_SCREENSHOTS` 保存截图。[待审批](../../docs/screenshots/review-write-awaiting.png) · [恢复后的 Evidence 和回执](../../docs/screenshots/review-write-recovered.png)

```powershell
npm.cmd --prefix apps/workbench run build:win
$env:MIRADESK_TEST_EXE = (Resolve-Path 'apps/workbench/release/Daily-0.4.6-win-x64/Daily.exe').Path
node apps/workbench/test/review-write-ui.mjs
```

## 本机对话导入

打开会话侧栏的「扫描并导入本机对话」，选中 Claude Code 或 Codex 的项目与会话，再导入当前空间。在会话详情中可查看首句摘要和近期对话预览，或通过事项的「关联会话」把它加入闭环。导入会话按原项目目录分组，续聊时在 Daily 的独立工作目录中携带脱敏摘要和近期片段运行。发送续聊仍需有效邀请码和对应引擎的可用账号。

宿主只读扫描 `~/.claude/projects` 与 `~/.codex/sessions`。使用独立目录时可设置 `DAILY_WORKBENCH_CLAUDE_SESSIONS_ROOT` 或 `DAILY_WORKBENCH_CODEX_SESSIONS_ROOT`。默认按对话记录的最近活跃时间筛选 30 天，跳过符号链接和超过 8 MiB 的文件。设置中的本机引擎状态依据安装位置和配置标记，账号是否可用以实际执行为准。

## 数据与协议

宿主默认使用 `~/.daily-workbench` 和回环端口 `43821`。可用 `DAILY_WORKBENCH_DATA` 和 `DAILY_WORKBENCH_PORT` 自定义，默认直接使用新的工作台目录。如需继续使用已有工作台目录，请先关闭旧宿主、备份数据，再显式指定目录。宿主优先读取 `DAILY_WORKBENCH_*`，旧 `MIRADESK_*` 变量作为回退。状态保存在 `workspace.json`，宿主串行更新并原子替换文件。附件按内容摘要保存在 `blobs/`，宿主管理的仓库位于 `repositories/`，会话 worktree 位于 `sessions/`。关闭宿主后备份整个目录即可一并保留附件和 Git 历史。

空间可绑定本机 Git 仓库的已提交快照。新任务在独立 worktree 工作，结果由用户决定如何合回原仓库。恢复交付会新增一稿，旧稿继续可查。宿主意外退出后，原来运行中的会话转为暂停，可根据已记录的输入继续执行。已中断的模型输出流不会精确续接。

- `GET /api/state` 返回当前身份可见的空间和个人消息偏好，`GET /api/events` 用 SSE 通知版本更新。
- `POST /api/command` 接受 `op`、`params` 与 `requestId`。空间操作带上 `params.space`。相同请求编号和参数可安全重试，保留最近 4,000 个编号。
- `GET /api/loops?space=…` 查询问题闭环，可附加 `id` 查看单条。宿主命令提供 `loop.create`、`loop.update`、`loop.delete`、`loop.stage`、`loop.cardAdd`、`loop.cardRespond`、`loop.evidenceAdd`、`loop.diagnosisUpdate`、`loop.generateIssues`、`loop.verify` 和 `loop.startSession`。
- `GET /api/graph?space=…` 查询确认节点与关系，`/api/graph/trace` 按节点追溯上下游，`/api/graph/export` 提供 `json` 或 `markdown` 导出。图谱写入通过 `graph.nodeSave`、`graph.edgeSave`、`graph.propose`、`graph.confirm` 和 `graph.reject`。
- `message.toLoop` 和 `message.toSession` 接受来源 `channel`、消息 `id`、目的 `to`，保留来源引用。
- `POST /api/upload` 上传附件，`/media/<资料ID>` 支持范围读取，`/files/`、`/bundles/` 可下载文本及 Git 交付包。
- `/p/<发布ID>/` 为当前版本，`/pv/<发布ID>/<版本号>/` 为版本预览。本机和授权设备可访问。静态页面允许 HTML 和 CSS，脚本禁用。
- 执行 `node cli.mjs help` 查看命令，便携版包含 `daily-cli.cmd`。例如 `daily-cli.cmd spaces` 列出空间，`daily-cli.cmd watch` 监听更新。`cmd` 支持 JSON 或 `@参数文件.json`。

## 邀请码与有效期

在「工作空间设置 → 邀请码与有效期」查看或兑换。宿主使用随应用分发的 Ed25519 公钥离线验签，通过 `GET /api/license` 返回授权状态，`POST /api/license/activate` 接受本机提交的 `{ "code": "DAILY-…" }`。到期后暂停正在执行的 Agent，冻结待运行队列与自动化触发。会话记录、资料和交付仍可查阅、下载和导出。续期后，队列及定时触发恢复，已暂停的会话可手动继续。

在发码机运行下列命令。PEM 私钥应由发行方保管，客户端安装包只携带 `license-public-key.pem`。

```bash
node tools/issue-invite.mjs --private-key /path/to/issuer.pem --plan monthly-1m --days 30
node tools/issue-invite.mjs --private-key /path/to/issuer.pem --plan bimonthly-2m --tier team --days 60
node tools/issue-invite.mjs --private-key /path/to/issuer.pem --plan fixed-term --expires-at 2027-01-31T23:59:59Z --not-after 2027-01-15T23:59:59Z
```

时长码从兑换时刻与当前到期时间中的较晚者开始累计，30 天为 30 个 24 小时。固定期限码按签名指定的到期时间生效，必须延长现有授权。`--not-after` 仅限制码的兑换时间。每个码在同一宿主数据目录只能兑换一次。

授权状态与完整性校验分别保存在 `license.json` 和 `.license-integrity`，两者应随完整数据目录备份。离线校验的防重放和时钟检测以本地记录为基础。跨设备重复兑换、完整目录回滚及操作系统管理员修改客户端需要在线核销或平台信任机制才能约束。模型用量仍由用户自己的 API Plan 或本机 CLI 订阅承担。

## 手机浏览器接入

默认仅监听本机回环。局域网接入需配置手机信任、SAN 含具体局域网 IP 的 TLS 证书。启动宿主前在 PowerShell 中设置以下变量，按自己的网络替换示例的地址、证书与端口。

~~~powershell
$env:DAILY_WORKBENCH_LAN_IP = '192.168.1.50'
$env:DAILY_WORKBENCH_TLS_CERT = 'C:\certs\desk.crt'
$env:DAILY_WORKBENCH_TLS_KEY = 'C:\certs\desk.key'
$env:DAILY_WORKBENCH_LAN_PORT = '43822'
node host.mjs
~~~

在本机「工作空间设置 → 配对与设备」选择身份并生成配对码，或执行 `node cli.mjs pair <空间ID> <成员ID> <设备名>`。手机打开返回的网址并输入配对码。码有效三分钟，签发新码会替换前一个。设备凭证有效 24 小时，重启宿主或撤销设备后需重新配对。角色变更在后续请求生效。仅宿主电脑能选取本地仓库、管理成员和签发设备授权。


## 其他工作台入口

- **跨空间**　在「工作空间设置 → 跨空间连接」选择同一宿主上的两个公共频道。频道消息的「更多 → 分享到其他空间」会让操作者选定接收方；接收方用「跨空间回复」把回复送回原话题。只分享当时的正文。解除连接立即停止新的往返。
- **在工单审查中使用 MCP**　在本机的「工作空间设置 → MCP 工具目录」添加服务，点「浏览工具 → 配置审查工具」，选择审查助手并填写每次调用要发给服务的 JSON 参数。在工单评论里 @ 该助手，勾选 I-01 访谈、W-17 表格等本轮所需材料，并从「本次审查调用的 MCP 工具」选择工具。宿主发送配置的参数，将返回文本交给审查助手；在该工单「协助审查」里展开工具回执即可核对。回到工具目录点「停用审查工具」后，后续审查可只用授权材料继续，之前的回执仍可查阅。
- **MCP 工具目录**　在工作空间设置或空间技能中打开。三个内置工具通过本地 stdio 完成 MCP 握手、枚举和调用，可独立试用或绑定助手。绑定后对新任务引用材料的前 10 万字进行处理。本机还可配置外部 Streamable HTTP 服务，查看其声明为只读的工具和参数格式，确认参数后调用。外部服务支持 HTTPS 和本机回环 HTTP，目前支持无需认证的端点；返回内容按文本显示，不会作为网页或指令执行。[MCP 传输协议](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports)
- **原生引擎**　Codex 支持运行中追加要求；其余引擎保留当前轮，优先跟进。Kimi 支持 ACP 的会话、选模、退出和权限请求。自动识别 PATH 中的 `kimi` 或 `DAILY_WORKBENCH_KIMI_BIN` 指定的可执行文件/JS 入口。云端推理需要自己的有效 Kimi 登录或模型配置。[Kimi ACP](https://www.kimi.com/code/docs/en/kimi-code-cli/reference/kimi-acp)
- **模型登录与代理**　助手运行时，Daily 按所选 CLI 传入登录配置。Claude 支持 `ANTHROPIC_BASE_URL` 配合 `ANTHROPIC_API_KEY` 或 `ANTHROPIC_AUTH_TOKEN` 接入兼容服务，包括 DeepSeek。Codex 使用 `CODEX_HOME`、`CODEX_API_KEY` 或 `OPENAI_API_KEY` 等配置。Kimi 支持本机配置、`KIMI_API_KEY` 和 `MOONSHOT_API_KEY`。各引擎可使用系统代理与自定义 CA。使用自定义名称的环境变量时请改用对应 CLI 支持的配置方式。[完整变量清单](provider-env.mjs)
- **私信与原生审稿**　每个成员拥有自己的助手私信。0.2 的共用私信在首次升级时归本机所有者，旧转发和附件会沿引用关系收紧可见范围。Windows 桌面打开普通文本资料，选择系统记事本审稿，保存后在桌面查看逐行差异、确认新稿。宿主操作系统管理员仍控制磁盘。
- **Android 伴侣**　目录内保留 Android 伴侣源码及 `android/build.ps1` 本地构建脚本。应用通过 HTTPS 配对连接宿主。
- **用量与费用**　在工作空间设置中查看可见任务的轮次、引擎和 token，按日期和模型筛选或导出 CSV。本机可为模型设置每百万输入/输出费率。历史轮次保留当时的定价。缺失用量或费率会标出；此表不扣款，也不等同于模型厂商账单。

## 独立静态发布与可选付费访问

宿主启动前设置 `DAILY_WORKBENCH_SITE_PORT`（例如 43824），会新增一个单独的回环 HTTP 监听器。只有发布详情中由本机所有者明确点过「开放此版到独立站点」的公共资料，才可从该端口的 `/p/<发布ID>/` 读取。私信资料、历史预览、配对和工作台 API 均不通过此入口。更新、回滚及撤回会关闭此前对外开放的版本。

对公网提供服务时，需要自己的 HTTPS 反向代理和域名。将代理指向**独立站点端口**，配置 `DAILY_WORKBENCH_SITE_ORIGIN=https://你的域名`。本次交付未部署公开域名。

如需对某版收费，在服务器进程环境配置 `DAILY_WORKBENCH_STRIPE_SECRET`，并在开放版本时填写自己 Stripe 账户的一次性 Price ID。留空为免费访问。访客主动前往 Stripe 查看价格并结账，宿主根据 Stripe 服务端订单状态、价格、版本、浏览器凭证及退款情况放行该版。浏览器凭证最多 30 天，撤销或更换当前版会停止访问；付款缓存最长 30 秒。验证采用本地支付提供方夹具，未创建真实订单。暂不支持跨设备恢复购买、订阅或会员管理。[Stripe Checkout](https://docs.stripe.com/api/checkout/sessions/create)
