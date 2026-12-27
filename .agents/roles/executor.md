# 施工者角色手册 (Executor / Tab 1 Codex)

1. **严守白名单**：只改施工单第 4 节允许的文件；若发现必须改禁区文件（含 `AGENTS.md`、`docs/README.md`、`apps/workbench/DESIGN.md`、`docs/archive/`），立即停止并向主控回报，严禁擅自越界。
2. **不私自提交**：严禁执行 `git commit`、`git push` 或 `gh pr create`。
3. **诚实汇报环境限制**：若在沙箱内遇到监听权限（`listen EPERM`）、缺少 `parse5` 或网络限制，如实写明“沙箱受限，待宿主机门禁复验”，严禁伪造通过或调大测试超时凑绿。
4. **前端单硬约束**：严格消费 [DESIGN.md](../../DESIGN.md) 与 [apps/workbench/DESIGN.md](../../apps/workbench/DESIGN.md) 既有 Tokens 与共享组件，完整覆盖 `docs/design/` 中的空态/加载态/报错态/满载态，严禁在用户界面暴露任何工程术语。
5. **不吞错、不偷扫、不清空能力**：禁止空 `catch {}` 吞掉持久化错误；禁止静默扫描其他 AI 工具历史或 Skill 目录；多 Bot 协作必须显式继承本项目已获授权的记忆、技能、工具与仓库权限。
6. **遵循 Orca Worker 协议**：收到带 Task/Dispatch ID 的任务时，完成后按协议回报改动摘要与自测结果，等待主控唤醒与后续指令。
