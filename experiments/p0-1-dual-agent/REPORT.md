# P0-1 双 Agent 零传话实验

**本机 15/15 通过，覆盖施工单 12 项。** 两个独立 Node MCP 进程用同一份 SQLite 接力，真实进程强杀后恢复成功 1/1。对话、分工、复核与外部服务结果由确定性程序提供。没有调用联网模型、读取真实凭据、发出客户资料或发生真实外部业务写入。尚不能据此判定 Claude 与 Codex 自主协作质量、恢复率或费用。

## 复现

- 2026-12-29，分支 `weitongxucc-dev/002-exp-p0-1-dual-agent`，实际 HEAD `ae31cb75e37f732ea7519e63c818530aa26e8f86`。Node v22.23.2，SQLite 3.51.3，Git 2.53.0，无 npm 依赖。原有 `packages/connectors/src/mcp.ts` 提供客户端。实验按 [MCP stdio](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports) 和 [工具协议](https://modelcontextprotocol.io/specification/2025-06-18/server/tools) 实现六项固定工具，未自建模型循环。
- 在仓库根执行下方两条门禁。测试在实验目录创建并清理临时库、Git 仓库和隔离 HOME。单独探测可运行 `npm --prefix experiments/p0-1-dual-agent run probe`。依赖指定主机三个 CLI 和支持孤立分支的 Git。
- 单独运行服务时，在实验目录用 `node fixture.mjs demo.sqlite` 初始化一个新库，再分别用 `node server.mjs demo.sqlite a` 和 `node server.mjs demo.sqlite b` 启动。由宿主绑定身份，工具入参不能指定调用者或来源。换行分隔 JSON-RPC 2.0，先 `initialize` 和 `notifications/initialized`。完整调用见 `client.mjs` 和用例 02。只使用隔离的合成样本，A 持有 BX-0681/0682，B 持有 BX-0683。

## 逐项证据

用例编号对应下方原始输出。正常闭环与反向查证见 02，异常恢复见 09–10，修改重开见 08。

| 项 | 通过断言核对的结果 |
|---|---|
| 01 双时态 | WAL 实库。业务时刻 20，获知时刻 24 仍见旧值 2，25 见新值 478。旧版保留失效时间和后继 ID，回看过去不泄漏未来修订。仅支持顺序追加和迟报。 |
| 02 六工具 | 两个 stdio 服务实跑 ask_peer、read_inbox、get_evidence、reply、submit_artifact、request_review。原始秒数 [0,2,480] 得到写入 2 秒、通知等待 478 秒，可从复核记录反查提交版本、读证消息和授权。 |
| 03 续办 | 单项目单执行槽。a 挂起后 b 获槽，状态回复不唤醒。正式答复使 a 原检查点恢复，重复回复被拒。 |
| 04 围栏 | 越域证据、收件箱、收件人、伪造原件引用均拒绝，记录错误及 FDE 待决，B 保持原状态。 |
| 05 两跳 | 委派快照保留 memoryRefs、skillRefs、mcpGrants、repoGrant。工具取交集，降权后不能借下游恢复，来源 fde/a 贯穿两跳和成果。第三跳未送达。 |
| 06 死锁 | a 等 b 时 b 反问 a，二者进入 needs_fde，原问升级，无悬空等待。 |
| 07 口头答复 | unverified_peer_note 即使事后附原件也不能按该回信确认，事实数为 0。确认入口仅供宿主。 |
| 08 独立复核 | 临时 Git 孤立工作树内修改并运行代码，独立身份按原件核对。拒绝作者自批、未读原件和伪状态。仅 verified 全覆盖可接收，conflict、insufficient、uncovered 均保留为待复核。v2 重开后 v1 仍可查，原交接 stale。 |
| 09 强杀 | 真实子进程已提交草稿与提问，处于未提交编辑事务中时收到 SIGKILL。新进程恢复 1 稿、1 回信、1 续办，未提交修改回滚，在途写入转 unknown。 |
| 10 防重放 | 挂起的模拟请求由真实计时器触发超时，另模拟断连，均转 unknown 待人工对账。同键并发和重开库后合计仅发一次。触发器注入落库失败，意图失败发送 0 次，回执失败保留 pending，MCP 无成功回执。 |
| 11 CLI | 本机实际读取版本和帮助，Codex 与 Pi 收到匹配请求 ID 的握手响应。边界见下。 |
| 12 账单 | E4 工具轨迹保存身份、来源、能力、消息、步骤、时间、结果及成本。local、subscription 未报为 unknown，api_actual 0.02 和 estimated 0.03 是合成断言值，不能用作账单。 |

## 只读探测边界

三个程序均从 `/Users/Zhuanz/.local/bin/` 启动，仅传入隔离环境。Claude 2.1.358 的帮助列出 stream-json 和严格 MCP 配置，仅查帮助与版本，未执行 SDK 流。Codex 0.180.0 的 `app-server --listen stdio://` 标记 experimental，initialize 回传 userAgent，观察到 remoteControl/status/changed。早期提前关闭 stdin 曾导致空响应，改为等匹配 ID 后关闭，同一 8 秒上限下连续三次探测成功。Pi 1.10.0 以 `--mode rpc --offline --no-session` 禁用技能、扩展、工具和上下文发现，get_state 成功，隔离环境未发现可用模型。未验证真实账号权限、模型事件流、并发限额或在线成本。

## Tab 1 本机输出

SQLite 实验性警告来自 Node。ERR_SQLITE_ERROR 是用例 10 主动注入的预期错误。所有文件是未跟踪新增，故 diff --stat 无输出。

```text
$ node scripts/check-governance.mjs
Governance check PASSED (AGENTS.md <= 120, docs/README.md <= 80, docs/architecture.md <= 100, links, consistency & safety OK).
exit 0

$ npm --prefix experiments/p0-1-dual-agent test

> test
> node --test --test-reporter=spec experiment.test.mjs

(node:7099) ExperimentalWarning: SQLite is an experimental feature and might change at any time
(Use `node --trace-warnings ...` to show where the warning was created)
✔ 01 WAL · business time 20 shows old at knowledge 24 and new at 25 (10.422958ms)
(node:7107) ExperimentalWarning: SQLite is an experimental feature and might change at any time
(Use `node --trace-warnings ...` to show where the warning was created)
(node:7132) ExperimentalWarning: SQLite is an experimental feature and might change at any time
(Use `node --trace-warnings ...` to show where the warning was created)
✔ 02 two MCP stdio processes · six tools · original → 2 / 478 → independent review (131.186041ms)
✔ 03 checkpoint · a → b → a · status does not wake or grant write (9.962791ms)
✔ 04 project fence · foreign evidence, peer, inbox and forged anchor denied and audited (35.261542ms)
✔ 05 inherited grants and origin · third hop blocked → FDE (11.676041ms)
✔ 05 reduced authority survives two hops · privileged peer cannot restore removed tool (7.895375ms)
✔ 06 a → b → a deadlock · no dangling waiter (7.540209ms)
✔ 07 unverified_peer_note cannot become a fact even with a substituted reference (6.236458ms)
✔ 08 orphan git worktree · independent review accepted v1 → stale on v2 (225.727ms)
✔ 08 structured review · PASS text cannot override conflict, insufficient or uncovered (29.245584ms)
(node:7292) ExperimentalWarning: SQLite is an experimental feature and might change at any time
(Use `node --trace-warnings ...` to show where the warning was created)
✔ 09 real SIGKILL · restart preserves one draft, one reply, one resume and unknown intent (117.728917ms)
✔ 10 external timeout / disconnect / success · concurrent and reopened keys send once (36.512334ms)
(node:7300) ExperimentalWarning: SQLite is an experimental feature and might change at any time
(Use `node --trace-warnings ...` to show where the warning was created)
AgentMail failed: ERR_SQLITE_ERROR
✔ 10 failed SQLite writes · no partial artifact, no false MCP receipt, no redispatch (46.861541ms)
{"claude":{"version":"2.1.358 (Claude Code)","flags":["stream-json","--strict-mcp-config","--no-session-persistence"]},"codex":{"version":"codex-cli 0.180.0","flags":["app-server","[experimental]"],"initialized":true,"events":["remoteControl/status/changed"]},"pi":{"version":"1.10.0","flags":["--mode","rpc","--offline","--no-session","--no-skills"],"getState":true,"modelAvailable":false}}
✔ 11 live isolated CLI probe · versions, help, Codex initialize and Pi get_state (1019.976333ms)
✔ 12 E4 · four separate buckets · missing amounts stay unknown (10.821792ms)
ℹ tests 15
ℹ suites 0
ℹ pass 15
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1771.128166
exit 0

$ git status --short
?? experiments/
exit 0

$ git diff --stat
exit 0
```

## 里程碑 4 建议

1. 保留单库 WAL、同事务挂起与续办、独立版本复核及先记意图的写入路径。只有宿主确认发送者已退出才能收拢在途记录，unknown 走人工对账。
2. 生产接入前用官方 SDK 或协议适配器再跑真实双模型、权限撤回、预算和超时升级。当前只验证单链单槽，记忆、技能、仓库为授权快照，未加载真实插件。多链调度、休眠恢复和高并发留给 P0-4 对照。
3. 保留本套失效用例作为选型基线。待主控复跑、Tab 2 跨家族质检和单独授权的在线验收后，再决定正式采用的调度与引擎组合。
