# P0-7 · 单人同时管理三个项目

## 【给主理人的 3 句话】

三个项目共 36 项工作，首页准确列出需要人决定的 5 项，少看 31 项，没有漏报或误报。
模拟合盖重开后，24 份已保存的草稿逐份一致，外发结果不明的那一项只要求人工核对，没有再次发送。
本轮验证了程序查找速度，真人能否在 30 秒内找齐，还要等界面可用后实测。

## 【AI 间技术交接块】

- 本机 macOS arm64，Node v22.23.2，SQLite 3.51.3，npm 10.9.8。分支 `weitongxucc-dev/008-exp-p0-7-board-control`，现场 HEAD `e7ff1b7b585c2cf219ea1b7a596b02bddf131c0d` 包含施工单基线 `ce17b36`。未提交、未推送。
- `schema.sql` 仅含 `WorkItem` 与项目成员权限表 `Member`。`board.mjs` 用 WAL、FULL 同步和写事务，按项目与本地编号定位。会议行动项和聊天转办各带来源锚点。四列、成员队列及首页直接读同一行，首页只选授权项目编号、项编号和固定决策类型，不读标题与草稿，不调用模型。
- `board.test.mjs` 在实验目录内新建临时数据库并清理。`bot.mjs` 为本地确定性执行器。三个项目复用相同的本地编号、来源编号、请求编号和 Bot 名称，每个项目各有取证和计算两个线程。六个连接分别接单、持租约写稿，全部到达同步点后主线程检查六项同时处于运行态，再释放线程。SQLite 写事务串行提交。
- 参照 P0-1、P0-3、P0-4 的项目授权、事务、租约和未知结果处理，零外部依赖。范围只覆盖正式看板项、每项一个直接上游、一次固定草稿外发。一个工作项完成只代表该项复核通过，不能据此认定部署、签收或业务改善。

### 休眠恢复后的定位基准

四列依次为待安排 9、进行中 4、待你确认 8、已完成 15。以下人工答案独立写在测试中，按项目和项编号逐条比对。另三项已有独立审查人，可由成员继续处理。普通接单、本人工作与已完成项也不打扰 FDE。

| 项目与本地编号 | 触发 | 首页决定 |
| --- | --- | --- |
| A / 1 | 核对范围从三笔扩大到五笔，原执行者无法继续提交 | 确认需求变更 |
| B / 1 | 取证失败，需选择后续路径 | 决定失败后如何继续 |
| B / 2 | 内部复核已通过，客户指出二次退回漏通知 | 确认客户退回处理 |
| C / 1 | 独立审查发现时钟口径冲突 | 裁决审查分歧 |
| C / 2 | 已记录外发，模拟回执丢失 | 结果待核对 |

第五类事件为合盖恢复。逻辑时钟前进 120 秒后关闭并重开数据库，60 秒租约到期的 A / 2 退回已接排队，显式重启后旧令牌仍不能覆盖稿件。C / 2 继续保持 `unknown`。另测发送中租约到期，迟到回执无法越过人工对账，原键可关联人工核实的回执。

对重开后已连接的库连续调用 200 次 `home()`，用 `performance.now()` 包围查询、排序和结果映射，断言在计时外。首次 0.0383 ms，P50 0.0207 ms，P95 0.0262 ms，最大 0.1108 ms。每次结果全等且耗时小于 30 秒。展示缩减率为 (36 − 5) / 36 = 86.11%，噪音占比为 0 / 5，漏报率为 0 / 5。计时后另加第六条待决策，验证不会截断。

### 反例与边界

- 同一请求双窗口重复确认只生成一个分配。无接单回执、排队后撤权或上游重开均阻断启动。提交和验收再查上游与输入版本。审批后待发送的稿件不可替换，变更范围或换租约后旧审批失效。
- 真人从确认到交稿未观察到工作线程或子进程启动，实验目录下没有新增工作目录，未产生 Bot 租约。停用所有专业成员并重开后，未指派项留在待安排，关键稿显示待独立审查。另选复核人后紫烟仍停用，作者无法自批。
- 仅授权 B 的连接无法打开 A、C，跨项目依赖和串用租约均被拒。36 项标题和所有非空稿件逐项核对项目归属。故意违反写盘约束时事务回滚并抛错。隔离结论限于可信宿主下的实验接口，未模拟绕过宿主直接访问数据库。
- 实测本地线程与 SQLite 文件。合盖、客户反馈、外发和审查内容均为故障注入，未操作真实机器电源、远端服务、模型或客户环境。未覆盖 GUI、真人计时、完整交付流程与生产权限体系。待主控复验和 Tab 2 独立质检。

### 从仓库根复现

```text
$ node scripts/check-governance.mjs
Governance check PASSED (AGENTS.md <= 120, docs/README.md <= 80, docs/architecture.md <= 100, links, consistency & safety OK).
exit 0

$ npm --prefix experiments/p0-7-board-control test
✔ meeting/chat, board, queue and Home follow one committed item (19.795375ms)
✔ admission, permission withdrawal, dependency fences and duplicate windows (15.980083ms)
✔ self work and solo Fdeer never dispatch, create a workspace or re-enable 紫烟 (12.000417ms)
✔ project grants, same local IDs, foreign dependencies, stale writes and persistence errors (7.922458ms)
✔ an unspent approval cannot authorize a changed scope or a new lease (11.030833ms)
✔ sleep during a durable intent, late receipt, manual reconciliation and no replay (7.434083ms)
✔ three concurrent clients, five incidents, WAL reopen and timed Home localization (122.993084ms)
ℹ projects=3 parallel=6 items=36 columns=9,4,8,15 drafts=24/24 writes=1 replays=0
ℹ Home=5/36 FP=0 FN=0 reduction=86.11% n=200 ms first=0.0383 p50=0.0207 p95=0.0262 max=0.1108
ℹ tests 7
ℹ suites 0
ℹ pass 7
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 255.72725
exit 0
```

上面摘录测试结果。Node 22 还会为主线程和各工作线程输出内置 SQLite 的实验性警告。
