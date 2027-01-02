---
id: 022-m4-stage14-desktop-ai-chat-stage
type: frontend
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix apps/desktop test"
  - "npm --prefix apps/desktop run typecheck"
---
# 施工单：里程碑 4 阶段 14 · 桌面端 AI 对话台（基于 `ai-chat-design` Skill）

## 1. 目标与立项快照
- **基线提交**：`main @ 8cfb0d6`（`apps/host/` 阶段 1–13 `190/190` 零外部依赖；`apps/desktop/` `12/12` 已合入）
- **核心设计依据（主理人已确认）**：
  - 本机 Skill：`/Users/Zhuanz/.codex/skills/ai-chat-design/SKILL.md` 及专项参考（`references/workspace.md`、`composer.md`、`toolbar.md`、`design.md`、`multi-bot.md`、`build.md`、`workspace-tests.md`、`multi-bot-tests.md`、`assets/activity.css`）；
  - 全局视觉与交互宪法：[DESIGN.md](../../../DESIGN.md)（纯中性灰白材质阶梯、去气泡白纸面、零工程黑话、四类入口与状态真实性）；
  - 业务规格：[B–C 多 Bot 协作](../../product/specs/B-C-multi-bot-orchestration.md) · [E/G/J/L 工作区](../../product/specs/E-G-J-L-workspace-library-sync.md) · [E4 轨迹（本项目内已确认，不升格全局 Skill）](../../product/specs/E4-trace-and-evidence.md)。
- **要解决的问题**：以 `ai-chat-design` Skill 为唯一交互准则，在 `apps/desktop/` 正式构建 Daily 的 **AI 对话台**（侧栏「全部会话」自由对话 + 项目「讨论」多 Bot 协作流），直连真实 `daily-host` 接口，绝不触碰尚未确认设计的其他页面。

## 2. 防造轮子调研闸门
- 严格复用现有 React 19、`lucide-react`、`react-resizable-panels`、Electron 安全桥 `window.daily` 与既有 `apps/host/` 会话/技能/文档路由；**零新增外部 npm 依赖**，不引入第二份会话状态库，不修改 `apps/host/`。

## 3. OpenDesign / Skill 视觉契约
- 遵循 `ai-chat-design` 专项规范与 `DESIGN.md`：
  - **顶栏与右侧轮次导航**（`workspace.md`）：干净空态、会话列表/搜索/切换、不遮挡正文的右侧轮次跳转；
  - **单一视觉边界输入器**（`composer.md` + `toolbar.md`）：外框统一承载圆角/边界/焦点，内层透明编辑区，自增高与内滚，中文输入法安全 `Enter` / `Shift+Enter`，`+` / `@`（结构化对象与成员选择器，**严禁扫正文自动点名**）/ `/`（实时 `/skills/index` 技能选择器），**方案 A 左上方轻量引用条**（`↳ [标签] [+N]` 动态溢出，编辑态与发送后均左对齐），单行工具栏明确标注可见范围与回答者（如 `群内可见 · 请 XX 回答`）；
  - **消息流、W13 悬停底栏与多 Bot 规则**（`design.md` + `multi-bot.md`）：统一阅读顺序（署名 → 真实可核实的公开活动，短问不虚构 → 回答正文 → 悬停/聚焦消息底栏预留高度零位移且含真实复制反馈），上翻/选字/手动展开时保护阅读锚点，未解决的盲审分歧与错误保持可见；
  - **本项目 E4 轨迹**：保持现有样式不变，不抽成全局 Skill。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `apps/desktop/`（`electron/transport.ts`、`src/lib/bridge.ts`、`src/main.tsx`、`src/style.css`、新建模块化目录 `src/chat/` 及 `tests/`）；每个新增或修改文件 **≤ 300 行**。
- **绝对禁区**：
  - 未确认设计的页面：**严禁改造** `src/Meeting.tsx`、`src/Bots.tsx`、`src/Dock.tsx`（浏览器/设置/轨迹现有行为保持不变）；
  - **严禁触碰** `apps/host/`、`prototype/`、`packages/`、`docs/`、`scripts/`、`AGENTS.md`、`DESIGN.md`、任何全局 Skill 目录（`~/.agents/skills/`、`~/.codex/skills/`）；
  - **严禁** `git commit` / `git push`；**严禁**预填假会话、假消息或工程黑话文案。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [ ] **`[UI/状态真实性]` 零数据与真实持久**：点击「新建会话」0 写库，首次真实发送才持久化；刷新/重开完整恢复真实会话；无真实执行过程绝不虚构进度条或工具输出；空操作退出零留痕。
- [ ] **`[AI]` 严禁正则硬解点名与意图**：`@` 提及与 `/` 技能必须走结构化候选对象绑定；邮箱、网址、粘贴文本、引述文字绝不自动触发点名或技能。
- [ ] **`[UI]` 零工程黑话与隔离红线**：所有界面文案与错误提示说人话（禁露 `stderr`、`worktree`、`HTTP 500`、路径、内部枚举）；`electron/transport.ts` 严格白名单放行与敏感内容过滤。

## 6. 验收清单与分级证据
1. **安全桥接白名单扩展（`electron/transport.ts`、`src/lib/bridge.ts`）**：放行真实会话、盲审分歧裁决、冻结、项目技能索引与项目资料只读路由，保留敏感字段/路径过滤与中文 `safeMessage`。
2. **AI 对话台入口与生命周期（`src/main.tsx`、`src/chat/`）**：左侧栏「全部会话」筛选与新建会话（0 写库）、升格为项目讨论/任务；项目页签新增「讨论」（并行多 Bot 群聊、可见范围、盲审分歧人工裁决、冻结工作稿）。
3. **输入器、方案 A 引用条与单行工具栏（`src/chat/`）**：单框焦点、自增高收缩与内滚、中文 IME 安全、`+` / `@` / `/` 菜单键盘闭环、`↳ [标签] [+N]` 动态溢出、发送后空态不复用旧引用。
4. **消息流、W13 悬停底栏、轮次导航与阅读锚点保护（`src/chat/`）**：单列连续多 Bot 排布、W13 悬停/聚焦底栏预留高度零位移与真实复制反馈（含剪贴板拒绝提示）、上翻与选字不强制跳底。
5. **自动化与真机浏览器测试（`apps/desktop/tests/`）**：补齐路由白名单/脱敏单测与真实回环 `daily-host` 端到端 UI 测试（Playwright），覆盖 0 写启动、发送刷新恢复、IME/`@`/`/` 键盘、方案 A 引用溢出、W13 底栏零位移与复制、多 Bot 讨论与分歧裁决，并保持原有 `12/12` 与 `test:electron` 全绿。
- [ ] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [ ] Tab 2（Claude）跨家族只读质检通过且零写入

## 7. 验证命令与实测结果
（待主控在宿主机门禁完成后回填）
