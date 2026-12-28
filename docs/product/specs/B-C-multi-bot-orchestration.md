# B / C · 多 Bot 编队、语义分工、并行干预与团队合稿

- **状态**：已定稿（轨迹级规格；`B3` 详见 [B3-dispatch-and-acceptance.md](B3-dispatch-and-acceptance.md)）
- **所属总纲**：[prd.md](../prd.md)（B / C 组、第 4 节）· [data-and-api.md](../../data-and-api.md)（第 3、4.1 节）· [methodology.md](../methodology.md)

## 1. 任务边界（含单点 10 问）

- **真实场景（问 1）**：1–2 名 FDE 面对客户“报销审批太慢，想做套新审批系统”的诉求，需要**只交代一次目标**，就指挥一支各司其职的 Bot 团队（4 类核心职责常驻 + 自由自建专职 Bot）并行调查、独立反证/复核并合成一份可直接用于决策的报告——而不是自己开 6 个聊天窗口反复搬运上下文和拼文档。
- **覆盖范围（问 2）**：`B1` 目标委派、`B2` 语义拆解与依赖编排、`B4` 团队执行总览（Fleet Monitor）、`B5` 运行干预与人工接管、`B6` 跨 Bot 定向询问与异步续办、`C1` 成果版本交接、`C2` 独立复核、`C3` 分歧裁决、`C4` 团队合稿、`C5` 事件驱动型交付跟进助手（Babysitter 模式）。
- **4 种一等协作语义**：所有跨 Bot 互动必须显式声明 **`Consult`（咨询，只答不擅自干） / `Work`（委派，执行交成果） / `Notify`（通知，知会不建子任务） / `Review`（独立复核，禁自批）**。
- **常驻主控 `Fdeer` 边界（3 条安全螺丝）**：① 首页状态数字与待办骨架由 `daily-host` **0 Token 毫秒直出**，`Fdeer` 仅对话或定时汇总按需推理；② 跨项目仅读脱敏状态摘要，深度合稿留在单项目隔离会话；③ 高危审批/规则冲突/范围变更由程序硬直通，`Fdeer` 仅排序写建议、无权私吞或代批（且不可用时看板与专职 Bot 照常运转）。
- **核心纠偏（消除旧源码三大硬伤）**：
  1. **彻底去除关键词/正则分工**（消除 `team-suggestion.js` 遇到“不要写成稿”仍把写作 Bot 排第一的问题）；
  2. **保留各 Bot 在显式授权范围内的专业能力**（彻底消除 `team-runs.mjs` 一刀切写死 `tools: [], memory: "", skills: [], repository: null` 的矛盾）；
  3. **预算耗尽不再死锁汇总**（保留已交稿，支持追加预算授权一键继续汇总）。
- **完成终点（问 7）**：FDE 拿到一份经过分工、调查、质疑、独立复核和汇总的**单一团队成果稿**（各章节标明来源 Bot 与证据版本，保留未决分歧与未覆盖范围）。

## 2. 统一活样本（6 Bot 协同诊断演练）

- **FDE 目标**：「明天给财务一份三笔退单（`BX-0681 / 0682 / 0683`）时差核对诊断报告，分开算写入与通知延迟，挑出其他可能解释，先交我复核，未经确认不发客户。」
- **参与编队**（按独立任务切片并行，共享契约与汇聚按依赖顺序执行）：
  - `主笔/总控 Bot`（规划与协调）→ 拟定分工草案 → 等待全部前置完成后合稿；
  - `纪要 Bot` & `取证 Bot`（并行，无依赖）→ 分别产出原话/承诺与三笔脱敏时间记录；
  - `计算 Bot` & `反证 Bot`（依赖取证产出，彼此并行）→ 计算 `BX-0681` 写入 2 秒、等待通知 478 秒；反证质疑“收到通知是送达还是已打开？两套时钟是否对齐？另两笔是否同因？”；
  - `复核 Bot`（独立审查，禁止自批）→ 独立重读原始时间记录复算并核验授权边界；
  - **额外反例输入**：「不要写成稿，只要对比分析两个方案。」

## 3. 从入口到重开的逐动作规则

| 模块 | 前置状态 | 动作或系统事件 | 界面变化 | 数据读写与权限不变量 | 失败、取消与恢复 |
| --- | --- | --- | --- | --- | --- |
| **B1** 目标委派 | 对话、会议或看板卡片 | 卡片正面默认 1 位主责 Bot 单兵直跑；当任务复杂时，可在执行者下拉选择 **`👥 多助手协作（由规划助手牵头）`**（或直接从对话/会议发起团队委托）并填入目标、材料范围、截止时间、预算上限与停机策略 | 在卡片内生成极简可编辑委托草案（**未点确认前绝不派工**）；若信息缺失只问最关键缺项 | 持久化 `Delegation {delegationId, projectId, goal, scopeDocs[], budget, stopPolicy, revision}` | 取消不建运行；重复点击确认返回同一 `delegationId` |
| **B2** 语义拆解与依赖 | 委托草案打开 / 卡片点「开始执行」 | 总控/规划 Bot **调用真实 Harness/结构化输出**生成子任务、主责、复核人、先后依赖与每名 Bot 拟携带的能力清单 | **卡内先给出 3–4 行极简分工草案**（谁负责哪块、保留哪些已获准记忆/技能/工具、谁做独立复核；**严禁要求用户手工拖拽画 DAG 流程图**），FDE 看一眼点「确认开工」即并行执行、独立复核并交回团队合稿 | **禁用关键词正则加权**；检测循环依赖、缺输入与重复分支；**强制显式列出并继承各 Bot 在本项目已获授权的 `memory / skills / tools / repository`**（未获批项仍隔离） | 遇到否定要求（“不要写成稿，只要对比分析”）必须识别为分析型分工而非写稿；模型失败保留手填分工入口 |
| **B2 / 预算** | 运行中（如 2 执行 + 1 汇总，预算 3） | 某步骤失败后重试耗尽预算（`used === budget`），但前置稿件已全部完成 | 状态显式显示 **`预算已用完 · 保留已交稿，待追加授权`**（不再死锁卡死），并给按钮 **`[追加预算并继续汇总]`**；**单 Bot 触及预算帽只暂停该 Bot/该卡，绝不锁死整张看板**（以 OpenMausBot `dispatcher.ts` 为戒） | 写入新的授权额度记录 `budgetDelta + actorId + at`，保留已完成步骤结果不重跑；支持按订阅/API/估算/本地口径记账 | 取消追加则保持已交稿可独立下载/查看 |
| **B4** 团队执行总览 | 后台多个委托并行 | 打开全局/项目「执行总览」 | **一屏汇总全部在跑 Bot**：所属项目、当前步骤、等待根因（`等授权 / 等上游 / 报错 / 长时间未回报(unknown)`）。**相同阻塞合并呈现** | 只读投影自 `Assignment / Run / TraceSpan`，状态停滞超时须显示「最后回报时间 · 未知」 | 切走或关闭桌面窗后宿主继续维护状态；重开恢复同一视图 |
| **B5** 运行干预与接管 | 某步 `running` 或 `queued` | FDE 点击 `补充指令 (Steer)` / `暂停` / `终止单步` / `改派替补 Bot` / `人工接管` | 原位显示干预结果与交接摘要（已完成步骤、已核实证据、待查回执、草稿）；**人工接管期间直接拒绝 Bot 动作排队**（防积压命令覆盖手改）；**用户叫停后严禁其他 Bot 偷偷重新派发** | 签发新租约并使旧执行者写回资格失效；**跨引擎切换自动降权回 `ask`**（借鉴 OpenMausBot `modelSwitchNeedsAsk`）；**已生效外部动作不重做，在途未知副作用先对账** | 旧执行者迟到返回的结果仅留存为历史记录，**严禁覆盖**接替者稿件 |
| **C1** 成果交接 | 上游步骤完成 | 上游提交指定版本的成果卡（`artifactId + version + scope + uncovered[] + evidenceRefs[]`） | 下游步骤收到带版本的输入引用卡片（**无需 FDE 复制粘贴聊天文本**） | 校验权限与格式；下游记录明确接收的 `inputVersion`；**依赖绑定上游成果版本号**——上游 `#42` 重开则下游 `#44` 自动退回等待/标过期；**客户退回同类缺陷先挂回原责任项 `#42` 由原开发 Bot 修，`#44` 专做独立复验** | 重复交接不重复开下游任务；上游更正版本时保留旧接收记录，仅标受影响下游 `needs_review` |
| **C2** 独立复核 | 存在主稿或计算结果 | 指派独立审查 Bot 从**原始证据**重算与核对授权（最多 N 轮 + 超时封顶） | 产出**原生结构化**逐项核验清单：`已核实 / 冲突 / 证据不足 / 未覆盖`（**严禁正则读第一行 `^pass` 判通过**） | **硬规则：禁止作者自批**；缺少某份原件权限时须明示「未核实」，严禁伪装通过 | 发现错误（如把 2 秒入库写成 8 分钟）阻断合稿放行并精准退回对应责任 Bot |
| **C3** 分歧裁决 | 两个 Bot 或证据相互矛盾 | 系统并列展示双方主张、各自依据、适用范围与受影响下游任务 | 给授权 FDE 提供选项：`采用 A 口径` / `采用 B 口径` / `并列保留双方口径` / `暂缓补证` | 决策记录 `decisionId + actorId + rationale`，仅解冻或更新受影响的结论分支 | 驳回或暂缓时保留原异议，严禁AI 强行粉饰成“已达成一致” |
| **C4** 团队合稿 | 前置稿件已接收且通过复核 | 主笔/汇总 Bot 合并为**单一团队交付稿**，每节保留贡献 Bot、来源版本与证据锚点；支持对单节点击 `[定向退回给某 Bot 重做]` | 展示统一成稿 + 侧边「贡献与分歧来源」折叠区；退回仅重跑被点名 Bot，其余已确认章节锁定不动 | 保护用户手工编辑段落（更新上游时生成合并差异，**严禁静默覆盖人改内容**） | 校验“是否与表格核算冲突”不得依赖脆弱正则，交结构化核对 + 复核 Bot 独立验证 |
| **B6** 跨 Bot 互问与续办 | Bot 执行中遇未落盘背景缺口 | 调用 Daily 本机宿主内置的 **6 个 `AgentMail` MCP 工具**（`daily.ask_peer / read_inbox / reply / get_evidence / submit_artifact / request_review`），支持 `botId` 长期身份与 `sessionId` 临时会话双寻址、反向优先问委托方、文件租约防并发踩踏与 `later` 定时唤醒 | 发问后原步骤进入检查点挂起并释放槽位（`waiting_for_peer`）；卡片与轨迹展示待答/已答摘要，无需 FDE 传话 | **强制安全熔断与防失控护栏**：① 严格 `projectId` 围栏（禁跨客户互问）；② `maxHops <= 2` + 单卡预算上限 + 超时升级 FDE；③ 无证据口头答复标 `unverified_peer_note` 禁升格图谱；④ 全入 `E4` 轨迹；⑤ `origin` 出身透传防洗白；⑥ 拦截双向交叉死锁；⑦ 抑制“收到/好的”纯状态回复唤醒 | 回信或超时后自动续接并核对挂起期间上游变更；超过跳数/预算、交叉死锁或跨项目请求硬拦截并转 FDE |
| **C5** 事件驱动跟进助手（Babysitter） | PR 待 CI/审查、客户待补资料或上线后待回访 | 将长等待事项移交常驻跟进助手；等待期由确定性事件/Webhook/定时规则监听（**0 模型 Token 消耗**），仅在失败、冲突、客户回复或决策点唤醒模型 | 事项卡片显示「跟进中 · 最后检查时间」与唤醒原因，不刷屏打扰；需人决断时推送收件箱 | 通信/已读状态绝不替代真实任务完成或验收通过；断连超时标 `unknown` | 重启后从持久化订阅恢复，不丢待盯事项、不重复触发已生效外部动作 |

## 4. 最小对象与不变量
- `Delegation`: `{ delegationId, projectId, goal, budget, used, stopPolicy(pause|continue), status(draft|active|budget_paused|failed|completed|canceled|revoked) }`
- `TeamStep`: `{ stepId, delegationId, botId, roleRev, capabilitySnapshot{memoryRefs, skillRefs, mcpGrants, repoGrant?}, dependsOn[], status, activeAssignmentId, acceptedArtifactVersion?, manualEditsProtected }`
- `ArtifactHandoff`: `{ handoffId, fromStepId, toStepId, artifactId, version, status(offered|accepted|rejected|stale), note? }`
- `ReviewVerdict`: `{ verdictId, targetArtifactVersion, reviewerBotId | reviewerUserId, checks[{item, status(verified|conflict|insufficient), evidenceRefs[]}] }`
- `AgentMessage`: `{ messageId, projectId, fromBotId, fromSessionId, toBotId?, toSessionId?, threadId, hopCount, status(sent|replied|expired|escalated), evidenceGrade(anchored|unverified_peer_note), fileLeaseScope?, traceId }`（硬约束：`projectId` 同域围栏、`hopCount <= 2`、`unverified_peer_note` 禁升格图谱、消息态 ≠ 任务完成态）
- `EventWatcher`: `{ watcherId, projectId, itemId, targetType(pr_ci|client_reply|post_launch_metric), triggerRule, wakePolicy(on_failure_or_decision), lastCheckedAt, status(watching|woken|paused|unknown) }`（等待期 0 Token 消耗，重启从持久化订阅恢复）

## 5. 四路径验收用例与对抗反例

| 路径 | 操作步骤 | 预期可观察结果 |
| --- | --- | --- |
| **正常完成** | 发起 `BX-0681` 6 Bot 协作 → 确认分工（核对各 Bot 携带已授权 Skill/记忆/图谱 MCP）→ 全链跑通 | FDE 无需搬运消息即收到单一诊断报告：区分写入 2 秒与通知等待 478 秒、附反证追问与复核清单，每节可反查原证据与执行 Bot。 |
| **反向核对** | 从报告任一数字点回 → 汇总步骤 → `计算 Bot` 交接版本 → `取证 Bot` 原始脱敏记录 → 审批范围 | 整条版本链严格一致，无断链。 |
| **异常恢复** | ① 预算设为 3，模拟一次失败重试耗尽后两名执行 Bot 均交稿；② 计算 Bot 故意把入库延迟写成 8 分钟；③ 改派中途失效的 Bot | ① 出现「保留已交稿 · 追加预算继续汇总」，追加 1 次后无缝完成合稿不重跑前置；② 独立复核 Bot 拦下并退回重算；③ 接替者拿到已核实证据，旧 Bot 迟到稿不覆盖新稿。 |
| **修改重开** | 对主稿第 2 节手工补充人工说明，随后仅退回「反证 Bot」重做并再次合稿；重开应用 | 人工说明完整保留；仅反证相关段落提示更新差异；其余章节与旧版 v1 完好可查。 |
| **对抗反例（假成功暴露）** | ① 输入「不要写成稿，只要对比分析两个方案。」；② 给取证 Bot 配置专用核对 Skill 与只读图谱 MCP 后编入群分工；③ 尝试让撰写 Bot 自己充当独立复核人 | ① **严禁**误推荐写作 Bot 为主责写草稿；② 轨迹证明 Bot **真实加载**了已授权 Skill/MCP（未再被清空）；③ 系统硬拦截自批。 |
| **跨 Bot 零传话与熔断反例** | ① 本机 Claude Code 调研 Bot 与 Codex 开发 Bot 通过 `AgentMail` MCP 触发询问、挂证、挂起释放槽位与回信续办；② 模拟跨 `projectId` 询问与 >2 跳循环；③ 返回无原始证据的口头答复 | ① FDE 全程不传话即完成问答、核证与续办，`E4` 轨迹完整留痕；② 跨客户或超过 2 跳请求硬拦截并升级 FDE；③ 无证据答复标 `unverified_peer_note`，严禁自动写入已确认企业图谱。 |
