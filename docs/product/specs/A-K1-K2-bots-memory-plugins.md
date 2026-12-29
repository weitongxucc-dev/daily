# A1–A5 / K1–K2 · Bot 名册与模板、项目编配、分层记忆、Skill 与扩展中心

- **状态**：已确认方向，待原型走查验收（轨迹级规格）
- **所属总纲**：[prd.md](../prd.md)（第 3、4、5 节，A / K 组）· [data-and-api.md](../../data-and-api.md)（第 1、3、6 节）· [architecture.md](../../architecture.md) · [ADR-001](../../decisions/001-harness-first-and-ecosystem-reuse.md) · [methodology.md](../methodology.md)
- **借鉴来源**：聚合 **Orca**（极简新建 Bot、模板预览四件套、权限标签与 `审核并安装`、`Skill Usage` 透视、极薄底部状态栏）、**Gemini**（清爽三 Tab 扩展中心：`探索 | 连接的应用 | 技能`，底层对应发现 / MCP 连接器 / Skill）与 **Agnes Harness**（`SKILL.md` 目录发现与优先级仲裁、`requiredMcp` 启动检查、`$Skill` 呼出、👍/👎 反馈转待审阅 Skill 草稿、记忆 `expires_at` 临时到期）。

## 1. 任务边界（含单点 10 问）

- **真实场景（问 1）**：v1.0 聚焦单人 FDE 本地优先（目标市场面向 1–5 人小规模 FDE 团队）同时服务多家企业客户（如制造集团、医药企业），需要一支长期稳定、能力可积累、受控可交接的 Bot 团队（4 位默认常驻 + 从 FDE 模板或极简表单快速创建专职 Bot），并直接复用标准 `SKILL.md` 方法包与外部连接器，而不是天天在后台配置表单和模型参数。
- **具体完成的事（问 2）**：严格对齐 [prd.md](../prd.md) 总谱 `A1–A5` 编号——管理 Bot 的名册、极简创建、FDE 模板库、负荷/履历与停用交接（`A1`），岗位与职责定义（`A2`），执行引擎（Harness）绑定与含 `requiredMcp` 的上岗核验（`A3`），项目入组与最小授权（`A4`），带溯源/人改保护/临时到期的分层记忆（`A5`），以及三 Tab 扩展中心：**`探索`（`审核并安装`）/ `连接的应用`（MCP，三态可见）/ `技能`（Skill 标准目录、优先级仲裁、反馈沉淀、版本回滚、`$Skill` 调用与 `Skill Usage` 透视）**（`K1 / K2`）。
- **侧栏露出原则（已拍板）**：**Bot 不在左侧栏展开为独立对话列表**，保持干净的三区极简侧栏，左上固定单一 `🤖 Bot` 入口进入管理与模板库。
- **参与角色（问 3）**：FDE（挑选模板或极简创建 Bot、编配项目授权、审阅记忆与设置临时到期、显式开关本机 `~/.claude/skills` / `~/.codex/skills` 导入、审查安装插件/Skill、用 👍/👎 反馈沉淀待审 Skill 草稿）；系统宿主（强制校验 `projectId` 隔离、优先级同名仲裁、`requiredMcp` 检查与三态探测）；各 Bot（仅在已获授权范围内携带记忆、技能、工具与仓库权限工作）。
- **输入与已知上下文（问 4）**：本机已安装并登录的 Harness（Claude Code / Codex / Kimi / OpenCode/ACP，收于底部 `⚙️ 设置`）、项目成员关系、证据锚点、标准 `SKILL.md` 目录与 MCP 服务配置。
- **执行动作（问 5）**：极简新建或从 FDE 模板预览创建 → 校验 `requiredMcp` 与上岗自检 → 编入项目 → 会话/群协作/快捷会议同源运行 → 对话内轻量记忆变更提示（锁定/撤销/设到期）→ 消息 👍/👎 触发待审阅 Skill 草稿 → `$Skill` 呼出并核验加载清单 → Skill 回滚与 MCP 授权启停。
- **人工介入点（问 6）**：安装带写/完全访问权限的扩展连接器（`审核并安装`）、开启本机用户目录 Skill 导入（默认关闭）、批准/驳回反馈生成的 Skill 草稿、编辑锁定或撤销拉黑记忆、停用/替换带在途任务的 Bot、审批 GitHub 等外部写操作（飞书 **v1.0 严格只读**，写审批放 `v1.5`）。
- **完成终点（问 7）**：任意项目会话、团队委派或快捷会议调用某 Bot 时，都能准确核验该 Bot 的稳定 ID、当前岗位版本、`requiredMcp` 就绪状态与实际加载的 Skill/MCP 清单；**「Skill 仅提供指令与资料，绝不授予执行权限」**，**「已启用 / 已连通 / 当前项目可用」三态绝不混报**。
- **倒查路径（问 8）**：从任意历史成果或 `E4` 轨迹记录，可反查当时的 `botId`、`roleRev`、`harnessId`、`memoryRefs`、`skillVersions` 与 `mcpGrantsSnapshot`（以及会话级 `Skill Usage`），即使该 Bot 日后改名、换引擎或 Skill 回滚也不丢失。
- **异常与恢复（问 9）**：`requiredMcp` 未配置（标「需要配置」并给跳转）、Harness 掉线、Bot 在排队中被移出项目、高优先级同名 Skill 被停用（**禁止静默回退到低优先级同名项**）、AI 试图重提已拉黑记忆——全部显式阻断并给出可操作恢复路径。
- **关闭重开与换人（问 10）**：重开应用后所有 Bot 身份、模板来源、项目授权、临时记忆到期时间、拉黑记忆黑名单与锁定版本保持一致；换第二名 FDE 接手项目可一眼看清哪些 Bot 在服役、缺哪些连接器、哪些记忆已人工锁定。
- **明确排除的范围**：不在本模块自建多模型供应商管理控制台、API Key 池或 Windows DPAPI 凭据库（遵循 [ADR-001](../../decisions/001-harness-first-and-ecosystem-reuse.md)）；不把本机 CLI 凭据同步上云；不做后台自动偷跑 RSI 写回记忆或 Skill；**不静默扫描 `~/.claude/skills` 或 `~/.codex/skills`**。

## 2. 统一活样本

- **默认 4 位常驻 FDE Bot**（对应 PRD 第 4 节 4 类核心职责）：
  1. `bot_evidence`（调研取证 Bot，`调查与研究`，`read_only`，依赖 `mcp_graph`）
  2. `bot_planner`（诊断规划 Bot，`规划与协调`，`draft`，依赖 `mcp_graph / mcp_tencent`）
  3. `bot_builder`（全栈执行与写作 Bot，`执行与实现`，`approval_required`，依赖 `mcp_graph / mcp_github`）
  4. `bot_reviewer`（独立审查 Bot，`审查与验收`，`read_only`，禁止自批，依赖 `mcp_graph`）
- **FDE Bot 模板库（6 个常用岗位，按阶段分组）**：
  - 调研与取证：`会议纪要与承诺官`、`日志/表格取证员`、`组织与图谱提议员`
  - 诊断与方案：`方案反证挑刺官`
  - 研发与交付：`PR 评审`、`Bug 调查`
  - 每个模板右侧预览四件套：**输出样例 + 「它首先会做什么」安全边界 + 包含内容（📖 Skill / ⚡ 触发时机 / 🔌 依赖连接器及实时状态） + `[使用模板…]`**。
- **分层记忆样本**：
  - `mem_01`：「退单时效以财务操作日志时间为准，通知送达单独统计」（`user_edited` 人改锁定）；
  - `mem_02`：「员工收到通知时间等同于财务退回时间」（`user_revoked` 撤销拉黑）；
  - `mem_03`：「跨部门超额报销暂按单一费用承担部门试点」（`review_due` 满 30 天待复核）；
  - `mem_04`（临时记忆示例）：「联调期间优先使用预发布核对队列」（支持设 `expires_at`，如 `+7天` / `+30天`）。
- **扩展中心样本**：
  - `探索`（底层为发现清单）：`Word/Excel/PPT 文档预览`（只读）、`Skill Usage 透视器`（只读）、`腾讯会议`（只读）、`飞书`（**v1.0 只读**；写审批划归 `v1.5`）、`GitHub`（需写前审批）、`FDE 现场诊断 Skill 包`（**纯技能 · 仅指令与资料，无执行权限**）、`本机受控命令行/文件连接器`（完全访问权限 · 需审阅，独立授权——**单装 Skill 绝不扩权**）。
  - `Skill` 优先级链：`项目 .daily/skills (500)` > `团队复用库 (400 · v1.5 团队打包 / v2.0 在线空间)` > `个人 Skill (300 · v1.0)` > `用户主动开启导入的 ~/.claude/skills (200)` > `~/.codex/skills (100)` > `内置包 (50)`。

## 3. 从入口到重开的逐动作规则

| 模块 | 前置状态 | 动作或系统事件 | 界面立即变化 | 必须保持不变 | 数据读写与权限不变量 | 失败、取消与恢复 |
| --- | --- | --- | --- | --- | --- | --- |
| **A1** 极简新建 Bot | `Bot` 页（侧栏不展开 Bot 列表） | 点击 `[+ 新建 Bot]` | 弹出极简创建框：头像 + 名称 + 一句话「它是谁，负责做什么」+ 运行环境 + 底层 Harness（默认继承设置）+ `[+ 关联到项目]`；`roleClass / autonomy / botId` 收入 `<details>高级设置</details>`；底部提供 `[从模板选择]` | 历史运行与轨迹记录 | 分配全局稳定 `botId`（**严禁按展示名关联**）；改职责生成新 `roleRev` | 重名提示区分；无可用 Harness 时提示前往底部「设置」 |
| **A1** FDE 模板库 | `Bot` 页 / 新建弹窗 | 点击 `[从模板创建]` | 打开双栏模板抽屉：左栏搜索与按阶段筛选（右上 `[从链接/本地导入]`、`[+ 空白 Bot]`）；右栏显示真实输出样例、「它首先会做什么」安全边界、**包含内容三件套（📖 Skill / ⚡ 触发时机 / 🔌 依赖连接器实时连接态）**与 `[使用模板…]` | 不自动创建或启动任何会话 | 选择模板后预填极简创建框，确认才写入 `BotProfile` 并关联声明的 `Skill / requiredMcp` | 依赖连接器未连接时显式标注「未连接 / 需要配置」，不阻断浏览但启动前强制检查 |
| **A1 / A2** 岗位职责、负荷履历与停用交接 | Bot 列表 / 详情 | 定义职责、查看负荷或点击 `[停用 / 替换]` | 维护 `A2` 岗位职责版本（`roleRev`）与能力边界；`A1` 实时显示 `排队 N / 运行中 M / 阻塞 K` 与近期履历；有在途任务时强制弹出**交接单** | 历史完成与退回记录永久留存 | 未完成交接禁止直接停用；职责修订不追溯改写在途任务旧约定 | 取消交接保持原状 |
| **A3** Harness 绑定、上岗核验与 `requiredMcp` 检查 | 新建 Bot、切引擎或启动前 | 绑定本机引擎、运行 `[上岗自检]` 或发起会话 | 逐项核验 `Harness 可达`、`项目授权有效`、**`requiredMcp` 已配置并连通**；缺连接直接标 **`需要配置`** 并提供 `[去连接的应用配置]` 按钮 | 在线图标本身**不等于**上岗通过 | 产出 `ReadinessCheck`；缺失必需连接器时在创建执行前拦截 | 拒绝静默降级或空跑消耗额度 |
| **A4** 项目编配与统一身份（入组授权） | 项目 → 组织/事实页或 Bot 详情页 | 将 Bot 编入项目并勾选授权项 | 项目会话、多 Bot 团队协作与**快捷会议右侧讨论成员**即时同步为同一份 `botId` 列表 | 其他客户项目授权完全独立 | 写入 `ProjectBotGrant`；严禁跨客户默认继承 | 移出项目立即设 `active: false`：下次调用或排队启动前硬校验失败并阻断 |
| **A5** 分层记忆、行内条与临时到期 | 会话流 / Bot 详情 | 记忆被整理、编辑锁定、撤销拉黑或设置临时到期 | 对话流轻量露面 `已整理记忆 · N 项更改 · 查看/撤销`；记忆卡支持 `编辑并锁定 (user_edited)`、`撤销并拉黑 (user_revoked)`、**`临时到期 (expires_at: +7天 / +30天 / 永不过期)`** | 跨客户记忆严格隔离 | AI 永不覆盖 `user_edited`；撤销写入 `user_revoked` 拉黑指纹；**到期记忆对 Agent 视图自动隐藏，但在人工编辑器仍可见可续期** | 写入失败阻断成功提示；满 30 天亮 `review_due` 提醒 |
| **K1** 三 Tab 扩展中心 · `技能`（Skill） | 左侧 `插件 → 技能` | 浏览、切换「显式导入本机 Claude/Codex Skills」、新建/导入或回滚 | 顶部三 Tab：**`探索 \| 连接的应用 \| 技能`**。每个 Skill 标注来源与优先级（`500 / 400 / 300 / 200 / 100 / 50`）、`winner` 胜出态、版本回滚按钮及**「仅指令与资料，不授予执行权限」**提示 | **默认关闭**本机 `~/.claude/skills` 与 `~/.codex/skills` 扫描（严禁偷扫） | 同名冲突按有效优先级降序裁决；**高优先级被停用或未信任时，严禁静默回退到低优先级同名项** |
| **K1** 三种零门槛 Skill 创作与反馈沉淀 | `插件 → 技能` / 对话消息 | ① 对话起草 `SKILL.md`；② 本地目录/仓库导入；③ 消息 `👍/👎` → `[生成改进建议]` | 全部先进入**待审阅草稿区**（展示文件清单与说明摘要）；人工点 `[审查并安装]` 才启用 | 反馈仅保存在本地，不触发自动发布或后台 RSI | 纯说明草稿只做静态校验，不自动执行脚本；驳回保留审计记录 | 内容变动或哈希不一致时使旧审查作废 |
| **K1** `$Skill` 呼出与 `Skill Usage` | 对话输入框 / 底部状态栏 | 在输入框键入 `$` 或点 `$ Skill` 按钮；点底部状态栏 `Skill Usage` | 弹出当前项目可用且受信的 Skill 菜单插入 `$SkillName`；底部极薄状态栏点击可打开 **`Skill Usage` 透视面板**（展示本轮实际加载的 Skill、MCP 与来源） | 未信任、停用或禁止用户调用的 Skill 不进入执行 | 发送时由宿主再次复核权限与 `winner` 状态，绝不信前端传参 | 不可用 Skill 明确拒绝并说明原因 |
| **K2** `探索` 与 `连接的应用`（MCP）安全审阅 | `插件 → 探索 / 连接的应用` | 点击 `[审核并安装]` 或切换 MCP 三态授权 | `探索` 双列卡片展示官方 `✓` 与显式权限徽章（**纯 Skill 仅标 `仅指令与资料`；执行组件/连接器才标 `只读` / `需写前审批` / `完全访问权限`**），点按钮先弹**权限与清单审阅框**再安装；`连接的应用` 独立展示 **`1. 已启用 / 2. 已连通 / 3. 当前项目可用`** 及依赖该连接的 Bot 列表 | **飞书 v1.0 严格只读**（写审批划归 `v1.5`）；本机凭据永不上云 | 宿主强制注入 `projectId`（如 `daily_graph` 只读 MCP） | 全局已启用但当前项目未授权时明确提示授权入口 |

## 4. 最小对象与不变量

- `BotProfile`: `{ botId, avatar, displayName, role, host, harnessId, roleClass, roleRev, autonomy, projectIds[], skillIds[], triggers[], requiredMcpIds[], status(active|disabled), createdAt, updatedAt }`
- `BotTemplate`: `{ templateId, stage(research|diagnose|deliver), name, summary, samplePreview, firstActionAndBoundary, skillIds[], triggerLabel, requiredMcpIds[] }`
- `MemoryEntry`: `{ memoryId, scope(project|bot_global), projectId?, botId?, content, evidenceRefs[], status(draft|confirmed|user_edited|user_revoked|review_due), expiresAt?, fingerprint, reviewedAt }`
- `SkillRecord`: `{ skillId, name, source(project|team|personal|claude_user|codex_user|builtin), priority(500|400|300|200|100|50), enabled, trusted, currentVersion, versions[{version, summary}], botIds[], pendingDraft? }`
- `McpConnector`: `{ mcpId, name, mode(read_only|write_requires_approval), enabled, connectionState(connected|disconnected|unconfigured|error), authorizedProjectIds[], requiredByBotIds[], localOnlyCredential: true }`
- `ExtensionListing`: `{ extId, name, category(plugin|mcp|skill), verified, permissionTier(read_only|approval_write|full_access), summary, manifestFiles[], installed }`
- **四条硬红线**：
  1. Bot 不在左侧栏展开露出，仅保留左上 `🤖 Bot` 单一入口；
  2. Skill = 指令与资料，绝不等于执行权限；高优先级同名项停用时绝不静默降级给低优先级项；
  3. 本机 `~/.claude/skills`、`~/.codex/skills` 默认不导入，用户显式开启才读取；
  4. 跨客户记忆与图谱 MCP 零互通，本机 CLI 凭据与 Token 永不上云。

## 5. 四路径验收用例与对抗反例

| 路径 | 操作步骤 | 预期可观察结果 |
| --- | --- | --- |
| **正常** | 从 `Bot → 从模板创建` 预览「PR 评审」三件套（输出样例 + 安全边界 + Skill/触发器/GitHub 连接态）并创建；在 `插件 → 技能` 查看来源优先级、在输入框用 `$` 插入受信 Skill；打开底部 `Skill Usage` 核对加载清单 | 侧栏始终只有单一 `🤖 Bot` 入口；模板创建即完成最小配置；`$Skill` 准确插入且 `Skill Usage` 与实际授权一致 |
| **反查** | 在对话流点击 Bot 回复下的 `👎 → 生成改进建议` 生成待审阅 Skill 草稿；给某条临时记忆设 `+7天` 到期并点开行内记忆变更条 | 反馈生成的是 `pending` 草稿（绝不自动安装）；临时记忆带 `expires_at` 标签且不覆盖 `user_edited` / `user_revoked` |
| **异常恢复** | ① 尝试使用依赖未配置 `GitHub` 连接的 Bot 模板；② 模拟显式开启 `~/.claude/skills` 导入，存在与项目 `.daily/skills` 同名的 Skill 且将项目版停用 | ① 明示 `需要配置` 并提供跳转至 `插件 → 连接的应用`；② `winner` 严格停留于项目版（停用态），**绝不静默回退**至 `~/.claude/skills` 低优先级同名项 |
| **修改重开** | 在 `插件 → 探索` 经「审核并安装」安装扩展、编辑锁定记忆、回滚 Skill 版本后重开 | 权限确认、锁定记忆、回滚版本与本机 Skill 导入开关状态完全保持一致 |
| **对抗反例 1 · 偷扫本机 Skill** | 全新打开工作台（未勾选本机 Skill 导入） | 列表**绝不**出现 `~/.claude/skills` 或 `~/.codex/skills` 条目 |
| **对抗反例 2 · 反馈绕过审阅** | 对消息点 `👎 → 生成改进建议` | 仅在 `插件 → 技能 → 待审阅草稿` 新增草案，未经人工「审查并安装」**绝不**进入可用 Skill 列表 |
| **对抗反例 3 · 侧栏堆叠噪音** | 新建 5 个专职 Bot 后检查左侧导航栏 | 左侧栏依然保持极简三区，仅显示单一 `🤖 Bot` 入口，不展开 Bot 对话树 |
