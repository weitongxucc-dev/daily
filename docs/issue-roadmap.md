# Daily 路线图与 GitHub Issue 全量复核

## 开放票与排期

**2026-12-16 · 现行排期**　基线 `0e7eb3d`，核对 GitHub 32 张开放议题，P0 共 13 张、P1 共 10 张、P2 共 8 张、待决策 1 张。优先级沿用议题标题，表示影响。按下列阶段、依赖和验证条件安排工作。表中未勾销的类别不代表全部尚未实现。

本次只执行阶段 0。后续顺序为可靠性与信任、日常体验、真人验证。A/B/C 为建议分工，实际开工按 [AGENTS](../AGENTS.md#授权与多线程协作) 确定独占写入范围。共享入口（如 `public/app.js`）由一人写入，其他线提交接口要求。阶段号与历史整改批次分开。

- **阶段 0**　总控收敛规则和排期，核对工作树与 GitHub。保留历史决策，无业务改动。
- **阶段 1**　A 管草稿与读取边界，B 管错误和模型，C 先建立构建回执再做并发回归。数据丢失、越权、误派、错扣费、失败被报成成功或普通界面暴露内部错误均阻断受影响路径放行。
- **阶段 2**　A 首次使用与导航，B 模型与助手，C 协作与稿件。按 [DESIGN](../apps/workbench/DESIGN.md#设计准入与证据) 先确认核心样板。相关阶段 1 缺陷须复测，#150 跨阶段核验。
- **阶段 3**　#70 独立完成私信、群分工和找回稿件，记录次周复用。#18 单列专业试点。真人观察不能用脚本替代。扩展工作需另行确认，保留已有能力和历史。

| 编号 | 级别 | 顺序 | 用户目标 | 下一步或恢复条件 |
| --- | --- | --- | --- | --- |
| [#152](https://github.com/weitongxucc-dev/daily/issues/152) | P0 | 0 | 规则与多线程协作 | 统一三份现行规则、任务依据、版本回执及排期。校验链接、样式和旧树分流。根 design.md 第 85 行失效原型仅作历史缺口，待确认归档去向。主线生效另核。 |
| [#153](https://github.com/weitongxucc-dev/daily/issues/153) | P0 | 1A | 输入草稿持久化 | 模块实验复现写入和删除失败。验证私信、话题、会话的故障恢复和重启，与 #92 复核稿件编辑边界。 |
| [#155](https://github.com/weitongxucc-dev/daily/issues/155) | P0 | 1A | 按需扫描外部历史 | 先分离引擎检测与历史读取。用隔离空目录和合成记录验证启动、取消、导入与授权范围，关联 #10。 |
| [#154](https://github.com/weitongxucc-dev/daily/issues/154) | P0 | 1B | 错误表达与模型状态 | 阻断混合内部字段直出，保留诊断证据。普通提示验恢复，诊断验底层事实，联测 #100、#101。 |
| [#100](https://github.com/weitongxucc-dev/daily/issues/100) | P0 | 1B | 供应商和型号实测 | 已有受控来源切换证据。补无凭据地址检查与账号、目录、型号实测的区别。真实供应商另需授权。 |
| [#101](https://github.com/weitongxucc-dev/daily/issues/101) | P0 | 1B | 私信、群聊选模 | 联验 #154，区分同名来源、付款方、推理与权限。排队固定原选择，撤权优先。真实费用未验。 |
| [#156](https://github.com/weitongxucc-dev/daily/issues/156) | P0 | 1C | 识别实际构建与安装 | 下一次放行前区分同版本不同提交，核对来源、包摘要、运行路径和回退。未授权不安装。 |
| [#149](https://github.com/weitongxucc-dev/daily/issues/149) | P0 | 1C | 恢复执行与交付综合回归 | 保留上传提示再次超时和阅读偏移样本。按 #156 锁定同包，分别记录请求、返回、可见提示和消失时间。串行重过不能替代并发复验。 |
| [#10](https://github.com/weitongxucc-dev/daily/issues/10) | P1 | 1A 关联 | 双空间与工作目录 | 联验 #153、#155 的历史恢复与降权。合成旧档已有证据，复杂迁移、跨客户与多机隔离待核。 |
| [#141](https://github.com/weitongxucc-dev/daily/issues/141) | P1 | 1C → 2C | B6/B7/B10 消息和回执 | 先联测 #149 滚动与推送。再验一人交稿一人失败、单人重试、整组用量、自动化示例与原话题回执。 |
| [#157](https://github.com/weitongxucc-dev/daily/issues/157) | P1 | 2A | 首屏接收人和消息去向 | 确认样板后验普通发言、私信、点名与群交办，未点名不自动派发。交 #70 独立观察。 |
| [#143](https://github.com/weitongxucc-dev/daily/issues/143) | P1 | 2A | B1/B9/C7–C9 按角色导航 | 保留通用与专业的合法深链。仓库绑定与会话导入分开，修正工作台 README 第 18 行的条件导航说明。 |
| [#140](https://github.com/weitongxucc-dev/daily/issues/140) | P1 | 2B | A2/A3 搜索定位和设置范围 | 搜索回到正确对象，启停来源和权限变化后复核草稿、焦点、滚动。 |
| [#73](https://github.com/weitongxucc-dev/daily/issues/73) | P1 | 2B / 按需 | 自建 Bot 的能力、工具授权和可纠正记忆 | 先验自建助手职责、范围和执行前提优先于外观细调，保留形象和试聊草稿。新增工具及记忆能力依赖 #7、#10，另排。 |
| [#7](https://github.com/weitongxucc-dev/daily/issues/7) | P1 | 2B / 按需 | 让普通助手与专业助手共用可控的 MCP 工具 | 先区分 Windows 文本审稿、待配置与接入说明，目录数与可用数分列。工具真实调用与撤权另验，#135 保持暂停。 |
| [#91](https://github.com/weitongxucc-dev/daily/issues/91) | P0 | 2C | 同一文件与来源 | 同名文件与来源有证据。补 760 宽正文、话题、焦点与暂存内容切换，失权清空预览。 |
| [#92](https://github.com/weitongxucc-dev/daily/issues/92) | P0 | 2C | 改稿与草稿恢复 | 恢复及合成冲突已有证据。与 #153 联验存储异常、真实并发修改和旧稿取回。 |
| [#93](https://github.com/weitongxucc-dev/daily/issues/93) | P0 | 2C | 批注分工、逐条核对 | 保留逐条授权、接受和拒绝。回环助手与实际服务分列，重启后核对原稿与新稿。 |
| [#150](https://github.com/weitongxucc-dev/daily/issues/150) | P0 | 贯穿 1–2 | 可读性与键盘焦点 | 保留明暗、缩放、控件和焦点检查。补特殊控件及真人听验，辅助功能树不能证明实际播报。 |
| [#70](https://github.com/weitongxucc-dev/daily/issues/70) | P0 | 3 · 日常 | 新用户独立完成日常任务和群协作的 Windows 试点 | [任务和离线记录页](../apps/workbench/tools/newcomer/README.md)可用。观察从首次回答到群分工和找回成稿，次周再访。 |
| [#18](https://github.com/weitongxucc-dev/daily/issues/18) | P1 | 3 · 专项 | 选装 FDE 团队的真人试点与业务效果复盘 | 保留 I-01、W-17 技术回归。新顾问用陌生材料复核签收和观察期效果。 |
| [#74](https://github.com/weitongxucc-dev/daily/issues/74) | P1 | 专业按需 | FDE 台账支持列映射和含日期的跨日核算 | 两种台账，核对列映射、日期、时区与原单元格。23:51 到次日 00:03 是 12 分钟。 |
| [#76](https://github.com/weitongxucc-dev/daily/issues/76) | P1 | 专业按需 | 企业只读接入模板与采集卡绑定 | 依赖 #7、#8。至少一个真实只读源与采集卡，撤权、越权和跨客户均拒绝。 |
| [#4](https://github.com/weitongxucc-dev/daily/issues/4) | P2 | 按需 | 按需跟踪事项、自定义类型与上下游关系 | 需要自定义跟踪时再做，保留零事项。 |
| [#9](https://github.com/weitongxucc-dev/daily/issues/9) | P2 | 按需 | 研发助手按需将 GitHub 变更和验证结果带回话题 | 待有研发团队需求后接入受审批 PR。 |
| [#35](https://github.com/weitongxucc-dev/daily/issues/35) | P2 | 按需 | 可复用小应用的草稿、发布版本与消息引用 | 按真实复用需求恢复，草稿不改变已发布稿。 |
| [#17](https://github.com/weitongxucc-dev/daily/issues/17) | P2 | 同步暂缓 | 定义可选空间同步的数据和授权契约 | 有跨设备需求后先定契约。 |
| [#24](https://github.com/weitongxucc-dev/daily/issues/24) | P2 | 同步暂缓 | 依照 #17 实现自选空间同步和两设备冲突恢复 | 依赖 #17，权限、冲突与撤销双机验证。 |
| [#20](https://github.com/weitongxucc-dev/daily/issues/20) | P2 | Mac 暂缓 | 暂缓 · macOS 主窗与 Turn Island 真机验收 | 暂缓。保留 #49，恢复后只认 Mac 实测。 |
| [#21](https://github.com/weitongxucc-dev/daily/issues/21) | P2 | Mac 暂缓 | 暂缓 · macOS 打包、签名、公证与发布密钥 | 待 #20 实机过关后再做发行。 |
| [#22](https://github.com/weitongxucc-dev/daily/issues/22) | P2 | 商业化按需 | 限期授权的续期、只读导出与发码运营 | 商业化节奏明确后做续期和台账。 |
| [#135](https://github.com/weitongxucc-dev/daily/issues/135) | 待定 | 待决策 | Computer Use 自主操作 | 只保留研究结论。#71 与 #28 的能力不等于允许自主操作。 |

## 历史评估与交付快照

以下材料仅供追溯。日期下的“当前”“下一轮”和“未合并”均指当时状态，不能恢复任务或覆盖顶部排期。

## 2026-12-15 · 三阶段整改合入评估

当日合入评估。GitHub 复核 70 张议题，44 张已关闭，26 张开放。按标题，开放项为 P0 八张、P1 九张、P2 八张及待决策一张。状态与以下建议分开记录，合入代码不批量关票。各阶段的「未合并」描述是当时的交付快照。

| 建议顺序 | 议题 | 判断与下一步 |
| --- | --- | --- |
| 先查间歇失败 | #149、#141 | 全量测试并跑时上传拒绝提示再现 5 秒超时。分别记录请求、返回和提示时间后再判定瓶颈。消息阅读位置本轮通过，补测高负载下连续推送。 |
| 补用户侧证据 | #150、#70 | 可访问性树、Windows 控件名称及 200% 缩放有实测。还需屏幕阅读器实际听验及 5 位新人独立试用与次周回访，与工程排查并行。 |
| 核对关票条件 | #140、#143、#91、#92、#93、#100、#101 | 设置定位、按角色导航、文档稿次、授权分发及逐助手选模已有本机证据。先按各票验收清单复核，尤其区分合成冲突与真实并发、模拟协议与实际供应商。 |
| 再补能力与隔离 | #10、#73、#7 | 补跨客户和多机隔离、历史档案迁移、权限与记忆纠正，再验证普通助手和专业助手的工具授权。 |
| 专业场景单列 | #74、#76、#18 | 验证台账映射、只读采集模板、顾问试点。未取得现场数据前不作效果结论。 |
| 按需推进 | #4、#9、#35、#17、#24、#22、#20、#21 | 事项、研发回传与应用版本按需。同步先定契约再做恢复。续期运营和 macOS 独立排期。 |
| 待决策 | #135 | Computer Use 保持研究状态。 |

合入前复跑根级测试、类型检查与桌面构建通过，工作台 244 通过、1 项按平台跳过。消息轨迹通过。上传拒绝提示在不改断言和超时的条件下连续两轮单跑通过。独立 Chrome 对接本机宿主时，24 MiB 减一字节及正好 24 MiB 各上传一次，超出一字节未再发请求。这项边界验证不替代拒绝提示时序验证。

[第一阶段](acceptance/windows-phase1-1215.md) · [第二阶段](acceptance/windows-phase2-1215.md) · [第三阶段](acceptance/windows-phase3-1215.md) · [窄窗整改前](acceptance/ux-1215/group-before.png) · [窄窗整改后](acceptance/ux-1215/group-after.png)

## 2026-12-15 · 第三阶段本地候选

[Windows 体验与回退](acceptance/windows-phase3-1215.md) · [资料与来源专项](acceptance/windows-phase3-1215-c.md)。以第二阶段 5f67155 为基线。#100、#101 新增跨来源目录、收藏与菜单控制，#140 补齐建档与试聊，#141 优化聊天层次，#143、#10、#91–#93 补齐来源定位、返回及合成旧档隔离。#149、#150 增补原生拖框、操作尺寸和 Windows 辅助功能接口。并行联验的阅读位置和上传拒绝提示各出现一次失败，原样串行两轮通过，稳定性继续跟踪。真实读屏、跨机、跨客户和真人试用仍未验。#135 不启动。未推送、合并、安装或关闭票。

## 2026-12-15 · 第二阶段本地候选

[Windows 统一便携包实测与回退](acceptance/windows-phase2-1215.md) · [空间专项](acceptance/windows-phase2-1215-c.md)。#140 设置定位和恢复、#141 消息与同名计划、#143 通用与专业导航通过本机技术验收。第一阶段 #149 资料库旧场景已走通，#150 补齐主要页面点击范围，#10 增补目录恢复和断线清理。真实读屏、跨机、历史档案迁移和完整跨客户组合仍待验证。#70 独立跟进，#135 未启动。本轮未推送、合并、安装或关闭票。

## 2026-12-15 · 第一轮本地候选

[8 张票的实测范围、未验项和回退方式](acceptance/windows-phase1-1215.md)。新增 #149 与 #150 后本轮盘点共 70 张 issue，开放 26 张，其中 P0 八张、P1 九张、P2 八张、待决策一张。44 张历史关闭票保持原状。本轮仅本地候选，未合并、未安装、未关闭原票。先补资料库旧场景与 #150 读屏证据，#10 迁移与项目阶段单列。#135 保持待决策。

## 2026-12-14 · 全产品 UI/UX 审计与执行顺序

下表保留当日安排，当前以[开放票与排期](#开放票与排期)为准。下方按日记录保留当时状态。Windows 0.4.20 第一阶段通过[技术验收](acceptance/windows-ux-020.md)，含 #136、#137、#138、#139 和 #142。本批合入后共 68 张 issue，开放 24 张，已关闭 44 张，不含 PR。开放票为 P0 六张、P1 九张、P2 八张，另有一张待决策。

[26 项设计审计与规范](../apps/workbench/DESIGN.md) · [总控实测与截图](acceptance/ux-audit-1214/README.md) · [真人观察方案](../apps/workbench/tools/newcomer/README.md)

**优先依据**　先防止无意增权、错扣费、误派和恢复时重复执行，再减轻高频操作成本，最后扩展低频能力。优先级表示影响，开发顺序还取决于已有交付和依赖。前两行已完成本阶段改动。下一轮先复核 #100、#101 和 #91–#93 的剩余条件，接续 #140、#141、#143。

| 阶段 | 线程 A · 身份与模型 | 线程 B · 协作 | 线程 C · 资料与扩展 | 总控放行条件 |
|---|---|---|---|---|
| 先核风险与复用 | #136 分开恢复，给 #137 定选择数据与来源槽位 | #139 先复现待处理、已读和未知回执三种状态 | #91–#93 核对存档与未验条款，#10 标明切空间的失效条件 | 普通助手和专业助手分别验证；原权限不扩大。先认领公共选择器、通知与右栏代码，禁止三线各造一份 |
| 先做高频选择 | #137 统一组件与 #100、#101 的实际目录、快照联调 | #138 先做分工摘要与固定操作区，再接 #137；#139 断线恢复 | #142 先锁定稿件身份与预览模式，复用选择器的主次信息层级 | 两个同名来源、两位助手、三份同名稿，先能说清谁用谁的额度、材料发给谁、改哪份，再测失败重启 |
| 做完一整件事 | #140 搜索、A3 设置范围与 #73 最小创建 | #141 短答、用量与计划来源，#4 显式转事项仅按需 | #143 导航、目录、专业入口与 #7 工具授权，衔接 #10 | 从接入到创建、对话、回传、改稿全程不丢草稿，不新增无意事项。#73 的工具授权依赖 #7 和 #10 |
| 贯穿各阶段 | #70 新档案首聊与修复 | #70 无提示群协作、切回阻塞定位 | #70 找回旧稿与保留原稿修改 | 技术通过、真人试用与次周回访分列。#18 另招顾问。#135 等产品负责人决定 |

### 审计项归属

| 路径 | 对应任务 |
|---|---|
| A1–A7 | A1 → #70；A2、A3 → #140、#10；A4 → #100；A5 → #137、#101；A6 → #73；A7 → #136、#73、#7 |
| B1–B10 | B1 → #143、#10；B2、B4 → #138；B3、B5、B8 → #139；B6、B7、B10 → #141；B9 → #143、#4 |
| C1–C9 | C1–C3 → #91、#92、#93、#142；C4、C5 → #142；C6 → #7；C7、C8 → #10、#143；C9 → #143、#18、#74、#76 |

## 2026-12-13 · Windows 0.4.19

[#72 定时执行](https://github.com/weitongxucc-dev/daily/issues/72) 和 [#28 本机运行页验收](https://github.com/weitongxucc-dev/daily/issues/28) 已通过[同包 DeepSeek 联验](acceptance/windows-routines-019.md)。[#70 首次使用](https://github.com/weitongxucc-dev/daily/issues/70) 完成技术回归，真人样本 0，待五位新人初试和次周回访。

## 2026-12-13 · Windows 0.4.18

[#71 限时取材](https://github.com/weitongxucc-dev/daily/issues/71)、[#8 来源回查](https://github.com/weitongxucc-dev/daily/issues/8)、[#12 指定稿次导出](https://github.com/weitongxucc-dev/daily/issues/12) 已通过[同包技术验收](acceptance/windows-source-018.md)。范围为 Windows 网页与记事本只读、本地授权知识库、Markdown 和 Office 导出。#70 真人试用、#28 项目运行另行验收。

## 2026-12-13 · Windows 0.4.17

[#94 网页取材](https://github.com/weitongxucc-dev/daily/issues/94) 与 [#8 来源回查](https://github.com/weitongxucc-dev/daily/issues/8) 的网页部分已通过[Windows 便携包联验](acceptance/windows-web-017.md)。下一步先把 #8 的文件和网页引用统一，再接 #12 固定版本导出。#71 页面操作、#28 项目运行独立跟进。#70 真人试用可与技术迭代并行。

## 2026-12-13 · Windows 0.4.16

[#118](https://github.com/weitongxucc-dev/daily/issues/118) 已通过[HTML 原稿双助手实机验收](acceptance/windows-html-016.md)。右栏按版本预览同包资源，圈选元素、区域后逐条勾选分发、接受或拒绝并另存。#94 外网取材、#28 项目运行与 #71 页面操作独立验收，#70 真人试用仍单列。

## 2026-12-13 · Windows 0.4.15

[运行轨迹 #113](https://github.com/weitongxucc-dev/daily/issues/113) 与 [并行会话 #75](https://github.com/weitongxucc-dev/daily/issues/75) 的[同包技术验收](acceptance/windows-trace-015.md)记录真实模型和可控故障的边界。早期轮次表保留原排期。#70 的真人走查单独跟进。

## 2026-12-13 · Windows 个人试点反馈优先处理

[体验总验收 #108](https://github.com/weitongxucc-dev/daily/issues/108) · [工作台设计规范](../apps/workbench/DESIGN.md) · [61 条逐项用例](design/mira-61.md)。[Windows 0.4.14 技术验收与截图](acceptance/windows-office-014.md)已覆盖 #105、#106、#107 和 #108 的技术范围。#70 五人初试和次周回访保留开放。下表记录本轮验收标准。

| 顺序 | 问题与负责人建议 | 总控收件标准 |
|---|---|---|
| P0 先处理 | [#105 澄清与交稿分开](https://github.com/weitongxucc-dev/daily/issues/105) · 消息与状态 | “输出成 .md”能承接原话题，缺信息只问一句，无长建议、假文件、假验收 |
| P0 紧随 | [#106 生成主稿自动打开右栏](https://github.com/weitongxucc-dev/daily/issues/106) · 文档与分工 | 依赖 #105 识别真实交稿。前台直读，后台不抢，旧稿可回，常驻会话按钮退出主路径 |
| P1 可并行 | [#107 左上角切空间](https://github.com/weitongxucc-dev/daily/issues/107) · 工作台与身份 | 当前身份、最近空间、所有空间与新建分层，配合 #10 复查边界，不修改用户已有空间 |

#100、#101、#73 的引擎、模型和推理强度三项常显，#75 的一行进度、公开摘要及流式干预，#91–#93 的原稿、批注和分工均纳入 #108。用《科学的春天》在同一包走完三线，#70 真人试用独立记录。

> 2026-12-13 · [Windows 0.4.13 真实 DeepSeek 联验](acceptance/windows-live-group-document.md)覆盖 #91、#92、#93、#100、#101 的群内选模、双助手流式分工、汇总与右栏批注修订。后续保留 #70 真人试用，按第二轮安排继续。下列 12 月 12 日计划和数量保留为开工记录。

> 2026-12-12 · [0.4.12 选段改写](acceptance/0412-selection.md)支持右栏 Markdown 正文选段、助手改写、逐条对照、接受和拒绝，以及保存私有修订稿。仅涉及个人和空间公开的 Markdown 正文，未覆盖封闭群、Office 或多人协同审阅。

> 2026-12-12 · [0.4.11 实测写作和改稿](acceptance/0411-live-writing.md)覆盖私信实时排版、同稿转存、右栏编辑和指定副本续写。自动取稿只覆盖紧邻的普通私信正文。跨话题和多版本歧义仍需显式选稿。

> 2026-12-12 · [0.4.10 Windows 验收](acceptance/0410-side-reader.md)覆盖右栏阅读与编辑、普通问答的增量显示、桌面内置网页。文件预览不代表完整 Office 编辑，网页查看不代表助手已能接管浏览器。

2026-12-12 · [蓝图](product-blueprint-v1.md) · [主 PRD](product-requirements.md) · [专业场景](../consulting-problem-delivery-prd.md) · [上轮验收和历史安排](issue-roadmap-pre-v2.md)

## 2026-12-12 开发顺序（历史快照）

**先交付能在真实群聊中用起来的文档协作，再让每个助手都能选对模型。** Windows 用户从聊天开始，能找助手、确认分工、核对依据、修改和找回成稿。全程允许零正式事项。需要客户签收时才进入 FDE 流程。

复核 53 张 issue，已关闭 26 张，开放 27 张（P0 为 6 张、P1 为 13 张、P2 为 8 张）。下表保留 GitHub 现有级别。轮次表示建议开工顺序，同一轮可并行。各轮以正式工作台中的用户操作和可核对的结果为验收依据。

| 顺序 | 工作范围 | 进入下一步的依据 |
| --- | --- | --- |
| 现在 · 文档收尾 | #91 → #92 → #93，同一构建复核 | 用真实 DeepSeek 完成[《科学的春天》](acceptance/document-collaboration-plan.md)两助手分工。核对授权、逐条取舍、缺失反馈、重启、固定定稿和下载。保留失败记录。 |
| 同步观察 · #70 | Windows 首次使用者，立即准备，稳定构建到位就开始 | 记录首次求助、用时、能否发现未读材料、独立拉群与找回成稿、次周复用。已有工具，[试点记录](https://github.com/weitongxucc-dev/daily/issues/70)仍是 0 位真人。等待次周回访期间继续开发。 |
| 第一轮 · 模型 | #100 接入供应商和模型，#101 开发私信与群内选择器。两线按同一份模型目录并行开发。提前验证 #10 的身份边界和 #75 的发送时配置 | 用户不用记模型 ID 即可完成首次对话。两名助手可用不同模型。切换仅影响后续消息，停用或撤权后不改用另一付款来源。 |
| 第二轮 · 助手与会话 | #10 空间隔离、#75 并行与恢复、#7 工具授权并行。#73 先做角色配置，等前三项到位后验真实能力 | 从空白档案建一个日常助手，拉群分工，至少两个引擎实测插话、取消和重启。检查谁接手、用什么模型、做了什么、结果回到哪里。 |
| 第三轮 · 网页与材料 | #94 网页选段、#8 来源回查、#12 按版导出并行。#94 与 #8 用同一份来源记录 | 打开两个网页，从其中一个选段带回原聊天，发送前可取消。引用可回原处，定稿与内部新稿分开导出。 |
| 第四轮 · 可执行工具 | #71 浏览器与桌面操作、#72 定时任务、#28 工作区运行页面 | 授权和停止可验证，断线或错过时间不重复执行。网页阅读、助手操作和本地服务分开验收。 |
| 专业线 · 按真实项目推进 | #74 台账、#76 企业接入、#18 顾问试点 | #74 有第二份台账即可提前做。#76 等 #7、#8 和授权数据源。#18 现在可约顾问与记录基线，有试点便启动，不必等第四轮。客户签收与业务改善分开记录。 |
| 条件触发 · P2 | #4、#9、#35 按团队需求；#17 → #24 空间同步；#20 → #21 Mac；#22 商业化 | 不占用前三轮的固定人手。具备对应用户、设备、授权或发行计划再排。 |

### 三条线的回执与下一轮分工

三条原执行线已接单。#100、#101 以 571ba4c 为共同起点，分别向 integration/windows-model-selection 提交草稿 PR。三线独立验收固定版本的 #99，模型功能不混入文档候选包。各线交回提交、截图、测试命令和未测项，由总控统一复核。

| 执行线 | 本轮证据 | 下一轮任务 | 交回总控的实证 |
| --- | --- | --- | --- |
| 一线 · 原 #91 | [阅读器 #96](https://github.com/weitongxucc-dev/daily/pull/96) 修复正文和源码错位，按实际可视段落断言 | **#100 供应商与模型管理**。在宿主保存凭据，提供连接校验、发现或手填模型、模型实测、启停与授权。给二线提供脱敏的可用模型列表 | 区分取得列表、鉴权成功和模型真能应答。测试失效凭据、重复接入、不可用模型与跨空间不可见。 |
| 二线 · 原 #92 | [草稿 #98](https://github.com/weitongxucc-dev/daily/pull/98) 和 [集成 #99](https://github.com/weitongxucc-dev/daily/pull/99)，私人续稿 v2 保留原定稿 v1 | **#101 聊天和群组选模**。先用一线约定的数据开发。助手有默认模型，私信可覆盖，群内逐助手指定。只展示支持的推理档位和确实可用的费用来源 | 改写作助手的当前模型，不改变研究助手、另一个话题和已排队消息。允许恢复默认。未配置时从输入区直达设置。 |
| 三线 · 原 #93 | [批注 #97](https://github.com/weitongxucc-dev/daily/pull/97) 和独立同稿回归，确认第三条未授权意见未分发 | **先验 #99，再验模型全链路**。使用现有可用引擎和合成作文跑真实服务。之后用一、二线的正式入口复跑，继续 #75 的双引擎验收 | 记录每位助手的请求模型、实际上报模型、已知用量和失败原因。未报告写未知。重启、取消、额度不足、服务停用时不重复派发或静默换源。 |

**总控验收与合并顺序。** [#95](https://github.com/weitongxucc-dev/daily/pull/95) 仅更新计划，可单独评审。main 核对点为 74c1531。[#99 的 Windows 记录](https://github.com/weitongxucc-dev/daily/blob/571ba4cf5d92a8457609d8cf7866252b2a35b0f0/docs/acceptance/document-workbench-integration.md)对应 571ba4c，已包含 #96、#98、#97；三份分支不再逐个合回 main。独立联验最初跑在 723b8d0，集成线在最终包复跑，同稿与五套界面回归通过，工作台 170 项通过、1 项跳过。助手回复使用本地协议测试替身，在线多 Bot 仍待验。复核在线结果、权限、原文一致性及截图后，只合已验的集成提交，再核对 main 与安装包，按票验收并处理关联草稿。Mac 草稿 [#49](https://github.com/weitongxucc-dev/daily/pull/49) 继续暂缓。

**避免重复开发。** #2 已证明指定引擎能调用真实服务，未覆盖供应商目录或会话选模。#69 已验证群分工，#93 补的是逐条意见及用户取舍。#32 的跨宿主派单不代替 #24 的空间同步。#25、#26 的排版、消息密度与过程反馈作为每次界面回归条件。若 #70 再现首次使用被阻断，优先修复再扩展功能。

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

## 已关闭票的保留范围

| 编号 | 原任务 | 本次判断 |
| --- | --- | --- |
| [#136](https://github.com/weitongxucc-dev/daily/issues/136) | A7 恢复模型不扩大现场权限 | [0.4.20 同包复测及边界](acceptance/windows-ux-020.md) |
| [#137](https://github.com/weitongxucc-dev/daily/issues/137) | A5 统一视觉识别与选模组件 | [0.4.20 同包复测及边界](acceptance/windows-ux-020.md) |
| [#138](https://github.com/weitongxucc-dev/daily/issues/138) | B4 分工摘要与确认 | [0.4.20 同包复测及边界](acceptance/windows-ux-020.md) |
| [#139](https://github.com/weitongxucc-dev/daily/issues/139) | B3/B5/B8 待处理与安全恢复 | [0.4.20 同包复测及边界](acceptance/windows-ux-020.md) |
| [#142](https://github.com/weitongxucc-dev/daily/issues/142) | C1–C5 交付卡、右栏与网页边界 | [0.4.20 同包复测及边界](acceptance/windows-ux-020.md) |
| [#71](https://github.com/weitongxucc-dev/daily/issues/71) | 浏览器与桌面工具按任务授权、暂停接管并回到话题 | 见 [0.4.18](acceptance/windows-source-018.md) |
| [#8](https://github.com/weitongxucc-dev/daily/issues/8) | 统一研究资料、网页与知识库的导入和来源回查 | 见 [0.4.18](acceptance/windows-source-018.md) |
| [#12](https://github.com/weitongxucc-dev/daily/issues/12) | 导出指定版本的文档和表格，保留来源与审核状态 | 见 [0.4.18](acceptance/windows-source-018.md) |
| [#94](https://github.com/weitongxucc-dev/daily/issues/94) | 网页材料回到当前对话 | 见 [0.4.17](acceptance/windows-web-017.md) |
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
| [#118](https://github.com/weitongxucc-dev/daily/issues/118) | P0 · 在右栏按原版审阅 HTML，圈选元素和区域，交给多个助手逐条修改与验收 | 保留[已验范围](acceptance/windows-html-016.md)，界面变化后复测。 |
| [#113](https://github.com/weitongxucc-dev/daily/issues/113) | P1 · 从聊天回复追到多助手并行时间线、工具调用与实际用量 | 保留[已验范围](acceptance/windows-trace-015.md)，界面变化后复测。 |
| [#108](https://github.com/weitongxucc-dev/daily/issues/108) | P0 · Daily 工作台体验总验收：选模型、看分工、收成稿、切空间 | 保留[已验范围](acceptance/windows-office-014.md)，界面变化后复测。 |
| [#107](https://github.com/weitongxucc-dev/daily/issues/107) | P1 · 左上角就地切换空间，分开当前身份、最近空间与创建入口 | 保留[已验范围](acceptance/windows-office-014.md)，界面变化后复测。 |
| [#106](https://github.com/weitongxucc-dev/daily/issues/106) | P0 · 当前对话生成文档后自动在右栏读稿，移除常驻「查看工作会话」 | 保留[已验范围](acceptance/windows-office-014.md)，界面变化后复测。 |
| [#105](https://github.com/weitongxucc-dev/daily/issues/105) | P0 · 澄清与交稿分开，移除会话里自动拼出的长建议 | 保留[已验范围](acceptance/windows-office-014.md)，界面变化后复测。 |
| [#75](https://github.com/weitongxucc-dev/daily/issues/75) | P1 · 会话并行、插话和故障恢复按实际引擎显示 | 保留[已验范围](acceptance/windows-trace-015.md)，界面变化后复测。 |
| [#72](https://github.com/weitongxucc-dev/daily/issues/72) | P1 · 自然语言定时任务预览、停用和错过执行的恢复 | 保留[已验范围](acceptance/windows-routines-019.md)，界面变化后复测。 |
| [#69](https://github.com/weitongxucc-dev/daily/issues/69) | P0 · 从助手团拉群，按话题确认分工并汇总多 Bot 成果 | 按原票保留验收范围。 |
| [#68](https://github.com/weitongxucc-dev/daily/issues/68) | P0 · 直接发送未转写原件时标出缺失内容并在原话题续办 | 按原票保留验收范围。 |
| [#67](https://github.com/weitongxucc-dev/daily/issues/67) | P0 · 普通群消息经确认交给助手，复核留在原话题 | 按原票保留验收范围。 |
| [#66](https://github.com/weitongxucc-dev/daily/issues/66) | P0 · 新空间从日常助手开始，FDE 团队按需加入 | 按原票保留验收范围。 |
| [#28](https://github.com/weitongxucc-dev/daily/issues/28) | P1 · 从会话验证工作区内运行的网页并回传观察 | 保留[已验范围](acceptance/windows-routines-019.md)，界面变化后复测。 |
| [#23](https://github.com/weitongxucc-dev/daily/issues/23) | P0 · 会议与访谈的本地转写配置、自检和原话题恢复 | 按原票保留验收范围。 |
