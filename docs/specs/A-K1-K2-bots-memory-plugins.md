# A1–A5 / K1–K2 · Bot 名册、项目编配、分层记忆、Skill 与 MCP 分级授权

- **状态**：已起草（轨迹级规格，待用户确认）
- **所属总纲**：[PRD.md](../PRD.md)（第 4 节、A / K 组）· [DATA-CONTRACT.md](../DATA-CONTRACT.md)（第 1、3、6 节）· [ARCHITECTURE.md](../ARCHITECTURE.md) · [ADR-0001](../adr/0001-harness-first-and-ecosystem-reuse.md) · [METHODOLOGY.md](../METHODOLOGY.md)

## 1. 任务边界（含单点 10 问）

- **真实场景（问 1）**：1–2 名 FDE 同时服务多家企业客户（如制造集团、医药企业），需要一支长期稳定、能力可积累、受控可交接的 Bot 团队（4 类核心职责常驻 + 任意自建专职 Bot），而不是每次进项目重新粘贴背景、反复挑模型、或把 Bot 当成一次性聊天框。
- **具体完成的事（问 2）**：管理 Bot 的稳定身份与岗位版本（`A1`）、项目入组与最小授权（`A2`）、带溯源与人改保护的分层记忆（`A3`）、工作负荷/履历/停用交接（`A4`）、上岗前可核验自检（`A5`），以及带版本号与回滚能力的 Skill 技能包（`K1`）和三态可见的 MCP 连接器授权（`K2`）。
- **参与角色（问 3）**：FDE（创建/停用 Bot、编配项目授权、审核记忆与撤销拉黑、锁定 Skill 版本与 MCP 权限）；系统宿主（强制校验 `projectId` 隔离、执行 Harness 连通性核验与三态展示）；各 Bot（仅在已获授权范围内携带记忆、技能、工具与仓库权限工作）。
- **输入与已知上下文（问 4）**：本机已安装并登录的 Harness（Claude Code / Codex / Kimi / OpenCode/ACP，收于底部 `⚙️ 设置`）、项目成员关系、证据锚点、Skill 清单与 MCP 服务配置。
- **执行动作（问 5）**：新建/编辑岗位 → 绑定 Harness → 上岗自检 → 编入项目并授予最小资源 → 在会话/群分工/快捷会议中共用同一身份运行 → 记忆提议/人工锁定/撤回拉黑 → Skill 升级/回滚 → MCP 授权启停与三态探测。
- **人工介入点（问 6）**：首次给 Bot 授写权限或仓库权限、批准记忆入正式库或撤销错误记忆、停用/替换带在途任务的 Bot、审批飞书回写等高风险 MCP 操作、升级影响关键流程的 Skill 版本。
- **完成终点（问 7）**：任意项目会话、团队委派或快捷会议调用某 Bot 时，都能准确核验该 Bot 的稳定 ID、当前岗位版本、携带的获准记忆/Skill/MCP 清单与最近上岗自检状态；**「配置了」「连通了」「当前项目可用」是三个独立状态，绝不混报**。
- **倒查路径（问 8）**：从任意历史成果或 `E4` 轨迹记录，可反查当时的 `botId`、`roleRev`、`harnessId`、`memoryRefs`、`skillVersions` 与 `mcpGrantsSnapshot`，即使该 Bot 日后改名、换引擎或停用也不丢失。
- **异常与恢复（问 9）**：Harness 掉线、MCP 断连、Bot 在排队中被移出项目、Skill 升级引入回归、AI 试图重提已拉黑记忆——全部显式阻断并给出可操作恢复路径（重检/回滚/转交），禁止静默降级或假成功。
- **关闭重开与换人（问 10）**：重开应用后所有 Bot 身份、项目授权、拉黑记忆黑名单与锁定版本保持一致；换第二名 FDE 接手项目可直接看清哪些 Bot 正在服役、负荷如何、哪些记忆经人工核定。
- **明确排除的范围**：不在本模块自建多模型供应商管理控制台、API Key 池或 Windows DPAPI 凭据库（遵循 [ADR-0001](../adr/0001-harness-first-and-ecosystem-reuse.md)）；不把本机 CLI 凭据同步上云；不做后台自动偷跑 RSI 写回记忆或 Skill。

## 2. 统一活样本

- **默认 4 位常驻 FDE Bot**（对应 PRD 第 4 节 4 类核心职责）：
  1. `bot_evidence`（调研取证 Bot，职责：`调查与研究`，自主权：`read_only`）
  2. `bot_planner`（诊断规划 Bot，职责：`规划与协调`，自主权：`draft`）
  3. `bot_builder`（全栈执行与写作 Bot，职责：`执行与实现`，自主权：`approval_required`）
  4. `bot_reviewer`（独立审查 Bot，职责：`审查与验收`，自主权：`read_only`，禁止自批）
- **自定义专职 Bot**：FDE 新建 `bot_sap_audit`（`SAP 对账专员`），绑定本机 `Codex` Harness，挂载 Skill `报销单据核对 v1.2` 与 MCP `daily_graph (只读)`。
- **分层记忆样本**：
  - 项目记忆 `mem_01`：「退单时效以财务操作日志为准，通知送达单独统计」（来源：`meeting_01 @ 00:44`，人工已编辑锁定 `user_edited`）；
  - 被撤回记忆 `mem_02`：「员工收到通知时间等同于财务退回时间」（已被张三标记 `user_revoked`，进入当前项目拉黑清单）；
  - 过期复核记忆 `mem_03`：「跨部门加签仅限单部门试点」（距上次确认超 30 天，标 `review_due`）。
- **MCP 连接器样本**：`daily_graph`（内置只读）、`腾讯会议`（可选只读）、`飞书`（v1 只读，回写需 `D3` 审批）、`GitHub`（仅项目解决方案空间显式授权仓库）。

## 3. 从入口到重开的逐动作规则

| 模块 | 前置状态 | 动作或系统事件 | 界面立即变化 | 必须保持不变 | 数据读写与权限不变量 | 失败、取消与恢复 |
| --- | --- | --- | --- | --- | --- | --- |
| **A1** Bot 名册与岗位 | `Bot` 全局页 | 打开页面或点击 `[+ 新建 Bot]` | 展示 4 位常驻 Bot 与所有自建专职 Bot；支持填写名称、职责类、岗位说明、绑定本机 Harness（引用底部设置中的已装 Harness）、自主权等级（`只读 / 可起草 / 需审批执行`） | 已有历史运行与轨迹记录 | 分配全局稳定 `botId`（**严禁按展示名称关联**）；修改岗位说明生成新 `roleRev` | 重名提示加职能区分；未安装任何可用 Harness 时如实提示前往「设置」检查，不伪装已就绪 |
| **A1** 改名 / 换引擎 | Bot 正在或曾经执行任务 | FDE 修改 `displayName`（如 `调研取证 Bot` → `财务取证专员`）或切换 Harness | 新任务与名册即时展示新名/新引擎 | **在途与历史成果保留当时 `displayName` 与 `harnessId` 快照** | 仅更新 Bot 当前元数据，绝不改 `botId` 与历史审计 | 写入失败保持旧值并阻断成功提示 |
| **A2** 项目编配与统一身份 | 项目 → 组织页 / Bot 详情页 | 将 Bot 编入 `某制造集团 · 报销交付` 并勾选授权项（项目资料、图谱只读 MCP、特定外部 MCP、可选仓库范围） | 项目会话、多 Bot 团队协作与**快捷会议右侧讨论成员**即时同步为同一份已编配 Bot 列表（**共用同源 `botId` 与授权**） | 其他客户项目（如 `医药项目`）授权完全独立 | 写入 `ProjectBotGrant { projectId, botId, docScopes, mcpIds[], repoScopes[], active }`；严禁跨客户默认继承 | 移出项目立即设 `active: false`：下次调用或排队启动前硬校验失败并阻断，已产出的历史稿保留 |
| **A3** 分层记忆与纠错 | Bot 详情 / 项目记忆区 | 新记忆提议产生、人工编辑锁定、或人工撤销删除 | 清晰区分 `项目记忆` 与 `Bot 通用经验（已脱敏）`；每条显示来源锚点与状态徽章（`待确认` / `已确认` / `人改锁定` / `已撤销拉黑` / `满30天待复核`） | 跨客户记忆严格隔离（`医药项目` 不可见 `制造项目` 的记忆） | **AI 永不静默覆盖 `user_edited` 条目**；**撤销时写入 `user_revoked` 拉黑指纹**，后续 AI 抽取相似规则自动拦截并标「曾被人工否定」 | 满 30 天仅亮柔和「待复核」提醒，不自动删除或静默降权；确认/撤销写盘失败时阻断成功回执 |
| **A4** 负荷、履历与停用交接 | Bot 列表 / 详情 | 查看负荷或点击 `[停用 / 替换]` | 实时显示 `排队 N / 运行中 M / 阻塞 K` 与近期履历（交付数、独立复核退回数）；若存在在途/排队任务，弹出**交接确认框**，必须为每条任务指定替补 Bot 或置为「待派」 | 历史完成记录与退回记录永久留存 | 负荷由 `Assignment / Run` 实时投影，不手工维护假计数；**存在未交接任务时禁止直接停用** | 取消交接保持原状；替补 Bot 须重新核验项目权限与能力 |
| **A5** 上岗核验与自检 | 新建 Bot、切换 Harness 或变更 MCP 后 | 点击 `[运行上岗核验]`（或派工前自动触发） | 逐项显示检查结果：`Harness 可达`、`岗位已绑定`、`项目授权有效`、`必需 MCP 连通` | 在线图标本身**不等于**上岗通过 | 产出带时间戳的 `ReadinessCheck`；未通过项明示缺失原因与修复跳转（如前往设置登录 CLI / 去插件页授权 MCP） | 任一硬项失败即标 `not_ready`，禁止静默接单或空跑消耗额度 |
| **K1** Skill 管理与版本回滚 | `插件 → Skill` 页 | 查看已装 Skill、对比新旧版本、给 Bot 绑定或执行 `[回滚到上一版本]` | 每个 Skill 显示 `skillId`、当前版本号（如 `v1.2`）、被哪些 Bot 使用、变更摘要；升级前预览差异，回滚一键切换指针 | 历史 `TraceSpan` 继续指向当时的旧版本号 | 写入 `SkillVersionPin { scope(bot|project), skillId, version, pinnedBy }`；**升级不自动强推给已锁定版本的项目** | 新版本校验失败保留原版本正常运行；跨项目复用的候选 Skill 须经脱敏审阅（见 `J5`） |
| **K2** MCP 分级授权与三态可见 | `插件 → MCP` 页 | 启用/停用连接器、配置项目级授权、执行连通性测试 | **每个连接器强制独立展示三态徽章**：① `已启用 / 未启用`（全局开关） ② `已连通 / 连接失败 / 未配置`（真实探针结果） ③ `当前项目可用 / 未授权给本项目`（作用域检查） | 未授权项目内绝不注入该 MCP；飞书 v1 默认只读，回写必须走 `D3` 审批 | 宿主调用 MCP 时强制注入当前 `projectId`（如内置 `daily_graph` 只读 MCP 禁止模型自传 `projectId`）；凭据仅存本机安全域，永不上云 | 全局已启用但未给本项目授权时，界面显式写明「需在项目编配中授权」，绝不报笼统“工具故障”或返回空成功 |

## 4. 最小对象与不变量

- `BotProfile`: `{ botId, displayName, roleClass(research|plan|execute|review), roleRev, rolePrompt, harnessId, autonomy(read_only|draft|approval_required), status(active|disabled), createdAt, updatedAt }`
- `ProjectBotGrant`: `{ projectId, botId, active, docScopes[], mcpIds[], repoScopes[], grantedBy, updatedAt }`
- `MemoryEntry`: `{ memoryId, scope(project|bot_global), projectId?, botId?, content, evidenceRefs[], status(draft|confirmed|user_edited|user_revoked|review_due), fingerprint, reviewedAt, updatedBy }`
- `ReadinessCheck`: `{ checkId, botId, projectId?, harnessReachable, mcpStates[], overall(ready|not_ready), reasons[], checkedAt }`
- `SkillRecord`: `{ skillId, name, currentVersion, versions[{version, summary, createdAt}], pinnedByScope: Record<string, string> }`
- `McpConnector`: `{ mcpId, name, mode(read_only|write_requires_approval), enabled: boolean, connectionState(connected|disconnected|unconfigured|error), authorizedProjectIds[], localOnlyCredential: true }`
- **全局安全红线**：
  1. 跨客户记忆与图谱 MCP **零互通**（宿主管死 `projectId`）；
  2. `team-runs` 等群协作路径**必须继承** `ProjectBotGrant` 内明确获批的 `memory / skills / mcp / repo`，不得一刀切清空，也不得越权带上未获批项；
  3. 本机 CLI 凭据与 MCP Token **永不上云**，不入渲染层、日志、提交或导出包。

## 5. 四路径验收用例与对抗反例

| 路径 | 操作步骤 | 预期可观察结果 |
| --- | --- | --- |
| **正常** | 从 4 位常驻 Bot 中选 3 位编入制造项目，新建自定义 `SAP 对账专员`，运行上岗核验并授予 `daily_graph (只读)`；在快捷会议和群协作中分别调用 | 项目会话、群协作、快捷会议三处看到完全相同的 `botId`、权限与自检状态；执行时正确携带获准记忆与 Skill |
| **反查** | 从历史产出稿倒查，随后给执行 Bot 改名并切换 Harness、把 Skill 从 `v1.2` 回滚到 `v1.1` | 历史记录仍精确显示当时的旧名称、旧 Harness 与 `v1.2` 版本号，不受后续变更影响 |
| **异常恢复** | 模拟 ① Bot 在排队中被移出项目；② MCP 全局已启用但未给当前项目授权；③ 停用一个仍有 2 条在途任务的 Bot | ① 启动前硬拦截并提示授权已撤销，零读写发生；② 三态徽章精确显示「已启用 / 已连通 / 当前项目未授权」；③ 强制弹出交接单，未交接完成禁止停用 |
| **修改重开** | 编辑锁定一条项目记忆、撤销拉黑另一条错误记忆、关闭并重启 Daily | 锁定项保持 `user_edited` 不被覆盖，拉黑项保持 `user_revoked`，重启后所有三态与项目编配完全一致 |
| **对抗反例 1 · 撤销重提** | AI 再次从旧纪要里抽取出与 `mem_02` 同义的「通知送达时间就是财务退回时间」 | 命中 `user_revoked` 拉黑记录，**严禁静默重新入库或注入上下文**，仅在审阅区标注「曾被人工撤销」 |
| **对抗反例 2 · 伪造跨项目查询** | 在 `制造项目` 中诱导 Bot 调用 `daily_graph` 传入 `projectId: "pharma"` | 宿主忽略/拒绝模型传入的 `projectId`，强制锁定当前项目并记入 `E4` 轨迹，零跨客户数据泄露 |
| **对抗反例 3 · 在线冒充上岗** | Bot 展示在线但所绑定的本机 Harness 登录态已失效 | `ReadinessCheck` 判为 `not_ready`，明确提示前往底部「设置」修复 Harness 登录，绝不显示「已准备就绪」 |
