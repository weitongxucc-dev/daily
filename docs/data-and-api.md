# 数据模型与接口契约 (data-and-api.md)

> 原则：代码能自证的字段绝不手抄；本文件维护**单一事实源路径指针**、**五类状态分类**、**跨系统唯一权威**与**核心业务不变量**。上游依据：[docs/product/prd.md](product/prd.md)。

## 0. 单一事实源指针（改结构必查此处）
- **共享契约与类型**：`packages/contracts/src/`
- **新核心持久化方案（待建，见 [ADR-004](decisions/004-retire-legacy-code-and-rebuild-core.md)）**：SQLite（原旧版 `apps/workbench/model.mjs`、`host.mjs` 与 `public/` 已封存于保护标签 `archive/pre-code-cleanup-2026-12-27`）
- **产品总纲与 67 项功能范围**：[docs/product/prd.md](product/prd.md)

---

## 1. 五类状态分类（禁止混为一谈）

| 类别 | 含义 | 不一致时的规则 |
| --- | --- | --- |
| **权威（Authority）** | 定义该事实的唯一持久记录，仅所属写入方能改 | 按定义它说了算 |
| **投影（Projection）** | 由权威确定性算出的可丢弃派生视图（如看板列、泳道汇总、搜索索引、时间线） | 丢弃并从权威重建 |
| **缓存（Cache）** | 为速度保留的临时副本，带失效条件 | 不可单独回答安全/权限/审批问题；失效即重读权威 |
| **快照（Snapshot）** | 某时刻冻结的不可变历史记录（如确认时的原话、交付包 v1、审核后的 Context Package、运行时的输入清单） | 源对象修改后**绝不回写快照** |
| **观测（Observation）** | 外部系统/运行体上报的“实际在跑什么”（如 GitHub CI 状态、部署平台运行版） | 不覆盖期望状态；过期/断连时必须标注最后核对时间 |

---

## 2. 跨系统字段唯一权威来源

| 业务对象 | 权威来源 | Daily 可发起的动作 | 什么事实可以推进状态 |
| --- | --- | --- | --- |
| 客户问题、范围、AC、责任、企业图谱、客户签收 | Daily 业务库与授权凭证 | 确认、退回、追加范围、签收 | 指定人员对指定版本的决定 |
| 研发事项（Issue） | 关联后标题、正文、标签、开关以 GitHub Issue 为准；Daily 持有内部负责人、依赖、Bot 分配与客户问题关联 | 创建、导入、评论、申请修改、关联 | API 成功回执或远端重新读取的当前值 |
| 开发看板 | 阶段由执行、PR、检查等真实事实推导；迭代与优先级由项目选定唯一维护方 | 选入迭代、派工、提请复核、筛选 | 真实底层动作完成（GitHub Projects 可选镜像） |
| 执行与终端 | 本机或远端执行节点（Harness） | 执行、停止、续接、接管 | 含运行编号、进程状态、输出序号与退出码的记录 |
| 代码与审查 | Git 仓库及 GitHub PR | 查看、提交、推送、提审、申请合并 | 远端确认合并到约定分支并附最终集成 SHA |
| 构建与检查 | GitHub Actions 或客户 CI | 查看失败、申请重跑、触发构建 | 必需检查对应正确提交 SHA，制品摘要匹配 |
| 部署与运行 | 客户发布系统与运行监控 | 申请试用、上线、暂停、回滚 | 目标环境返回实际运行摘要并通过健康与业务冒烟 |

---

## 3. 跨功能必须互查的 6 组业务关系

| 关联 | 核对对象 | 修改与重开规则 |
| --- | --- | --- |
| **当前作用域** | 团队、项目、会话、轮次、资料 ID 与版本 | 标签、实际读取与新产物必须同属一范围；改绑只影响后续轮次，旧轮冻结原归属 |
| **会议与事项** | 会议 ID、发言 ID、原音时间戳、确认动作、事项 ID | 保留确认时原承诺快照，另查现任负责人与最新状态；改分类不断掉已建任务 |
| **建议与执行** | 来源、提案/请求版本、确认人、决定、执行回执 | 原始事实、AI 建议、人的同意、系统执行四者独立可查；重试先查原请求号 |
| **问题与验收** | 问题、样本、标准版本、执行证据、验收轮次与意见 | 完成与验收分离；复验保留旧轮次结论，未覆盖场景不自动通过 |
| **文件与交付** | 生成会话与步骤、文件版本、交付批次、接收回执 | 新编辑不覆盖旧运行；每次对外交接锁定一版，可重新打开原接收版 |
| **知识与复用** | 原出处、可读片段、版本、可见范围、审阅结果 | 私人引用不自动公开；底层来源变更须标出受影响的图谱节点与待复核判断 |

---

## 4. 最小核心数据模型（12 个统一工作对象）

所有关联一律使用**稳定唯一 ID**（禁止用名称、简称、数组下标或列表位置做关联键）。

> **统一权威铁律（消除看板 / Bot 队列 / 审批多套账断点）**：`事实`、看板、Bot 工作队列、常驻主控 **`Fdeer`** 首页控制室、轨迹与交付视图，一律投影自同一套 SQLite 核心工作对象底座（12 基础对象：**`Bot` · `WorkItem` · `Assignment` · `WorkStep` · `Run` · `Dependency` · `AgentMessage` · `Artifact` · `Review` · `Decision` · `Acceptance` · `ToolAttempt`**，并按需扩展下述 `FactOverviewBlock`、`Discussion / CharterDraft / DissentChallenge` 立项与事实概览契约）。`Fdeer` 记忆严格分为 4 层（个人偏好 / 全局脱敏状态摘要 / 按 `projectId` 隔离项目上下文 / 按任务动态加载上下文），严禁跨客户混读原件。

### 4.1 现场业务、Bot 与协作层
| 实体 | 关键字段 | 关键约束 |
| --- | --- | --- |
| `TeamSpace / Project` | `teamId, projectId, kind(folder\|book), ownerId, visibility, syncState` | 复制项目必须深度重映射所有子对象 ID 并清除不应继承的权限 |
| `Meeting / AudioSegment / Utterance` | `meetingId, segmentId, startMs, endMs, audioRef, speakerId, text, status(interim\|final\|pending_review), editedFrom` | 中断半句标 `pending_review` 不进结论；改名同步主标题；删除会议保留任务快照并明示原句不可回看 |
| `Source / Evidence` | `sourceId, version, kind, readableScope, failedPages, egressPolicy(project_model_allowed\|local_only_no_cloud), anchor(page\|sheet!cell\|timeMs), stance(quote\|record\|counter\|unknown)` | 只有链接无正文或 `failedPages` 含未识别扫描页时不得声称已读页码；同名文件更新不改变旧回答引用版本；`egressPolicy=local_only_no_cloud` 的涉密材料仅限本机检索，禁发云端模型（对话/旁白/截图/DOM 注入同一围栏） |
| `OrgEntity / ProcessGraph` | `entityId, kind(role\|process\|rule\|form\|kpi\|term\|stakeholder), status(draft\|confirmed), conflictFlag, evidenceRefs[], validFrom, recordedAt, validTo?, supersededBy?` | 仅 `confirmed` 条目进入内置只读企业图谱 MCP，严禁跨客户查询；借鉴 Graphiti（Apache 2.0）**完整双时态模型**（区分业务生效时间 `validFrom` 与系统获知时间 `recordedAt`），规则变更时标旧边失效而不覆盖历史修订 |
| `Bot` | `botId, roleRev, harnessBinding, status(active\|disabled), hidden` | Fdeer 以稳定身份常驻，不可停用或删除。在岗按已启用且未删除的成员去重，隐藏仅改变展示。暂停仅影响当前运行，停用后不可接新任务。 |
| `Membership / Assignment` | `projectId, botId, projectGrants, requestId, taskId, taskRev, lease, status` | 成员启用、项目入组、授权与接单分别校验。移出项目只影响该项目。单独撤销协作授权不移除成员，隐藏后仍可查看和撤销授权。停用前先交接在途工作，删除保留历史归属。同任务同版本仅一名有效执行者，改派使旧租约失效，迟到稿留存历史不覆盖。 |
| `BotGrowthAsset` | `assetId, botId(or teamPlaybookId), kind(skill\|heuristic\|critic_pattern\|verification_pattern\|team_playbook), title, triggerTags[], contentRef, scope('cross_project_sanitized'), version, humanLocked, status(active\|paused\|archived\|revoked), usageCount, positiveCount, negativeCount, sourceOriginHash?` | **Bot 自身脱敏成长资产**：绑定稳定 `botId`（换模型/引擎不丢），严禁包含任何客户私密实体；按分级检索 Top-K 动态注入，支持版本回滚、低效归档与撤销拉黑 |
| `GrowthProposal` | `proposalId, sourceProjectId, targetBotId, triggerType(feedback_thumb\|human_edit_diff\|dissent_adopted\|pilot_defect\|evolve_retro), rawAnchorRef, abstractDraft, sanitizationStatus(blocked\|passed), detectedSecrets[], reviewStatus(pending\|approved\|edited_approved\|rejected_blocked)` | **待审阅成长提案**：必须通过双层脱敏扫描与 FDE 显式审批后方可升格写入 `BotGrowthAsset`；驳回项记入拉黑防换名重提 |
| `FactOverviewBlock` | `blockId, projectId, section(basics\|org\|process\|systems\|signals), confirmationTier(raw_record\|ai_summary\|hypothesis\|confirmed_fact\|frozen_decision), content, provenanceRefs[], humanLocked, conflictPending?, updatedBy, updatedAt` | 支撑 `事实` 板块获授权的专业 Bot 渐进更新 5 板块活概览；AI 仅可静默写入前三级（`raw_record / ai_summary / hypothesis`，且假设不可作正式决策依据），`confirmed_fact / frozen_decision` 必须人工确认；`humanLocked=true` 时 AI 严禁覆写，新证据冲突仅置 `conflictPending` 气泡提醒；每条必带 `provenanceRefs[]` |
| 群聊模板 | 仅含成员引用和分工建议 | 复用时生成独立群聊，缺失、停用或未获准的成员须提示调整。禁止复制原群消息、客户资料、任务、记忆或授权。 |
| `Discussion` | `discussionId, projectId, status(exploring\|debating\|chartered\|deferred\|rejected), participantBotIds[], linkedFactNodeIds[], lastSyncedFactRev, activeDeltaAlert?, charterDraftId, frozenBaselineRev?` | 项目群聊始终包含 Fdeer，其他成员按用户选择加入。停用或移出后保留历史发言，不再分派或唤醒；先按 `linkedFactNodeIds` 与 `lastSyncedFactRev` 做 0 Token 确定性交集比对，命中后再触发 `activeDeltaAlert`；**绝不静默改写已冻结立项基线** |
| `CharterDraft` | `draftId, discussionId, templateSkillId?, sections[](id, title, content, humanLocked, provenanceRefs[]), version` | 与 `Discussion` 绑定的活立项工作稿：渐进显现、支持块级 `humanLocked` 人工锁与按方法论 Skill 切换模板 |
| `DissentChallenge` | `challengeId, discussionId, criticBotId, blindPass(boolean), verdict(counter_evidence\|insufficient_evidence\|lighter_alternative\|no_material_objection), summary, evidenceRefs[], resolution(open\|adopted\|needs_research\|accepted_risk), resolutionNote?` | 记录实际审查成员，不绑定紫烟。无独立审查人时保持待审。关键决策前须完成独立盲审，`blindPass=true` 表示完成隔离审查，不等于同意方案；一旦 `resolution` 闭环不再重复触发 |
| `Artifact`（工作成果→正式交付） | `artifactId, projectId, lifecycle(working\|delivered), version, sourceRef, frozenAt?, digest?` | **`05 工作成果` 与 `07 正式交付` 同源状态跃迁**：工作期持续修订，进入交付冻结为不可篡改快照，严禁维护两套割裂副本 |
| `Dependency` | `depId, itemId, dependsOnItemId?, depKind(internal_item\|client_external), ownerStakeholderId?, dueAt?, requiredArtifactVersion?, gateMode(auto_advance\|human_gate)` | 内部依赖在安排/启动/验收三点校验且绑定上游成果版本；`client_external`（客户侧外部前置阻塞）为一等对象，自动聚合投影至 `事实` 概览与 `Fdeer` 首页 |
| `ToolAttempt` | `attemptId, projectId, runId, idempotencyKey, targetSystem, actionKind, status(pending\|succeeded\|failed\|unknown), receiptRef?` | 跨系统写入先落意图账本；断连超时标 `unknown` 先对账，**严禁自动重放或中途盲切引擎重跑** |
| `AgentMessage` | `messageId, projectId, fromBotId, fromSessionId, toBotId?, toSessionId?, threadId, hopCount, originRef?, status(sent\|replied\|expired\|escalated), evidenceGrade(anchored\|unverified_peer_note), fileLeaseScope?, traceId` | 强制执行 `B6` 具名 7 项安全护栏：① 严格 `projectId` 围栏（禁跨客户互问）；② `hopCount <= 2` + 单卡预算上限与超时升级；③ 无证据口头答复标 `unverified_peer_note` 禁自动升格企业图谱；④ 全量入 `E4` 轨迹；⑤ `originRef` 出身透传防洗白；⑥ 双向交叉死锁拦截；⑦ 抑制纯状态回复无效唤醒。消息态 ≠ 任务/验收完成态 |
| `Review`（`ReviewVerdict`） | `verdictId, targetArtifactVersion, reviewerBotId\|reviewerUserId, checks[{item, status(verified\|conflict\|insufficient\|uncovered), evidenceRefs[]}]` | 严格区分「证据不足（已查无定论）」与「未覆盖（尚未检查）」；作者严禁自批 |
| `EventWatcher` | `watcherId, projectId, itemId, targetType(pr_ci\|client_reply\|post_launch_metric), triggerRule, wakePolicy(on_failure_or_decision), lastCheckedAt, status(watching\|woken\|paused\|unknown)` | 等待期由确定性事件/定时规则监听（0 模型 Token 消耗）；断连超时标 `unknown`；重启后从持久化订阅恢复 |
| `WorkItem`（**单一工作项权威**） | `itemId, projectId, stage(fact\|charter\|build\|evolve), workScope(exploration\|board), status(todo\|in_progress\|review\|done), executorMode(single_bot\|multi_bot\|self), executorId, executionEngine?, reviewerId, deliveryType(software\|process\|config), sourceDiscussionId?, sourceMeetingId?, sourceSessionId?, runId?, dependsOn[]` | 会议行动项、临时对话转卡、收件箱事项与看板卡片**共享同一 `WorkItem` 记录，严禁并行维护两套任务列表**；讨论期探索/验证任务设 `workScope=exploration`（共用同一 `Run / Trace / ToolAttempt / Cost` 引擎，但**仅投影在所属 `Discussion` 内，不进入正式看板**）；立项拍板经 FDE 确认后生成 `workScope=board` 正式看板任务；选「我自己做」绝不拉起 Bot 或代码目录 |
| `ChangeImpactLink` | `impactId, projectId, sourceEventId, affectedNodeIds[], affectedScopeRevs[], affectedItemIds[], affectedCriterionIds[], status(pending_review\|acknowledged\|updated)` | 会议或制度变更后精确传播影响范围，未确认前仅提醒不自动改写正式基线 |
| `AcceptanceCase` | `caseId, projectId, scenario, inputFixtureRef, expectedOutcome, lastVerifiedReleaseId?, lastEngine?, verdict(pass\|fail\|untested)` | **与底层模型/引擎无关的客户真实回归样本套件**，换模型/换 Bot/发新版均可复跑 |
| `BusinessOutcome` | `outcomeId, projectId, metricName, baselineValue, observedValue, targetValue, outcomeState(pending_observation\|insufficient_evidence\|no_improvement\|degraded\|improved_below_target\|improved_on_target), dataSource, period, sampleSize, definition, confoundersNote, verifiedAt` | 强制记录口径、样本量与混杂因素，与客户签收彻底解耦；严禁凭“存在指标记录”或“已签收”直接判为改善达标 |

### 4.2 研发交付与验收层
| 实体 | 关键字段 | 关联与限制 |
| --- | --- | --- |
| `Problem / Scope` | `tenantId, projectId, problemId, scopeRev, ownerId, decisionRef` | 同项目按修订号保存，禁止追改已确认范围 |
| `AcceptanceCriterion` | `criterionId, scopeRev, steps, expected, metric, sampleRef, verdict(pending\|pass\|rejected\|env_blocked\|needs_recheck)` | 多对多关联工作项，区分功能判定与业务效果；上游制度/基线变更命中 `ChangeImpactLink` 时，受影响的已通过条款必须转为 `needs_recheck` 并阻断签收 |
| `RepositoryBinding` | `host, installationId, repositoryId, defaultBranch, path, baseSha, runnerPolicy` | 授权方式与仓库绑定分开；仓库改名按稳定 ID 重查 |
| `WorkItem / IssueLink` | `itemId, issueNodeId, repositoryId, number, syncRev, botId, dependencies` | 短号 `#44` 仅在指定仓库有效；跨仓转移先核对关系 |
| `Run / Command` | `runId, itemId, botId, lease, branch, workspaceId, traceId, seq, exitCode, logRef` | 一个写入租约控制一个工作区；输出按 `seq` 续读，敏感内容脱敏 |
| `Change / Check` | `prNodeId, headSha, mergeSha, workflowRunId, attempt, required, verdict` | 分支 SHA 与集成 SHA 分别验证，旧 SHA 通过不自动放行 |
| `Build / Release` | `releaseId, components[], sourceSha, digest, artifactRef, configRev, reportRefs` | 每个组成件带摘要，发布清单冻结后不可静默替换 |
| `Deployment` | `deployId, releaseId, environment, approvalRef, observedDigest, health, previousDeployId` | 测试与生产独立；回滚生成新部署记录 |
| `Acceptance / Receipt` | `criterionId, deliveryKind(online_software\|offline_artifact\|existing_repo\|controlled_config\|policy_process), deliveryEffectiveEvidenceRef, deployId?, scopeRev, decision, signoffSource(client_in_person\|external_written_receipt\|fde_recorded_proxy\|internal_delivery_check), actorId, decidedAt, evidenceRef, receiptId` | 退回和复验分条保留；不强绑单一 `deployId`，按 5 类交付形态校验对应生效凭据（混合包逐件核验）；仅 `client_in_person / external_written_receipt` 可形成正式客户业务签收，`fde_recorded_proxy` 显式标为代录 |
| `Incident` | `incidentId, deployId, impact, ownerId, linkedItemId, responseDue, result` | 从运行版回到修复，保留原交付时间线 |

---

## 5. `TraceSpan / TraceReader` 轨迹契约（标杆模型）

所有执行查证共享同一时钟（单位 `ms`）与只读详情懒加载契约：

```ts
export interface TraceItemSummary {
  id: string;
  roundIndex: number;
  stepIndex: number;
  role: 'user' | 'assistant' | 'tool' | 'approval' | 'context';
  lane: 'input' | 'model' | 'tool';
  title: string;
  status: 'done' | 'running' | 'pending' | 'error';
  startMs: number;
  endMs: number;
  charCount?: number;
  messageId?: string;
  hiddenByDefault?: boolean;
}

export interface TraceItemDetail {
  id: string;
  metadata: Array<{ label: string; value: string }>;
  tabs: Array<{ key: string; label: string; format: 'text' | 'json' | 'markdown' | 'diff'; content: string }>;
}

export interface TraceSpan extends TraceItemSummary {
  detail: TraceItemDetail;
  payload?: unknown;
  resources?: TraceResource[];
}

export interface TraceResource {
  id: string;
  type: 'file' | 'change' | 'source';
  name: string;
  content: string;
  format: 'md' | 'csv' | 'txt';
  before?: string;
  fileId?: string;
}

export interface TraceReader {
  list(): TraceItemSummary[];
  getDetail(id: string): Promise<TraceItemDetail>;
  getRecord(id: string): Promise<TraceSpan>;
}
```

> **强制锚点规则**：通过 `messageId` 精确回跳原消息；缺失或失效时必须明示「找不到原消息」，**严禁按轮次或下标推算误跳到另一条消息**。

---

## 6. 跨系统事件同步、幂等与 P0 底线清单

1. **写入前先落意图**：先保存变更意图、权限与唯一请求号，再异步调外部接口；确认前界面显示「同步中」，超时先凭关联标记对账再决定是否重试。
2. **接收幂等去重**：Webhook 校验签名与仓库归属，按来源 + Delivery ID 去重，迟到的旧检查不能把新失败覆盖成成功。
3. **重连补拉与冲突显式化**：离线/限流时显示最后成功时间与受影响项；外部人工改动与本地草稿冲突时展示差异由人决定，状态过期禁止高风险放行。
4. **必须守死的 8 条 P0 数据底线**：
   - 会话改绑项目后原地追问立即读取新作用域，旧轮保留原归属；
   - 跨项目收件箱新建事项强制显式选目标项目，禁止默认写进列表首项；
   - 表头全选与批量改状态彻底分离；
   - 复制项目深度重映射全部子目录/文档 ID；
   - 删除标准页签（隐藏入口）与删除自定义目录（移除内容）必须分明且预览受影响数；
   - 否定意见（如“我不同意”）绝不得进入“已达成的共识”；
   - 会议行动项与项目的关联独立于分类标签，改分类再改回绝不重复建单；
   - 失效 `messageId` 禁止下标推算跳错消息。
5. **6 个独立完成节点硬门禁（严禁虚假完成，对齐 [prd.md](product/prd.md) 唯一定义）**：
   - 节点顺序：`Bot 完成编码 → 工作项通过验收 → 软件/制品通过测试 → 交付正式生效部署 → 客户签收 → 原始业务问题改善`（代码合并仅为软件工作项证据，不替代工作项验收）；
   - 生效前前置条件按 5 类交付形态分别核验：**在线软件**须关联开发任务已合并、阻断回归已清零并具部署运行摘要与冒烟结果；**私有化离线制品**须具制品摘要、交接记录与安装验证；**客户既有仓改造**须具集成提交与约定环境验证；**受控配置**须具生效配置、审批回执与回退方案；**制度与流程**须具批准版本、生效依据与业务确认。混合交付逐件核验；
   - 客户正式签收前必须满足：对应交付件已按形态生效、全部必需验收标准均为 `pass`（存在任意 `rejected`、`pending` 或变更触发的 `needs_recheck` 均硬阻断签收），且签收来源须为 `client_in_person` 或 `external_written_receipt`（`fde_recorded_proxy` 仅作代录提示，不可冒充正式客户签收）。
6. **v1.0 单人 4 层设置作用域 × 5 条运行生效铁律 × 2 项归属规则**：
   - **作用域（4 层）**：`全局/本机 → 客户项目 → Bot → 任务`（v1.0 单人本地优先零团队层；v2.0 扩充团队锁定/额度）。
   - **5 条运行生效铁律**：① **偏好可继承**（显式标明来源：`全局默认 / 跟随项目 / 单独指定`，区分「恢复跟随」与「恢复默认」）；② **授权取交集**（项目 / 助手 / 任务 / 本机真实能力四重校验取交集，给助手新增工具绝不自动扩大其对客户资料的访问权）；③ **上限共同约束**（项目 / 任务 / 设备额度各自核算谁先触顶谁阻塞，含**开工前多助手合算预算拦截**，例如单卡 60 元而双执行 25×2 + 复核 15 = 65 元时阻断并弹窗裁决）；④ **历史事实永不改写**（修改全局默认绝不覆盖运行中或已完成任务的历史记录）；⑤ **收紧即停、放宽不乱跑**（撤权即时阻断新访问，放宽权限不自动重启已暂停旧任务）。
   - **2 项归属规则**：① 新建助手执行工具默认「跟随全局默认」，主动手选后变为「单独指定（固定）」，改全局不影响已固定助手与历史任务；② 任务卡只能在项目 3 条硬红线（客户资料范围 / 对外写入授权 / 项目总预算）以内进一步收紧，严禁突破项目上限。

## 7. 契约变更红线
- 凡修改接口入参、出参、错误码、持久化 schema 或核心实体字段，必须同步更新共享契约、迁移与对应单测，**严禁只改一端**。
- 本地 JSON 数据文件须带显式 `version` 字段；升级前先备份再迁移并校验关键 ID；遇到未知版本保持原文件并阻塞，不得当成空工作区覆盖。
