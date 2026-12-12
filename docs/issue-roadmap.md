# Daily 路线图与 GitHub Issue 全量复核

> 2026-12-12 · [0.4.12 选段改写](acceptance/0412-selection.md)支持右栏 Markdown 正文选段、助手改写、逐条对照、接受和拒绝，以及保存私有修订稿。仅涉及个人和空间公开的 Markdown 正文，未覆盖封闭群、Office 或多人协同审阅。

> 2026-12-12 · [0.4.11 实测写作和改稿](acceptance/0411-live-writing.md)覆盖私信实时排版、同稿转存、右栏编辑和指定副本续写。自动取稿只覆盖紧邻的普通私信正文。跨话题和多版本歧义仍需显式选稿。

> 2026-12-12 · [0.4.10 Windows 验收](acceptance/0410-side-reader.md)覆盖右栏阅读与编辑、普通问答的增量显示、桌面内置网页。文件预览不代表完整 Office 编辑，网页查看不代表助手已能接管浏览器。

2026-12-12 · [蓝图](product-blueprint-v1.md) · [主 PRD](product-requirements.md) · [专业场景](../consulting-problem-delivery-prd.md) · [上轮验收和历史安排](issue-roadmap-pre-v2.md)

## 文档协作与浏览器 · 2026-12-12

0.4.12 之后新增四张票，原 21 张开放票保留。阅读器、编辑、批注三线共用[《科学的春天》验收步骤](acceptance/document-collaboration-plan.md)。先验证 #91 的文件定位，再合验 #92 和 #93。#94 排在下一阶段。#70 仍需独立真人观察。

## 排期决策

原有 36 张票逐项核对，保留 21 张已关闭记录，重排 15 张开放票，新增 11 张。0.4.5 验收 3 张，0.4.6 验收 2 张，交付后共 26 张已关、21 张开放。新增 #91 至 #94 后共 25 张开放票，GitHub 追踪后续状态。完成标准是正式工作台里的用户结果。早期原型、旧验收脚本、菜单存在及模板数均不代表整项达标。

| 顺序 | 工作与依赖 | 放行依据 |
| --- | --- | --- |
| 0.4.5 已验 | 日常入口 #66、群聊交办 #67、材料就绪 #68 | 同一 Windows 构建完成 G1、G2 单次交办、G3 人工补稿。保留 G4 恢复和选装 FDE 回归。 |
| 0.4.6 已验 | 多助手协作 #69、本机转写 #23 | 同群中分开授权录音和台账，汇总引用可回听和定位。 |
| 当前 P0 | #91、#92、#93 | 同一篇作文在右栏完成阅读、编辑、分工、审稿和版本恢复，已定稿不被后续改动覆盖。 |
| 并行 P0 | 普通用户试点 #70 | 从空白档案观察私信到群协作，单列求助、失败及次周复用。当前真人样本为 0。 |
| 通用深化 | #7、#8、#10、#12、#28、#71–73、#75、#94 | 日常角色跨引擎、文档、网页、工具、自动化均可独立验证。 |
| 专业深化 | #74、#76 与 #18 | 用第二份台账及独立顾问核对从证据到成效的全程。保留既有审批、签收与复开。 |
| 按条件恢复 | 自定义流程、研发、同步、Mac 发行、商业化、小应用 | 不阻塞 Windows 日用。同步先走 #17 再走 #24，Mac 先过 #20 再做 #21。 |

首轮建议按通用能力 60%、多人协作 25%、FDE 专项 15% 分配后续投入。此为排期假设，随两组真人观察调整，不是完成度。

### 废弃的旧要求

- 停止全员预装 FDE、从企业项目或 Issue 列表开始工作、读稿即立项。升级时不删除任何已有角色或项目。
- 停止以 Supabase 主库、默认上传证据或独立云运行作为桌面首用前提。Plane 同步、客户门户、移动端和大规模托管继续搁置。
- 停止以单一工单、预写转录、测试客户签收替代通用性、真实识别或实际业务改善。闭票只保留当时证据。旧要求都附着于仍有价值的工作，本次没有整票作废。

## Windows 0.4.5 已验收

[同包记录与截图](acceptance/windows-general-workbench.md) · [头像与排版](../apps/workbench/DESIGN.md)

| 票号 | 优先级 | 来源 | 用户结果 | 验收边界 |
| --- | --- | --- | --- | --- |
| [#66](https://github.com/weitongxucc-dev/daily/issues/66) | P0 | 新增 | 新空间从日常助手开始，FDE 团队按需加入 | 私信二稿零事项，FDE 选装去重，重启后保留原配置。 |
| [#67](https://github.com/weitongxucc-dev/daily/issues/67) | P0 | 新增 | 普通群消息经确认交给助手，复核留在原话题 | 主责与复核各交一稿，取消、原文冲突不执行。多人汇总见 #69。 |
| [#68](https://github.com/weitongxucc-dev/daily/issues/68) | P0 | 新增 | 直接发送未转写原件时标出缺失内容并在原话题续办 | 原件首稿提示缺失，手动补时间戳后续办。自动识别见 #23。 |

## Windows 0.4.6 已验收

[分工、汇总与原件回查](acceptance/windows-team-coordination.md) · [本机识别和恢复](acceptance/issue23-local-interview-transcription.md)

- [#69](https://github.com/weitongxucc-dev/daily/issues/69) 支持从成员或助手团组群、设置总控、逐人授权和确认分工。日常活动与选装 FDE 在原话题汇总，撤权后停止后续步骤。
- [#23](https://github.com/weitongxucc-dev/daily/issues/23) 在桌面选取本机依赖并自检。会议和访谈录音可转写、回听及绑定版本。识别仍有同音误差，判断前应核原声。

## 开放票与排期

| 编号 | 层级 | 决策 | 用户目标 | 下一步或恢复条件 |
| --- | --- | --- | --- | --- |
| [#91](https://github.com/weitongxucc-dev/daily/issues/91) | P0 | 新增 | 右栏始终指向同一份文件 | 区分摘要、正文及多文件交付。切换阅读与源码时保持文件、版本和位置。 |
| [#92](https://github.com/weitongxucc-dev/daily/issues/92) | P0 | 新增 | 直接编辑正文，改稿可恢复 | 草稿重启恢复，同段冲突不覆盖，保留定稿。 |
| [#93](https://github.com/weitongxucc-dev/daily/issues/93) | P0 | 新增 | 多 Bot 按批注分工，逐条核对结果 | 分开验证助手反馈与用户取舍。未选意见不发送，迟到结果不覆盖。 |
| [#94](https://github.com/weitongxucc-dev/daily/issues/94) | P1 | 新增 | 网页材料回到当前对话 | 先核对用户主动选择的材料。助手操作权见 #71，本地运行页面见 #28。 |
| [#70](https://github.com/weitongxucc-dev/daily/issues/70) | P0 | 新增 | 新用户独立完成日常任务和群协作的 Windows 试点 | [任务和离线记录页](../apps/workbench/tools/newcomer/README.md)已预验，待首次用户实测。 |
| [#7](https://github.com/weitongxucc-dev/daily/issues/7) | P1 | 重排 | 让普通助手与专业助手共用可控的 MCP 工具 | 沿用注册表，补通用调用、停用和故障回执。 |
| [#8](https://github.com/weitongxucc-dev/daily/issues/8) | P1 | 重排 | 统一研究资料、网页与知识库的导入和来源回查 | 统一导入与原文定位，语音见 #23。 |
| [#10](https://github.com/weitongxucc-dev/daily/issues/10) | P1 | 重排 | 个人与团队空间、多个工作目录的隔离与恢复 | 两个工作目录及身份变化下隔离检索、授权和恢复。 |
| [#12](https://github.com/weitongxucc-dev/daily/issues/12) | P1 | 重排 | 导出指定版本的文档和表格，保留来源与审核状态 | 导出指定版本，离线重开检查来源。 |
| [#28](https://github.com/weitongxucc-dev/daily/issues/28) | P1 | 重排 | 从会话验证工作区内运行的网页并回传观察 | 接 #27。运行服务可达、停止、回传前确认。 |
| [#71](https://github.com/weitongxucc-dev/daily/issues/71) | P1 | 新增 | 浏览器与桌面工具按任务授权、暂停接管并回到话题 | 受限浏览与桌面实测，登录接管和撤权。 |
| [#72](https://github.com/weitongxucc-dev/daily/issues/72) | P1 | 新增 | 自然语言定时任务预览、停用和错过执行的恢复 | 预览触发、停用、错过处理与回传。 |
| [#73](https://github.com/weitongxucc-dev/daily/issues/73) | P1 | 新增 | 自建 Bot 的能力、工具授权和可纠正记忆 | 补 #31 自建、记忆修订和实际调用权限。 |
| [#75](https://github.com/weitongxucc-dev/daily/issues/75) | P1 | 新增 | 会话并行、插话和故障恢复按实际引擎显示 | 并行插话、失败和恢复至少两引擎。 |
| [#74](https://github.com/weitongxucc-dev/daily/issues/74) | P1 | 新增 | FDE 台账支持列映射和含日期的跨日核算 | 改列名与跨日，歧义必须追问。 |
| [#76](https://github.com/weitongxucc-dev/daily/issues/76) | P1 | 新增 | 企业只读接入模板与采集卡绑定 | 原 #23 企业模板部分，复用 #7 与 #8。 |
| [#18](https://github.com/weitongxucc-dev/daily/issues/18) | P1 | 重排 | 选装 FDE 团队的真人试点与业务效果复盘 | 真人顾问从选装到效果回访，分离签收与改善。 |
| [#4](https://github.com/weitongxucc-dev/daily/issues/4) | P2 | 重排 | 按需跟踪事项、自定义类型与上下游关系 | 需要自定义跟踪时再做，保留零事项。 |
| [#9](https://github.com/weitongxucc-dev/daily/issues/9) | P2 | 重排 | 研发助手按需将 GitHub 变更和验证结果带回话题 | 待有研发团队需求后接入受审批 PR。 |
| [#17](https://github.com/weitongxucc-dev/daily/issues/17) | P2 | 重排 | 定义可选空间同步的数据和授权契约 | 有跨设备需求后先定契约。 |
| [#20](https://github.com/weitongxucc-dev/daily/issues/20) | P2 | 暂缓 | 暂缓 · macOS 主窗与 Turn Island 真机验收 | 暂缓。保留 #49，恢复后只认 Mac 实测。 |
| [#21](https://github.com/weitongxucc-dev/daily/issues/21) | P2 | 暂缓 | 暂缓 · macOS 打包、签名、公证与发布密钥 | 待 #20 实机过关后再做发行。 |
| [#22](https://github.com/weitongxucc-dev/daily/issues/22) | P2 | 重排 | 限期授权的续期、只读导出与发码运营 | 商业化节奏明确后做续期和台账。 |
| [#24](https://github.com/weitongxucc-dev/daily/issues/24) | P2 | 重排 | 依照 #17 实现自选空间同步和两设备冲突恢复 | 依赖 #17，权限、冲突与撤销双机验证。 |
| [#35](https://github.com/weitongxucc-dev/daily/issues/35) | P2 | 重排 | 可复用小应用的草稿、发布版本与消息引用 | 按真实复用需求恢复，草稿不改变已发布稿。 |

## 已关闭票的保留范围

| 编号 | 原任务 | 本次判断 |
| --- | --- | --- |
| [#1](https://github.com/weitongxucc-dev/daily/issues/1) | DAILY-001 隔离 Plane 兼容代码 | 继续隔离 Plane，个人使用无第三方项目系统前提。 |
| [#2](https://github.com/weitongxucc-dev/daily/issues/2) | DAILY-002 接入真实 Agent Provider | 保留模型回执和故障恢复。并行中的能力差异见 #75。 |
| [#3](https://github.com/weitongxucc-dev/daily/issues/3) | DAILY-003 用本地 Workspace 数据替代硬编码演示数据 | 延续空白启动和重启回归，默认角色改由 #66 验证。 |
| [#5](https://github.com/weitongxucc-dev/daily/issues/5) | DAILY-005 完成研究到交付的上下文传递 | 保留有转录的研究交付路径，不证明原始音频可用。 |
| [#6](https://github.com/weitongxucc-dev/daily/issues/6) | DAILY-006 落实审批、取消和失败恢复 | 保留审批、取消和不确定写入回归，外部系统按工具另验。 |
| [#11](https://github.com/weitongxucc-dev/daily/issues/11) | DAILY-011 增加桌面真实验收和回归套件 | 保留两条桌面脚本。#68 禁止预填转录，#70 单独做真人观察。 |
| [#13](https://github.com/weitongxucc-dev/daily/issues/13) | DAILY-013 修复待审批执行脱敏、ConnectorCall 持久化与显式拒绝审批流 | 保留拒绝审批、持久化及脱敏约束。 |
| [#14](https://github.com/weitongxucc-dev/daily/issues/14) | DAILY-014 补齐 PRD 一级领域对象（Engagement / Problem / Hypothesis / Decision / SolutionSpace）与存储层 | 保留企业领域对象，仅在专业路径使用。 |
| [#15](https://github.com/weitongxucc-dev/daily/issues/15) | DAILY-015 重构桌面端 UI 对齐 v5/v4 浅色工作台并清除假控件与样式缺陷 | 归档研究原型视觉目标，禁止作为默认桌面。 |
| [#16](https://github.com/weitongxucc-dev/daily/issues/16) | DAILY-016 打通 A1–A2 真实 AI 参谋诊断链路与委派协同逻辑 | 保留诊断修订与显式委派，陌生格式交 #74。 |
| [#19](https://github.com/weitongxucc-dev/daily/issues/19) | DAILY-019 统一 Daily Mac 优先多 Bot 工作台底座与 Wave 1–2 核心能力合入 main | 保留宿主和工作台。废弃四名专业助手随新空间自动安装的要求。 |
| [#25](https://github.com/weitongxucc-dev/daily/issues/25) | DAILY-025 统一工作台中文排版与八页阅读密度 | 沿用中文排版和密度，新增界面继续按设计基线验收。 |
| [#26](https://github.com/weitongxucc-dev/daily/issues/26) | DAILY-026 让 Agent 在原话题答进度、分层呈现答复与执行记录 | 沿用消息分层与按需展开。跨引擎实测见 #75。 |
| [#27](https://github.com/weitongxucc-dev/daily/issues/27) | DAILY-027 从网页交付的指定稿次登记现场验收观察 | 内部验收观察保留，运行页面另见 #28。 |
| [#29](https://github.com/weitongxucc-dev/daily/issues/29) | DAILY-029 为客户签收固定对外稿次并保留复核依据 | 保留签收版本与回执，不能证明业务改善。 |
| [#31](https://github.com/weitongxucc-dev/daily/issues/31) | 助手档案：配置、现场操作授权与可追溯动态 | 保留档案权限与动态，可纠正记忆见 #73。 |
| [#32](https://github.com/weitongxucc-dev/daily/issues/32) | 空间与组网：跨宿主具名委派、双向授权与结果回传 | 保留具名跨机委派，不能替代 #24 同步或通用组群。 |
| [#33](https://github.com/weitongxucc-dev/daily/issues/33) | 设置搜索定位到具体字段，并按当前身份显示可操作项 | 保留身份筛选和字段定位，新增设置沿用。 |
| [#34](https://github.com/weitongxucc-dev/daily/issues/34) | 资料库按工作区、来源会话及定稿状态查找可交付版本 | 保留来源及定稿筛选，导出见 #12。 |
| [#52](https://github.com/weitongxucc-dev/daily/issues/52) | 查看助手会话时区分阅读交付与转为正式事项 | 零事项读稿是所有路径的约束。 |
| [#54](https://github.com/weitongxucc-dev/daily/issues/54) | P0 · 私信与频道 @助手读取获准原件并从回复定位引文 | 仅限有时间戳转录的样例。原始录音首用单列 #68 和 #23。 |
