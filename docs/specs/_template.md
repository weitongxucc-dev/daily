---
id: 001-example-issue
type: frontend | backend | ai-logic | infra-tool
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
---
# 施工单：<任务标题>

## 1. 目标与立项快照
- **基线提交**：`main @ <commit_hash>`（必须填写当前已提交的精确哈希，禁止以未提交工作区冒充基线）
- **关联产品规格**：`docs/product/specs/<spec>.md`（未写出轨迹级规格不得立项）
- **要解决的问题**：一句话说清本次 Issue 的业务或工程目标。

## 2. 防造轮子调研闸门（新建工具/架构/核心能力必填，未填不准派单）
- **能否直接通过现成 MCP / Skill / Tool 联动解决？**（写出已查方案与结论）：
- **能否直接嵌入成熟开源组件或沿用成熟设计解决？**（写出已查方案与结论）：
- **若必须自建，为何只能自建？**（说明无法被上述方案替代的核心业务理由）：

## 3. OpenDesign 视觉契约（前端/UI 单必填，未定稿不准派单）
- **关联设计稿**：`DESIGN.md` + `docs/design/<feature>.md`
- **必含交互状态**：空态 / 加载态 / 报错态 / 满载态
- **文案与美学底线**：严禁工程黑话、严禁廉价警告条、仅消费既定 Design Tokens。

## 4. 授权改动范围与绝对禁区
- **允许修改**：`path/to/fileA`、`path/to/dirB/`
- **绝对禁区**：`AGENTS.md`、`docs/README.md`、`docs/archive/`、`upstream/plane/`、`packages/plane-*`、全局测试超时配置、未列出的业务模块。

## 5. 本单专属红线（由主控从 `docs/lessons-inbox.md` 动态挑选 2～3 条挂载）
- [ ] 红线 1：...
- [ ] 红线 2：...

## 6. 验收清单与分级证据
- [ ] 四路径与真实性闭环验证：正常完成 / 反向核对（含禁止发生状态）/ 异常恢复（含取消与边界）/ 修改重开（含刷新持久化、零数据首启与多对象隔离；自然语言入口须附对抗反例）
- [ ] 宿主机硬门禁（`verify_commands`）全部 `exit 0`（由主控在宿主机实跑；改动 `apps/workbench` 必含工作台测试）
- [ ] 跨家族只读质检（Tab 2）裁决 `PASS` 或 `PASS WITH NOTES`（若带备注，须逐条确认属非阻断项并登记责任人与跟进位置），且 `git status --short` 确认质检零写入
- [ ] 云端 CI 目标检查项全绿
- [ ] 真实交互 / 视觉还原 / 端到端验收（若本单未覆盖，保持未勾选并注明边界）

## 7. 验证命令与实测结果
（由主控在宿主机门禁完成后回填真实命令、耗时与通过数）
