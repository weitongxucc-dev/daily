# Daily 当前排期（单线板）

- **更新日期**：2026-12-27
- **原则**：同一时间只推进 **1 个明确里程碑**；未确认轨迹级规格前不开写业务代码。

## 当前所处位置

- [x] **里程碑 0 · PRD 与文档治理定案**
  - 完成旧文档物理归档（`docs/archive/` + Git 标签 `archive/pre-v1-reset-2026-12-27`）
  - 确立唯一活文档体系：`AGENTS.md`、`docs/PRD.md`、`docs/DATA-CONTRACT.md`、`docs/ARCHITECTURE.md`、`docs/METHODOLOGY.md`、`docs/specs/`、`apps/workbench/DESIGN.md`

## 接下来 4 步（按顺序串行）

1. **里程碑 1 · 代码增删改路线拍板（`ADR-0002`）**
   - 对照已定案的 `docs/PRD.md` 与 `docs/DATA-CONTRACT.md`，逐模块裁定现有 `apps/workbench`、`apps/desktop`、`packages/*`、`upstream/plane`、`android/` 的「保留 / 改造 / 冻结 / 删除」，敲定原地瘦身还是干净重建新核心壳。
2. **里程碑 2 · 补齐第 1、2 次实战交付必需的轨迹级规格（`docs/specs/`）**
   - 优先补齐：`F1–F4 快捷会议与双轨原音 ASR`、`G3/G5 渐进组织与企业流程图谱 MCP`、`B1/B2/C1–C4 多 Bot 编队与团队合稿`、`D1–D5 收件箱审批与 unknown 对账`。
3. **里程碑 3 · 清洗 GitHub 现有 32 张开放 Issue**
   - 按新 PRD 与 `ADR-0002` 范围，保留核心并重写验收条件，把非 v1 票明确标记原因后延期关闭。
4. **里程碑 4 · 实施并跑通第一次与第二次连续实战交付**
   - 拿同一脱敏客户案例（`BX-0681` 退单 → `H-07 / S-01` → `RC1` 退回 → `RC2` 修复 → 发布与回滚）验证端到端闭环。
