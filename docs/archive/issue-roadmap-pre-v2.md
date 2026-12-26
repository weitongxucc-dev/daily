> 历史快照，旧优先级与默认入口已停用。见[现行路线图](issue-roadmap.md)。

# Daily 实现 Issue 清单

## 使用规则

本文档是当前实现任务的本地索引。[产品蓝图 v1](product-blueprint-v1.md)定义当前统一工作台的产品定位与分期，[PRD](../consulting-problem-delivery-prd.md)定义 FDE 场景目标与验收，`docs/product-boundary.md` 定义 Daily 与 Plane、Multica 的关系，GitHub Issue 是执行状态和协作入口。编号与 GitHub Issue 一一对应，状态变更需要同步更新两处。

状态只使用四种值：`已完成`、`进行中`、`待开始`、`搁置`。实现任务完成后补充验证命令和提交引用，再更新状态。

## 当前主线：Daily 统一工作台（`apps/workbench/` · 本轮 Windows 优先）

| 编号 | 优先级 | 状态 | 任务 | 完成条件与进展 |
| --- | --- | --- | --- | --- |
| [DAILY-019](https://github.com/weitongxucc-dev/daily/issues/19) | P0 | 已完成 | 统一 Daily Mac 优先多 Bot 工作台底座与 Wave 1–2 核心能力合入 `main` | 已完成 T1–T5（`b34d030`、`1d10b10`、`c070631`、`c7d1bab`、`0b9f404`、`a9a8509`）并合入 `main`（`a12cd1b`）：覆盖统一桌面壳与 macOS 锁修复、Ed25519 时效邀请码门禁、本机 Agent/外部对话扫描、默认 FDE 4-Bot 与问题闭环、6 类企业流程图谱 + 内置只读 MCP、消息微交互及 macOS Turn Island。验证：`npm run test:workbench` 71/71 通过，根级 `npm test`、`npm run typecheck`、`npm run build:desktop` 全绿，宿主活体接口冒烟通过。 |
| [DAILY-020](https://github.com/weitongxucc-dev/daily/issues/20) | P0 | 进行中 | macOS Electron 实机验收与主界面 / Turn Island 体验打磨 | 在 `apps/workbench` 安装 Electron 二进制并实机拉起主窗口与 Turn Island，逐屏验收 `hiddenInset` 外观、悬浮白卡排版、FDE 问题闭环双浮板、企业流程图谱、话题与悬停胶囊、Turn Island 悬停/穿透/文件拖拽，以及用本地测试码跑通真实 Claude/Codex 会话；修复全部实机 GUI 缺陷。 |
| [DAILY-021](https://github.com/weitongxucc-dev/daily/issues/21) | P0 | 待开始 | macOS 应用打包（`.app` / `.dmg`）、生产发码公私钥替换与签名公证 | 新增 `apps/workbench` 的 `build:mac` 脚本与图标/Bundle 配置；生成正式 Ed25519 私钥（离线保管，严禁入库）并替换开发占位 `license-public-key.pem`；配置 Apple Developer 签名与 Notarization 公证，在干净 macOS 环境验证安装与首次激活。 |
| [DAILY-022](https://github.com/weitongxucc-dev/daily/issues/22) | P1 | 待开始 | 时效激活码商业化运营闭环（发码台账、续期引导与到期体验） | 增强 `apps/workbench/tools/issue-invite.mjs` 支持批量发码与本地脱敏台账；实机打磨到期前 3 天温和提醒、顺延续期与到期只读导出体验；评估可选吊销策略或在线核验边界。 |
| [DAILY-023](https://github.com/weitongxucc-dev/daily/issues/23) | P1 | 进行中 | FDE 现场采集连接器增强（录音本地转写 ASR 与企业只读 MCP 模板） | 支持访谈录音导入并转为带时间戳原文（本地 ASR 或可配置 Provider，保留原始音频与分段锚点）；提供常用企业只读业务 MCP 快速模板（飞书/钉钉文档、只读数据库、工单/ERP）并接入采集卡与图谱提案。 访谈本地转写已合入 #47。企业只读模板及其采集卡、图谱链路待验收。 |
| [DAILY-024](https://github.com/weitongxucc-dev/daily/issues/24) | P2 | 待开始 | 多设备与团队可选云同步（衔接 `DAILY-017` 云端设计） | 保持本地优先与断网可读导出，按企业空间增量同步问题闭环、企业流程图谱、话题与产物索引；凭据与私钥始终留存本地 `safeStorage` 永不上云；验证跨设备查看同一证据。 |
| [DAILY-052](https://github.com/weitongxucc-dev/daily/issues/52) | P0 | 已完成 | 查看助手交付与转为正式事项 | Windows Electron 已验证从原话题、会话和事项列表阅读交付，正式事项保持为零。显式转换后可返回来源话题、助手会话与转换时的稿次，重复转换复用同一编号。回归见 [explicit-item-tracking-ui.mjs](../apps/workbench/test/explicit-item-tracking-ui.mjs)，入口实现见 `c6d92e3`。 |

### 正式工作台验收排期（12 月 12 日）

本轮 Windows 0.4.4 由 [PR #60](https://github.com/weitongxucc-dev/daily/pull/60) 集成。日常交办和客户交付各从正式桌面独立验收。日常交办只需选助手、发资料、阅读交付和继续追问；整段操作可以保持零个正式事项。

| 顺序 | Issue | 交付与验收 |
| --- | --- | --- |
| 已完成 · 日常交办 | [#54](https://github.com/weitongxucc-dev/daily/issues/54) | Windows Daily 0.4.2 的私信和频道 @助手分别只附两份原件。四轮真实模型回复验证了录音 00:03、工作表 B2/C2 定位，收回表格后续问说明缺少取证依据。期间正式事项数为零。[模型回执、截图及复跑方法](acceptance/issue54-chat-originals.md) |
| 已完成 · 正式台交付 | #5、#6 | 单助手和双助手各从一张 I-01/W-17 工单完成研究、审批恢复、定案和签收。受控文件写入一次；配对客户签收 v2 后仍可从原话题区分签收版本与内部 v3。[实机记录和截图](acceptance/issue05-06-official-workbench.md) |
| 暂缓 · Mac 实机 | #20、PR #49 | 在许鑫的 MacBook Air 点红灯关主窗，从岛回到原会话，再验证焦点、穿透、拖入、真实模型及其余清单。macOS 宿主联通与 Windows 岛路由已有独立记录。 |
| 正式台已复验 | #33、#34 | Windows 设置页实测及真实 HTTPS 身份切换；资料库同项目多会话、筛选零结果、v2 定稿、v3 新稿及来源归档重开。另用配对浏览器验证管理员定稿、降权后公开计数与来源、403。 |
| Windows 正式包 | #2、#3、#11 | 核对空白空间、进程重启和原话题恢复。模型失败后手动恢复，核对实际模型、用量与引文。分别验收日常交办与带签收的顾问交付。[首用回执](acceptance/issue03-windows-first-use.md) · [双路径回执](acceptance/issue11-windows-workbench-journeys.md) |
| 近期试点 | #18、#10 | 新顾问独立交办并完成一次交付，记录采纳、改稿及卡住位置。签收后按基线和观察期登记实际效果、验收人与遗留项。核对跨客户资料隔离。 |
| 现场采集 | #7、#8、#23 | #7 管 MCP 授权、调用、故障与停用，#8 管资料接入、可读范围与引用，#23 用一个企业只读源连接采集卡和图谱。 |
| 由交付形态触发 | #4、#9、#12、#28、#35 | 试点需要结构化跟踪时补自定义事项。按客户实际接收的格式验收导出；软件交付验收 GitHub 和运行页面；持续改版的小应用验收稳定的版本引用。 |
| 发行节点 | #21、#22 | 分发 Mac 安装包前验签名、公证和干净机安装；收费试点前验续期、到期只读与导出。 |
| 可选同步 · P2 | #17、#24 | #17 定义本地权威、选择同步的数据和冲突边界；#24 在实际同步需求明确后实现。跨宿主派活沿用 #32。 |

复跑入口：[设置全流程](../apps/workbench/test/settings-pages.mjs) · [资料库版本与来源](../apps/workbench/test/file-desk-ui.mjs) · [配对身份的资料库权限](../apps/workbench/test/library-paired-viewer.mjs)。

### 空间与组网

| Issue | 优先级 | 状态 | 试点交付 |
| --- | --- | --- | --- |
| [#32 跨宿主委派、授权与回传](https://github.com/weitongxucc-dev/daily/issues/32) | P1 | 已完成 | 同一张 I-01 / W-17 工单断线重发只开工一次，待审离网后重连保持原 Run，执行前撤权为零次开工，批准后撤销回传为零条送达。[两端记录](acceptance/mac-field-network-receipt.md) [五项验收](https://github.com/weitongxucc-dev/daily/issues/32#issuecomment-7619041371) |

2026-12-11，Windows 与 MacBook Air 使用两个独立的 Daily 数据目录和 HTTPS 宿主，访谈 I-01 与工作簿 W-17 在受托端建档。第一次在 Mac 宿主停止时对同一话题重复派单，恢复后核对一次，批准前再次重启 Mac 宿主。原话题只收到一条汇总「W-17 首次人工响应 12 分钟，时限 30 分钟。证据 I-01、W-17」。另一名项目成员看不到这条记录。

| 情形 | 可核对的委派与回执 |
| --- | --- |
| 正常送达 | 委派 `d2974158-6365-455e-8ecb-3ee61daa58b4`，Mac Run `fd8ccab9-1b99-4011-a487-75c174b76d20`，原消息 `6684e923-7fc7-44c7-b744-9e5ae5d34050`，回传 `27dd65cd-847b-4cee-951a-9b5929e2c373` |
| 接收端离线时撤销执行 | 委派 `434a1250-79b1-4e67-bb4c-9ed3d9c6dbb0`，Mac 重连后检查到 0 条 Run |
| 执行完成后撤销回传 | 委派 `7d8c9d4a-9428-4765-af6f-61ab0bf03117`，Windows 离线时 Mac 批准后撤权，Windows 恢复后原话题 0 条回传 |

复验入口见[双机验收脚本](../apps/workbench/test/network-field.mjs)。两端通过同步标记安排本轮测试的停机与重启，实际委派、授权检查和回执均经 Daily 的跨宿主协议传送。当前试点执行器为核对首次响应的本地只读助手。

另用 Windows 上两个独立的 Electron 客户端核对桌面入口。在发起方原消息点「跨宿主派单」，在受托方的「工作空间设置 → 空间与组网」批准回传，核对回复关联原消息，再撤销执行授权，发起方随后读到执行已禁用。上表的跨机记录来自 Windows 与 macOS 两台宿主。

双机试点后的独立复核发现，对端离网后，本端待审稿仍可能显示批准按钮。修订后，总览和设置搜索均按当前授权提供操作，宿主拒绝已知离网或撤权后的审批。离网确认仅统计未完成委派；新邀请表单可分别勾选执行与回传。Windows 双宿主 Electron 验证了这些交互，回环 HTTPS 配对客户端验证了管理员降级后原请求被拒绝。[双宿主桌面回归](../apps/workbench/test/space-network-ui.mjs) · [组网设置与身份回归](../apps/workbench/test/settings-pages.mjs)

#16 先定义委派的来源、执行与回传空间。#32 在此基础上接通第二台宿主。#24 可以独立推进数据同步。现有设备配对面向同一宿主，公共频道桥接从同一宿主的空间集合取数，见 [bridges.mjs](../apps/workbench/bridges.mjs)。

### 二级入口复核后的开发安排

| Issue | 优先级 | 状态 | 完成条件 |
| --- | --- | --- | --- |
| [#33 设置搜索到字段](https://github.com/weitongxucc-dev/daily/issues/33) | P1 | 桌面验收通过 | Windows 上按字号、模型和组网字段定位。管理员在组网页降为协作者、访客后保留搜索词，原会话重送旧邀请和新编号请求均返回 403。[降级后的组网页](screenshots/settings-network-demoted.png) |
| [#34 从资料库找回可交付版本](https://github.com/weitongxucc-dev/daily/issues/34) | P1 | 桌面验收通过 | 按工作区、来源会话、定稿状态找到 v2，归档来源后仍可回查。与 #29 联验时从命中稿直接交付，回执的文档 ID 与来源稿次均与该定稿一致。[联验记录](acceptance/issue29-client-receipts.md) |
| [#35 现场小应用的草稿与发布版](https://github.com/weitongxucc-dev/daily/issues/35) | P2 | 待开始 | 在原对话引用已发布版本，另起新草稿交助手修改；修改与撤回后能核对旧交付版本和受众。复用 #27/#28 已有的预览与现场观察。 |

[#11 的三处 Windows 回归中断](https://github.com/weitongxucc-dev/daily/issues/11#issuecomment-7551597327)已在功能分支修复。市场、运营和平台三条 Electron 脚本均从隔离空间跑到最后一步，另已复跑八页及窄屏检查。[消息操作实测](screenshots/message-actions.png)。目标 Mac、失败后跨进程恢复等仍由 #11/#20 跟踪。#33 可随桌面体验推进，#34 进入客户验收链，#35 待出现首个要持续改版的小应用后启动。模型实跑、规则同步、恢复通知、插件导入、工作区导入、PDF 实物和助手受众的验收分别已补入 #2、#4、#6、#7、#10、#12、#31。各入口实际走到的步骤见[二级入口复核](mira-daily-capability-matrix.md#二级入口复核)。

### 从原话题到现场验收

八页和 61 条技巧的入口见[逐项对照表](mira-daily-capability-matrix.md)。对照 Mira 0.0.883 的会话和资料页，可以看到三种不同的阅读任务：扫列表找人、读助手结论、打开交付物核对原文。Daily 把这三步接到同一个现场问题上，分别用以下验收条件跟踪。

| Issue | 优先级 | 状态 | 可由用户验证的行为 |
| --- | --- | --- | --- |
| [#25 中文排版与密度](https://github.com/weitongxucc-dev/daily/issues/25) | P0 | 已完成 | Windows 已复测八个页面。消息名称、摘要、时间分级；助手回复在默认字号为 16px/28px，放大至 125% 为 20px/35px。窄屏验证标题层级和正文溢出。[消息](screenshots/workbench-chat-typography.png) · [助手回复](screenshots/workbench-agent-turn.png)。macOS 留在 #20 实机核对。 |
| [#26 原话题进度与答复](https://github.com/weitongxucc-dev/daily/issues/26) | P0 | 已完成 | 多位助手收到同一条派活后，在原话题问进度能逐位得到宿主记录。读者能读结论、展开实际动作、打开对应稿次。 |
| [#27 网页稿现场观察](https://github.com/weitongxucc-dev/daily/issues/27) | P0 | 已完成 | 顾问在指定静态网页稿上分别记录预期和实测，将支持、反证或局限带回对应问题；后续改稿仍可复核原观察。 |
| [#28 验收运行中的网页](https://github.com/weitongxucc-dev/daily/issues/28) | P1 | 待开始 | 在 #27 的稿次和来源基础上，区分正在运行的服务与静态稿，验证可访问性、服务停止及重新连接后的行为。 |
| [#29 客户签收指定稿次](https://github.com/weitongxucc-dev/daily/issues/29) | P1 | 已完成 | 内部写入 v3 后，Mac 具名测试客户签收同一工单定稿 v2 的 W-17 原文。Windows 回查文档、收件人、阅读和签收时间与第 3 行引文。[跨机签收](acceptance/mac-field-network-receipt.md) · [退回及撤销回归](acceptance/issue29-client-receipts.md) [三项验收](https://github.com/weitongxucc-dev/daily/issues/29#issuecomment-7619040839) |

#25、#26、#27 已合入主线。真实模型的现场诊断见 #16 的整单验收记录。macOS 的系统字体、窗口行为和发行签名分别由 #20、#21 验收。#27 的内部观察和 #29 的客户签收各自保留独立记录。

| Issue | 优先级 | 状态 | 成员页验收 |
| --- | --- | --- | --- |
| [#31 助手档案、现场权限与动态](https://github.com/weitongxucc-dev/daily/issues/31) | P0 | 已完成 | 管理员保存模型、经验和现场权限，成员从可见工作回原会话。收回采集卡或图谱提案权限后，宿主在写入前重查。配置记录可核对修改者、版本和授权变化。 |

从 Windows 便携包的「成员」可复跑[助手设置](screenshots/assistant-settings.png)和[配置变更记录](screenshots/assistant-activity.png)。目前「学到的」由管理员确认并写入；按助手控制可委派对象与回传来源属于 [#16](https://github.com/weitongxucc-dev/daily/issues/16) 的协同验收。后台提醒预算和独立收件箱仍待设计。

## 核心包与早期桌面原型任务索引（`packages/` & `apps/desktop/`）

> 以下任务维护 `packages/contracts`、`packages/runtime`、`packages/connectors` 与早期 `apps/desktop/` 原型；其中已合并至统一工作台路线或在 `main` 上达标的项已同步更新状态。

### P0 核心闭环与安全/领域基座

| 编号 | 状态 | 任务 | 完成条件与当前衔接 |
| --- | --- | --- | --- |
| [DAILY-001](https://github.com/weitongxucc-dev/daily/issues/1) | 已完成 | 隔离 Plane 兼容代码 | Daily 核心 contracts、runtime、preload 和默认 Renderer 不依赖 Plane。无 Plane 配置时核心测试和桌面启动均通过。 |
| [DAILY-002](https://github.com/weitongxucc-dev/daily/issues/2) | 已完成 | 接入真实 Agent Provider | Windows 正式包从原话题修正模型并恢复，服务与桌面回执一致。Claude、Codex、Kimi 各自仅获得所需的凭据配置。[同包复验](acceptance/issue11-windows-workbench-journeys.md#总控同包复验) |
| [DAILY-003](https://github.com/weitongxucc-dev/daily/issues/3) | 已完成 | 以本地 Workspace 数据替代演示数据 | Windows 空白空间、切换、完整重启及读取失败恢复均已从正式桌面复验。[同包复验](acceptance/issue11-windows-workbench-journeys.md#总控同包复验) |
| [DAILY-004](https://github.com/weitongxucc-dev/daily/issues/4) | 进行中 | 完善 Issue 生命周期和自定义类型 | `packages/runtime` 已落地状态校验、自定义字段、父 Issue 约束与回归测试；完整字段/关系交互视图待补齐。 |
| [DAILY-005](https://github.com/weitongxucc-dev/daily/issues/5) | 已完成 | 完成研究到交付的上下文传递 | 正式工作台从已定案的研究生成方案和交付稿。重启后保留来源工单、证据和签收版本。[总控实测](https://github.com/weitongxucc-dev/daily/issues/5#issuecomment-7622091760) |
| [DAILY-006](https://github.com/weitongxucc-dev/daily/issues/6) | 已完成 | 落实审批、取消和失败恢复 | Windows 正式工作台在等待批准、落盘后回执前两个时点中断。单助手和双助手分别验证恢复、取消、失败重试与结果核对。[总控实测](https://github.com/weitongxucc-dev/daily/issues/6#issuecomment-7622103101) |
| [DAILY-013](https://github.com/weitongxucc-dev/daily/issues/13) | 已完成 | 修复待审批执行脱敏、ConnectorCall 持久化与显式拒绝审批流 | 已在 `12ebccb` 落地 `redaction.ts`、`connector-call-store.ts`、`rejectApproval` 与 `coordinator.security.test.ts`，并将全部连接器与审批测试纳入根级 `npm test`（32/32 通过）。 |
| [DAILY-014](https://github.com/weitongxucc-dev/daily/issues/14) | 已完成 | 补齐 PRD 一级领域对象（Engagement / Problem / Hypothesis / Decision / SolutionSpace）与存储层 | 已在 `12ebccb` 落地 `packages/contracts/src/engagement.ts`、`packages/runtime/src/engagement-domain.ts`、`engagement-domain-store.ts` 及 `engagement-domain.test.ts`，强制三层完成态隔离与反证保留（`npm test` 通过）。 |
| [DAILY-015](https://github.com/weitongxucc-dev/daily/issues/15) | 已完成 | 重构桌面端 UI 对齐 v5/v4 浅色工作台并清除假控件与样式缺陷 | `12ebccb` 已完成 `apps/desktop/src/renderer/` 模块化拆分并清除假控件，通过 `npm run typecheck` 与 `npm run build:desktop`；主桌面 UI 已演进至 `apps/workbench/`，实机打磨转入 `DAILY-020`。 |

### P1 连接器、运营体系与交付能力

| 编号 | 状态 | 任务 | 完成条件与当前衔接 |
| --- | --- | --- | --- |
| [DAILY-007](https://github.com/weitongxucc-dev/daily/issues/7) | 进行中 | MCP Connector Gateway | `packages/connectors` 已实现 `McpConnectorRegistry`，`apps/workbench` 已实现外部只读 MCP HTTP/SSE 调用与企业流程图谱内置 stdio MCP；待完成桌面配置体验实机验收。 |
| [DAILY-008](https://github.com/weitongxucc-dev/daily/issues/8) | 待开始 | 研究资料连接器 | `apps/workbench` 已补齐 PDF/XLSX 原文取证；访谈录音转写与更多企业知识库输入由 `DAILY-023` 承接推进。 |
| [DAILY-009](https://github.com/weitongxucc-dev/daily/issues/9) | 进行中 | 软件开发交付连接器 | 已补齐 GitHub 写入 Transport（分支、PR、CI Checks）与 Artifact/Verification Store，待补齐真实端到端 UI 验收。 |
| [DAILY-010](https://github.com/weitongxucc-dev/daily/issues/10) | 进行中 | 多项目与桌面工作区管理 | `apps/desktop` 已支持 Project 切换与持久化；`apps/workbench` 已支持多空间隔离与并行问题闭环，待补跨项目迁移验收。 |
| [DAILY-011](https://github.com/weitongxucc-dev/daily/issues/11) | 已完成 | 桌面真实验收和回归套件 | Windows 正式包保存双路径回执，含无 Plane 的两稿私信、恢复后一次写入、测试客户签收固定 v2。[同包复验](acceptance/issue11-windows-workbench-journeys.md#总控同包复验) |
| [DAILY-012](https://github.com/weitongxucc-dev/daily/issues/12) | 进行中 | 交付物扩展 | 工作台功能分支已有 Word 文档、Excel 表格导出和稿次批注。可复跑 `office-export.test.mjs`；PDF、PPTX 的交付导出与版本审计仍待验收。 |
| [DAILY-016](https://github.com/weitongxucc-dev/daily/issues/16) | 已完成 | 打通 A1–A2 真实 AI 参谋诊断链路与委派协同逻辑 | Windows Daily 在同一张 I-01 / W-17 合成工单完成派单、独立审查、MCP 调用、负责人定案和引文定位，见下方整单验收记录。 |
| [DAILY-017](https://github.com/weitongxucc-dev/daily/issues/17) | 待开始 | 本地优先宿主与可选空间同步契约 | P2；定义同步对象、权限撤回、冲突与断网验收。后续 #24 使用该契约实现多设备可选同步。 |
| [DAILY-018](https://github.com/weitongxucc-dev/daily/issues/18) | 进行中 | 建立内部 FDE 运营体系（试点 SOP、效果指标埋点、模板资产化与数据合规治理） | `12ebccb` 已输出 `docs/operations/` 全部三份规范文档；待与统一工作台客户端埋点和预算看板联动落地。 |

## 搁置事项

| 编号 | 状态 | 任务 | 重新启动条件 |
| --- | --- | --- | --- |
| SHELVED-01 | 搁置 | Plane 导入、同步、Webhook 和回写 | 完成独立产品评审、许可证审计、安全边界、对象映射和独立验收。它不进入 Daily MVP 或默认用户路径。 |
| SHELVED-02 | 搁置 | 移动端、客户门户和大规模远程 Runtime | 桌面端核心闭环稳定，并完成权限、数据迁移和真实客户场景验证。 |

## 已完成基础

- `DAILY-101` 本地 Workspace、Project、Stage、Issue Type 和 Issue Store。
- `DAILY-102` Run、Evidence、Context Package 和 Markdown Deliverable 的本地持久化。
- `DAILY-103` Agent Registry、单 Agent Run、Squad Run、恢复、重试和取消基础能力。
- `DAILY-104` REA CLI 配置、健康检查、Evidence 协议和失败状态。
- `DAILY-105` GitHub 只读研究入口、Context 冲突审核和桌面端 IPC 桥接。
- `DAILY-106` Plane 从核心 contracts、Runtime、Main、Preload 和默认 Renderer 移出，保留在隔离的可选兼容包中。

## 后续开发安排：从首个现场试点到 macOS 发行

建议先选一个团队、一个有业务负责人的问题。以“客户工单经常超时”为例，现场负责人先约定超时的定义、基线、目标和观察期，提供获准使用的工单样本和访谈记录。后续每次演示沿用这组材料，保留一次与初判冲突的记录。该例为建议验收场景，试点结果以现场记录为准。

| 顺序 | 开发范围 | 进入下一阶段的依据 |
| --- | --- | --- |
| 1．收稳工作台 | 评审 [PR #30](https://github.com/weitongxucc-dev/daily/pull/30) 中的 #25、#26、#27、#31。用新空间和已有空间回归，目标 Mac 的实机验证 #20/#11 同时启动。 | 改助手权限后实际执行受限；重启后能从原话题看各助手进度、打开观察时的原稿。中文长回复在放大字号后仍能操作。分别记录 Windows 与 Mac 结果。 |
| 2．完成一个真实诊断 | 按 #16 分两次交付。先做具名委派、证据范围和运行状态；再接真实 Claude 或 Codex，用现有文档、表格、采集卡完成追问、反证修订和人的定案。复用 #2/#4/#5/#6。 | 只读取证助手能引用原文；受阻事项在解阻后只启动一次；邀请审查助手时保留原负责人。出现反例后能查到新旧判断、引用和确认人。证据不足时回原话题请人补采，重启后继续。 |
| 2a．客户内网两机试点 | 接续 #16 的本地委派，按 #32 独立验证跨宿主执行。使用合成工单，只允许汇总和证据编号出域。 | 原话题能核对执行地点和交付。目标离线时显示原因，重试只执行一次。执行或回传前撤权能阻止对应动作。 |
| 3．完成一次客户验收 | 按 #29 让指定客户核对指定稿次。按现场材料选 #23/#7/#8 的一个输入来源；只有交付物需要运行网页才加入 #28，需要仓库写入才加入 #9。 | 客户签收能定位到人、时间、原稿。后续改稿或撤回链接仍可核对历史。到观察期由业务负责人复测并记录改善、未改善或证据不足。事项完成、稿件签收和问题改善各有记录。 |
| 4．扩大试用与发行 | 从第一例按 #18 留存试点结果。Mac 体验 #20 通过后按 #21 签名、公证并验证全新安装。需要批量发码时推进 #22，多设备协作有明确需求时启动 #17/#24。 | 干净的目标 Mac 能安装、激活、运行真实会话并重启恢复。试点复盘能说明卡在哪一步、靠谁人工接力，以及哪个能力值得推广到下一团队。 |

**#16 本机委派已进入分支验收。** 从事项详情点“派给助手”，可选本频道的一条前置事项，并按版本勾选本轮证据。Windows Electron 使用离线资料归档员完成了立即派发和撤权阻塞两条路径。宿主集成测试另测保留授权后解阻、同一请求重复送达和两次进程重启。[派单画面](screenshots/local-delegation.png) · [撤权后的事项](screenshots/local-delegation-blocked.png)

**#16 审查协助已进入分支验收。** Windows Electron 实测从事项评论点名助手，选定证据版本，审查意见回原话题。原负责人、主会话和事项状态保留。重复投递邀请和宿主重启后，每次邀请各保留一个会话和一份原稿。[事项审查画面](screenshots/item-reviewer-comment.png)

真实 Codex 已在隔离空间完成两次合成审查。第一次仅提供主管访谈 I-01 第 1 段，助手要求核对首次人工响应日志。第二次加上工单 W-17 第 2 行，助手由 09:00 至 09:12 算出 12 分钟，据此推翻“每条都超过 30 分钟”，并指出仍缺计算整体超时率的完整样本。可在 PowerShell 设置 `$env:DAILY_TEST_REVIEW_ENGINE='codex'` 后运行 `node --test --test-name-pattern '独立审查在原话题' apps/workbench/test/host.test.mjs`。常规测试使用离线助手。

**#16 负责人定案已进入分支验收。** 事项中可以选择具体审查稿，引用审查时的文档版本和原文行，记录采纳、部分采纳或保留原判断的理由。诊断对照保留确认人、时间和前后两版摘要，可回看当时的审查稿和引文上下文。闭环生成的事项同步更新闭环当前诊断，最初拆出事项时的快照继续保留。业务签收仍由约定的验收人完成。

Windows 便携版用同一份合成工单完成了两次负责人判断。I-01 访谈只够将“全部超时”列为待验证假设。W-17 日志第 2 行记录 09:00 提交、09:12 首次人工响应，在 30 分钟时限内，据此排除“全部超时”，整体超时率仍待全量工单核算。宿主回归覆盖定案后重启、重复提交、其他成员越权、旧版本冲突及编辑原资料后仍能回查旧引文。[Windows 定案及诊断对照](screenshots/owner-diagnosis-decision.png)

**#16 原件定位已在 Windows 便携版验收。** 同一张首次响应工单改用一段合成中文访谈 WAV 和一份 XLSX。两轮真实 Codex 审查后，从事项的「诊断对照」点 I-01 引文，播放器定位到 00:03 并从该处播放；点 W-17 引文，Daily 重新读取原工作簿，选中「记录」表 C2 的 09:12，同一行 B2 是 09:00。资料库支持给录音添加或修改时间戳转录，定案保留审查时的转录版本。XLSX 依赖宿主 Python 3，读取前 20 张表且有索引长度上限，公式使用文件中的缓存值。[录音定位](screenshots/original-interview.png) · [单元格定位](screenshots/original-workbook.png)

**#16 诊断 Provider 已在 Windows 便携版验收。** 事项 T-7「核对首次响应」使用本机 llama.cpp b13099 与 Qwen3-4B-Instruct-2507 Q4_K_M。每次邀请固定所选模型、温度及输入加输出的累计预算，工单保留服务端用量。两轮正常审查的总预算均为 2048 token。

| 授权材料 | 温度 | 实际输入 / 输出 token | 工作台结果 |
| --- | ---: | ---: | --- |
| I-01 | 0.2 | 231 / 148 | 证据不足，追问可核对的工单编号与首次响应记录。 |
| I-01、W-17 | 0.6 | 396 / 214 | 09:00 到 09:12 共 12 分钟，低于 30 分钟时限。这条反例推翻了「全部超时」。 |
| 同上，预算 1 | 0.6 | 0 / 0 | 模板输入需要 396 token，推理前暂停。 |
| 同上，预算 397 | 0.6 | 396 / 1 | 达到输出上限后暂停。重试保留原用量，两次已完成的定案可继续查看。 |

表格按原行提供单元格地址与值。宿主另算同一行时分值的同日差，帮助模型区分耗时与时限。模型仍可能误判，负责人在定案前可以回看原件。[审查稿](screenshots/diagnostic-review.png) · [预算停止](screenshots/diagnostic-budget.png)

**#16 MCP Registry 已在 Windows 桌面分支验收。** 在 T-7「核对首次响应」中，向响应时限审查员授权 I-01 访谈 v2 和 W-17 表格 v1，再从桌面选用本机的只读 HTTP 工具 `response_time`。服务端只收到预设的工单号、09:00 和 09:12，共一次 `tools/call`。Qwen3-4B 审查出稿，工单可展开回执「W-17 首次响应 12 分钟」。停用后，旧授权被宿主拒绝；同一助手仅凭同两份材料再次出稿，新增调用和回执均为零。[工单实机回执](screenshots/review-mcp-receipt.png)

Electron 桌面客户端的 Connector Gateway 也已接入 DailyRuntimeService。同一核算工具实际产出 Evidence，停用并重启后再次执行仍被拒绝。另有握手期间撤权的回归用例。跨宿主执行按 #32 单独验收。

**试点复盘** 从第一例登记基线和观察日期。报告“达到约定目标的问题数 / 已有基线且到观察期的问题数”，另列尚未到期和到期缺数据的数量。逐例记录人工接力次数及原因；真实模型能取得用量时，一并记录诊断耗时与调用成本。到期缺数据的案例保留在分母中。

## 历史验证记录

- `DAILY-002`：已完成 Agent 元数据经 Runtime、ConnectorContext 传入 REA CLI JSON 请求（提交 `3050c2b`），通过 `npx rea-agents@7.0.0` 完成最小目标分析；Electron 场景实机验收待补，保持“进行中”。
- `DAILY-003`：已移除 Renderer 硬编码演示数据（提交 `307aad6`）；真实 Electron 重启恢复待目标设备验收，保持“进行中”。
- `DAILY-004` / `DAILY-005`：已加入状态转换校验、自定义字段、父 Issue 约束、Solution Issue 追溯与 `issue-lifecycle-traceability.test.ts`（提交 `29358ab`、`eb835b0`、`0f96375`）；完整交互视图待补，保持“进行中”。
- `DAILY-006`：已加入 Connector 审批门、`pending-runs.json` 重启恢复与 Squad 子 Run 幂等测试（提交 `1c48c76`、`cfb5fe7`、`0bce50a`、`c87cbdb`、`b87059e`）；跨进程自动续跑与实机验收待补，保持“进行中”。
- `DAILY-009`：已补齐 GitHub 写入 HTTP Transport、Artifact/Verification Store 与 `github-delivery.test.ts`；端到端 UI 验收待补，保持“进行中”。
- `DAILY-010`：已支持桌面端选择并持久化当前 Project（提交 `5004d34`、`2d47191`）；跨项目路径授权与迁移验收待补，保持“进行中”。
- `DAILY-011`：已新增 `docs/desktop-smoke-test-plan.md` 与 IPC sender 回归检查（提交 `33bd9f0`）；真实 Electron 验收由 `DAILY-020` 承接。
- `DAILY-013` / `DAILY-014` / `DAILY-015` / `DAILY-018`：已于 `12ebccb` 合入 `main`，通过 `npm test`（32/32）、`npm run typecheck` 与 `npm run build:desktop`。
- `DAILY-019`：Wave 1–2（T1–T5）已于 `a12cd1b` 合入 `main`，通过 `npm run test:workbench`（71/71）、根级 `npm test`、`npm run typecheck`、`npm run build:desktop` 及宿主活体接口冒烟。

### #16 整单验收（2026-12-11）

在 Windows Daily 便携版的隔离空间重建 T-7「核对首次响应」。从事项里将 I-01 和 W-17 授权给执行助手，选中储备并指定前置事项。储备时没有主会话，手动放行后仍等待前置事项。完成前置事项后，宿主只启动一个主会话，交付回复原消息。后续各次评论邀审均保留该负责人和主会话。

| #16 完成条件 | 同一工单的观察结果 |
| --- | --- |
| 可配置的真实模型、温度、预算和带引文的追问 | 本机 Qwen3-4B 的两次审查温度分别为 0.2 和 0.6，预算均为 2048 token。仅凭访谈的第一稿给出「证据不足」并提出追问；加入日志及书面时限后，第二次审查指出 W-17 是反例。另两次邀请分别在输入超过预算和模型触及输出上限时暂停，均未产生新稿。 |
| 文档、带时间戳的访谈和表格定位 | 从 v3 定案打开书面口径的第 2 行、播放 I-01 原录音 00:03、核对 W-17 原工作簿「记录」表 B2（09:00）和 C2（09:12）。[诊断对照](screenshots/issue16-diagnosis-chain.png) · [原录音](screenshots/original-interview.png) · [工作簿](screenshots/original-workbook.png) |
| MCP Registry、Runtime 和桌面配置 | 从工作台配置只读 HTTP 工具，授权给审查助手，服务端实际收到一次 response_time 调用。负责人选中的稿件属于产生该回执的审查会话。停用后，宿主拒绝使用旧绑定，相同材料再次审查的调用和回执数均为零。另在 Runtime 桌面入口验证配置、证据写入和重启后的停用状态。[工具回执](screenshots/review-mcp-receipt.png) |
| 指派、解阻和独立审查 | 储备、放行和前置完成依次生效。评论点名创建独立审查，每次可回溯到自己的授权材料。空间所有者代表委派负责人采纳该稿，记录 v2 → v3 的理由：12 分钟低于 30 分钟，一条反例足以排除「全部超时」，整体超时率仍需全量记录。 |

可复验入口为 [Windows 工单全流程](../apps/workbench/test/desktop-pages.mjs) 和 [Runtime 桌面配置与重启](../apps/workbench/test/runtime-mcp-desktop.mjs)。运行第一项时指定打包后的 Daily.exe，以及指向本机 llama-server 的 DAILY_DIAGNOSIS_URL 和已加载模型的 DAILY_TEST_DIAGNOSIS_MODEL。两项均在独立临时空间执行。
