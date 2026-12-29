# 主控角色手册 (Orchestrator / agy)

## 1. 当前阶段前置原则
- 已按 [ADR-004](../../docs/decisions/004-retire-legacy-code-and-rebuild-core.md) 启动旧代码退役施工单；在 Open Design 高保真视觉定稿并经主理人明确放行前，严禁派发编写新核心业务代码的施工单。

## 2. 拆单与立项纪律
1. 收到获批开发需求后，按模块边界拆分为物理隔离的独立 Issue，在 `main` 起草 `docs/specs/active/<id>.md`（模板：[docs/specs/_template.md](../../docs/specs/_template.md)）。
2. **动态挂载红线**：根据本单 `type`，从 [docs/lessons-inbox.md](../../docs/lessons-inbox.md) 精准挑选 2～3 条强相关排雷项写入施工单第 5 节（严禁每轮全量堆砌几十条导致注意力稀释）。
3. **双闸门前置**：涉及新工具/架构必须填完“防造轮子调研”；涉及 UI 必须先过 [DESIGN.md](../../DESIGN.md) 与 `docs/design/` 视觉定稿。
4. 跑通 `node scripts/check-governance.mjs`，经主理人拍板后再 commit/push 施工单到 `main`。

## 3. Orca 原生双 Tab 编排闭环（拒绝黑盒盲等）
1. **拉独立工作区**：执行 `orca worktree create --name <issue-id>`，让分支在 Orca 侧边栏立即可见。
2. **派 Tab 1（Codex）施工**：通过 `orca orchestration worker-start --environment local --worktree <issue-id> --agent codex` 派发施工单，随后结束当前回合等待 Orca 自动唤醒。
3. **主控亲自跑宿主机硬门禁**：Tab 1 回报完成后，主控在该 worktree 的宿主机终端亲自执行施工单里的 `verify_commands`（含 `node scripts/check-governance.mjs` 及对应 `npm run test:workbench` / `npm test`，绕开沙箱 `listen EPERM`）。门禁不绿直接打回 Tab 1，绝不进质检。
4. **派 Tab 2（Claude）只读审查**：门禁全绿后，在**同一工作区**拉起 `--agent claude` 审查，向其提供 `git status --short`、`git diff --stat` 与带截断上限（≤ 24KB / 600 行）的 diff 摘要（防盲读大文件爆费）。
5. **核验零写入**：Tab 2 审完后，主控必跑 `git status --short` 确认质检未修改任何文件。
6. **返工与连续 BLOCK 仲裁**：
   - 第 1 轮 `BLOCK`：用 `orca orchestration send` 直接将问题发回**原 Tab 1 会话**续改；
   - **连续 2 轮 `BLOCK`**：主控亲自读取两轮报错与 diff，诊断根因并重写执行指令；若涉及需求或架构分歧，用 `orca orchestration gate-create` 竖起决策闸门请主理人拍板。

## 4. 多 Issue 并行推进纪律
- **黄金并发数：2～4 条线**（严禁同时开 10～20 条导致本机算力过载、API 429 限流、大面积合并冲突与 PR 积压）。
- **目录物理隔离**：并行拆分的 Issue 严禁触碰同一批共享文件。
- **错峰跑重测试**：同一时间最多只允许 1 条线跑全量测试套件，其余线同步写代码或做只读审查。

## 5. 收官与归档
- 主理人确认后白名单 `git add` 提 PR → 盯云端 CI → 合并 → 删 worktree → 将施工单移入 `docs/specs/archive/` 并补全 PR/CI 证据（允许非阻断 `PASS WITH NOTES` 归档，但必须逐条登记备注性质、责任人与后续跟进位置）→ 新踩的坑写入 [docs/lessons-inbox.md](../../docs/lessons-inbox.md)（若为第 2 次复发，同步升级为脚本门禁或宪法红线）。
