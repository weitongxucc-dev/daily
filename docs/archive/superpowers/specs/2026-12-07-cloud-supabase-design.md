# Daily 云端化设计（Supabase 路线）

## 状态

- 日期：2026-12-07
- 决策状态：用户已逐段确认，本文为汇总
- 影响范围：`docs/product-boundary.md` 、PRD §3–§6、`docs/architecture/desktop-client.md`、`docs/issue-roadmap.md`
- 本文只定义目标架构与迁移路径，不包含实施计划

## 1. 背景与动机

内部 FDE 团队在同一 Engagement 内完成调研诊断、软件交付和业务验收。Supabase 保存跨设备使用的领域数据。参谋持续读取已授权的新材料，提出问题和行动建议，由 FDE 确认后推进执行。首版同时支持本地 Runtime 和独立托管的云端 Runtime。

## 2. 决策记录

| 决策 | 选择 | 理由 |
| --- | --- | --- |
| 云端动机 | 多设备同步（单用户） | 首个同步用例是同一用户跨设备继续同一项客户交付 |
| 客户端形态 | 保留 Electron | 本地能力（REA CLI、本地文件、Terminal、GitHub 写入）全部保住 |
| 断网行为 | 在线优先 | 写操作必须联网；不需要冲突合并引擎 |
| 部署方式 | 官方托管云 | 不自托管，运维成本最低 |
| 技术路线 | Supabase | Postgres + Auth + RLS + Realtime + Storage 一体 |
| Evidence 内容 | 全量上云 | 多设备体验一致；原始大结果进 Storage |
| 实体间引用 | 保留 JSONB 数组 | 改动最小，现有代码直接读这些数组 |
| 写入一致性 | 幂等键 + 最终一致 | 复用现有 `idempotencyKey`；不把业务逻辑写进 SQL |
| 第三方凭据 | 留本机 | GitHub token、REA CLI 环境变量继续用 `safeStorage`；服务端不持有能写用户仓库的凭据 |
| 云端 schema 范围 | 归属骨架到位 + 先补问题层 | PRD 的产品是团队平台；按单用户 owner 定型会导致后续重做归属模型和 RLS |

## 3. 架构与数据边界

```text
Renderer
  只做界面与输入。不发网络请求，不接触任何凭据。

Main Process
  持有 Supabase session：access token 驻内存，refresh token 用 safeStorage 加密落盘。
  负责 IPC sender 校验、路径授权、进程监督（现有职责不变）。

Local Runtime
  REA CLI、本地文件、GitHub 写入、Terminal 全部留在本机。

独立托管的 Cloud Runtime
  在限定的 Engagement 和任务权限下领取云端 Run，使用已授权的云端资料执行，回传运行状态、证据与审计。桌面退出后，云端任务仍可推进。

Supabase
  领域数据（Postgres）、身份（Auth）、行级隔离（RLS）、变更推送（Realtime）、大对象（Storage）。
```

权威归属：

- **云端 Postgres 是领域数据的唯一权威。**
- **本地磁盘降级为两样东西**：只读缓存（启动时快照，断网可浏览）和 Run 产物 outbox（断网时本地执行产生的 Evidence、Artifact、Audit 暂存，联网后上传）。
- 写操作必须联网，失败直接提示，不排队。

代码落点：

- `packages/contracts` 统一采用 Engagement 并补充问题层、解决方案子空间与 Runtime 归属。旧数据导入保留原 ID 和引用。
- `packages/runtime` 的 store 全部抽成 async interface。
- Supabase 实现放入新包 `packages/cloud-store`，runtime 不依赖 supabase SDK，测试不需要网络。

## 4. 数据模型与权限

### 4.1 归属骨架

现状只有 `Project` 带 `workspaceId`；`Issue` 只有 `projectId`；`Evidence`、`Agent`、`Run`、`ContextPackage`、`Artifact`、`Verification` 没有任何工作区归属。RLS 需要每张表都能判定归属。

首批用户是内部 FDE 团队，必须遵守 PRD §5 的客户资料边界。因此归属骨架一次设计到位，不按"单用户 owner"定型：

```text
tenants
  └─ workspaces
       ├─ workspace_members (user_id, role)
       └─ engagements          （取代当前代码中的 Project）
            └─ stages / issue_types / issues / runs / evidence / ...
```

所有业务表带 `workspace_id` 列（反范式），写入时由 store 填充。RLS 策略统一走成员关系：

```sql
workspace_id in (
  select workspace_id from workspace_members where user_id = auth.uid()
)
```

不使用 join 链（issue → engagement → workspace），因为 RLS 中的多级 join 既慢又脆。

**本次不实现**：完整的八层细粒度权限（Workspace / Engagement / Stage / Issue / Evidence / Connector / Runtime / Deliverable）留到真正有成员协作之后再做。本次只保证骨架能容纳它 —— 每张表都有 `workspace_id`，且策略入口是成员关系而不是单一 owner。

客户端使用 anon key + 用户 JWT。service role key 不得进入客户端。

### 4.2 表清单

**归属骨架（新增）**：`tenants` `workspaces` `workspace_members`。

**问题层（新增）**：`problems` `hypotheses` `decisions`。见 PRD §3 的对象语义与 §6 的验收。

**现有 store 支撑的表**，其中 `projects` 更名为 `engagements`：

| 来源 store | 表 |
| --- | --- |
| `workspace.json` | `workspaces` `engagements` `stages` `issue_types` |
| `issues.json` | `issues` |
| `agents.json` | `agents` |
| `runs.json` | `runs` `domain_events` |
| `squads.json` / `squad-runs.json` | `squads` `squad_runs` |
| `pending-runs.json` | `pending_executions` |
| `evidence.json` | `evidence` |
| `context-packages.json` | `context_packages` |
| `deliverables.json` | `deliverables` |
| `artifacts.json` / `verifications.json` | `artifacts` `verifications` |
| `audit.json` | `audit_records` |

需要新建 `solution_spaces`、Runtime 注册与任务归属记录、`connector_calls`（见 §7.2）。解决方案子空间属于 Engagement，连接来源 Problem、开发 Issue 与验收结果。

EvidenceBundle、Skill、Workflow、Gate 和 DomainPack 的独立存储另行细化。

### 4.3 JSONB 列

直接映射现有嵌套结构：`issues.custom_fields` / `completion_criteria` / 引用 ID 数组、`issue_types.field_definitions`、`evidence.normalized_result` / `coverage` / `limitations` / `unknowns` / `parent_evidence_ids`、`context_packages` 的 findings 与 contradictions、`connector_calls.input` / `output`、`runs.error`。

`engagements` 的目标、范围、约束、客户、参与者和资料边界（PRD §2–§3）先以 JSONB 承载，待结构稳定后再拆列。

需要反向查询的数组列加 GIN 索引；当前数据量下不必预先优化。

### 4.4 待清理的残留字段

`SyncMetadata`（`Issue.sync`、`Evidence.sync`）和 `Issue.externalId` 是 Plane 同步方案时代的残留。云端权威后 `sync` 字段失去意义，建议在 Stage 0 一并删除；`externalId` 当前无写入方，同样建议删除。

## 5. 存储层与同步

### 5.1 Stage 0：存储层抽象（行为不变）

13 个 `JsonFile*Store` 全部抽成 async interface，全部方法返回 `Promise`。其中 4 个当前没有 interface：`JsonFileIssueStore`、`JsonFileAgentStore`、`JsonFileDeliverableStore`、`JsonFileWorkspaceStore`。

波及范围：`apps/desktop/src/main/services/daily-runtime.ts`（1661 行）的每个调用点，以及仓库全部 24 个测试文件。行为保持不变，可以独立验证、独立提交。

其中 `packages/connectors/src/github.test.ts` 和 `packages/runtime/src/coordinator.approval.test.ts` 当前没有被 `npm test` 覆盖（单独运行可通过），Stage 0 应一并接入。

同时把状态机校验从 store 上移到 runtime 纯函数。当前 `InMemoryRunStore.transition` 等方法内含合法性校验并抛 `InvalidRunTransition`；如果校验留在 store，云端实现就要用 SQL 重写一遍，两边容易漂移。上移后 store 只负责持久化，两种实现共享同一套规则。

### 5.2 Stage 3：Supabase 实现

新增 `Supabase*` 实现，工厂按配置选择文件实现或云端实现。文件实现继续服务测试和迁移。

### 5.3 多设备同步

订阅 `postgres_changes`，filter 为 `workspace_id=eq.X`。收到变更后失效对应集合并重新拉取，不做增量合并。

### 5.4 审批跨设备约束

FDE 可以在任一已授权设备审批。恢复位置取决于 Run 绑定的 Runtime。依赖本机文件或凭据的任务等待原设备上线；云端任务由获授权的托管 Runtime 恢复。UI 显示执行位置、审批状态及等待原因。云端持久化可公开给工作区成员的任务摘要和恢复标识，设备凭据及含凭据的原始输入留在本机。

### 5.5 写入一致性

沿用现有 `idempotencyKey` 防重复，允许短暂的中间状态（例如 Run 已创建但 Evidence 尚未落库）。异常靠补偿与重试处理，不引入 Postgres 函数封装业务逻辑。

## 6. 凭据、迁移与错误处理

### 6.1 凭据

| 凭据 | 位置 |
| --- | --- |
| Supabase access token | 主进程内存 |
| Supabase refresh token | 主进程 `safeStorage` 加密落盘 |
| GitHub token | 本机 `safeStorage`，每台设备各配一次 |
| REA CLI 环境变量 | 本机，每台设备各配一次 |

Renderer 不接触任何凭据。第三方凭据留本机的代价是换设备需要重新配置 GitHub token 和 REA CLI，这是明确接受的结果。

### 6.2 迁移

一次性导入：从 `dataDirectory` 的 13 个 store JSON 提取允许上云的领域字段，按 id 幂等导入。`pending-runs.json` 只导入任务摘要和恢复标识，导入前备份。导入后本地 JSON 降级为只读缓存。首次登录时把现有 workspace 归属到该账号。

另外 3 个配置文件**不上传**：`github-config.json`（含加密的 GitHub token）、`rea-config.json`（含 REA 环境变量，可能有密钥）、`workspace-config.json`（本机路径与当前项目选择）。它们属于设备配置，按 §6.1 留在本机。

### 6.3 错误处理

- 断网：读走缓存；写操作直接失败并提示。例外是 Run 产物进 outbox。
- session 过期：主进程自动 refresh；refresh 失败时弹出登录。
- RLS 拒绝：按"数据不存在"处理，不暴露策略细节。

## 7. 现状核查发现

以下两点在核查代码时确认，必须在云端化之前处理。

### 7.1 `pending_executions` 未脱敏（安全）

`packages/runtime/src/coordinator.ts:150` 的 `connectorCall.input` 使用了 `sanitizeJsonValue` 脱敏，但 `:156` 的 `pendingExecutions.save()` 传入的是 `toJsonValue(input.input)`，**没有脱敏**。`context` 字段同样是原始 JSON 克隆。

后果：connector 输入中的 token、secret、api key 会以明文写入 `pending-runs.json`，云端化后会原样进入数据库。

这条路径不能简单改成脱敏，因为 `approveAndResume` 需要用原始输入真正执行 connector call。可行方向：存储时脱敏并同时保留一份仅供本机使用的加密原始输入，或在 connector 契约上区分"可持久化的输入"与"仅内存的凭据"。需要在实施计划中单独设计。

### 7.2 Connector call 不留痕（审计）

`ConnectorCall` 只在 `coordinator.ts` 中于内存构造并随结果返回，没有对应 store。`Run.connectorCallIds` 在 `packages/runtime/src/index.ts:218` 初始化为空数组，全仓库没有任何写入点。

后果：PRD §4.3 要求的 Issue 执行记录在工具调用这一层是断的。云端化是补上 `connector_calls` 表的合适时机，同时能给 §5.5 的最终一致写入提供幂等依据。

## 8. 测试策略

- Stage 0 之后，现有测试继续跑文件实现，不受影响。
- **store 契约测试**：同一套测试同时跑文件实现和 Supabase 实现，保证云端行为不漂移。这是本方案最关键的新测试类型。
- **RLS 双用户测试**：两个账号互相看不到对方数据。不做这个，权限就是空的。
- 集成测试使用 Supabase 本地实例（Docker）。
- 真实 Electron 验收仍然欠着（DAILY-011），云端化后需增加登录流程的真机验收。

## 9. 实施阶段

```text
Stage 0  存储层 async 化 + 抽接口 + 状态机校验上移 + 清理残留字段
Stage 1  对象模型补齐：Engagement 语义、Problem / Hypothesis / Decision、Solution Space、成员与角色骨架
Stage 2  Postgres schema + RLS + 身份（登录、session 持久化）
Stage 3  Supabase store 实现 + 契约测试 + 一次性导入工具
Stage 4  本地与托管云端 Runtime 调度、审批恢复、Realtime 多设备刷新
Stage 5  只读缓存 + Run 产物 outbox
Stage 6  同一 Engagement 内的诊断、开发、验收与反馈迭代联验
```

Stage 0 不依赖云端账号，可以立即开始。

Stage 1 按 PRD §3 校准对象关系，再据此确定云端 schema。

Stage 2 之前需要先处理 §7.1 的脱敏问题。

## 10. 产品与实施依据

产品边界见 `docs/product-boundary.md`。PRD §2 定义 FDE 工作流程，§6 定义连续验收。桌面进程调整与工程任务分解分别由架构文档和 Issue 路线图跟进。

## 11. 未决事项与风险

- **平台细节需要核对**：本文基于 2026 年 6 月的平台知识。架构层面的差异（Postgres 与 SQLite、有无内置 Auth 与 Realtime）稳定，但 Supabase 当前配额、价格和功能集需要在 Stage 1 之前核对一次。
- **数据边界变化**：Evidence 全量上云后，本地文件内容和 REA 分析结果会离开本机。授权时须展示上传范围；设备凭据不上传。
- **outbox 与 Run 状态**：断网时本地执行的 Run，其状态在云端如何表达（云端显示 queued、本地已完成）需要单独设计，本文只给出 outbox 方向。
- **第三方凭据的多设备成本**：换设备需要重新配置 GitHub token 和 REA CLI，验收时需要覆盖"新设备从零配置"的完整路径。
- **租户与 Workspace 的关系**：一个租户是否对应多个 Workspace、租户是否等同于个人账号，PRD 没有定义。`tenants` 这一层是否首版就建，取决于此。
- **`Project` 更名为 `Engagement`**：产品、界面和代码契约统一使用 Engagement。迁移需验证已有 Project 的阶段、Issue 和引用可完整恢复。
- **八层权限的延后是否可接受**：本次只做归属骨架，细粒度权限留到有成员协作之后。需要确认这个延后不会影响 PRD §5 的 Engagement 资料隔离要求。
