---
name: Daily
description: 面向单人本地优先 L4 AI 专业团队工作台，采用纯中性丝绒冷灰底壳、悬浮纯珍珠白纸面与克制微光层次（严格零暖黄零米色）。
colors:
  bg: "#f2f3f5"
  paper: "#ffffff"
  panel: "#f7f7f8"
  border: "#e5e6ea"
  ink: "#141518"
  mute: "#686b73"
  soft: "#f2f2f4"
  accent: "#2454bd"
  accent-ink: "#fff"
  danger: "#a42f25"
  accent2: "#e6eaf1"
  line: "#cbd6f2"
  green: "#327763"
  greenbg: "#e3f1e9"
  rail: "#f2f3f5"
  railtext: "#5a5c63"
  dark-bg: "#101114"
  dark-paper: "#16171b"
  dark-panel: "#1c1d21"
  dark-border: "#2a2c32"
  dark-ink: "#f2f3f5"
  dark-mute: "#9a9fa9"
  dark-soft: "#1e2026"
  dark-accent: "#a6bfff"
  dark-accent-ink: "#121316"
  dark-danger: "#ffaaa3"
  dark-accent2: "#2c3747"
  dark-line: "#5e4a70"
  dark-green: "#a4dcc9"
  dark-greenbg: "#29433b"
  dark-rail: "#101114"
  dark-railtext: "#c5c6cd"
  review: "#795418"
  review-bg: "#fff0cf"
  failed: "#8c3a32"
  failed-bg: "#ffe4df"
typography:
  welcome:
    fontFamily: "var(--font-ui)"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.3
  name:
    fontFamily: "var(--font-ui)"
    fontSize: ".8125rem"
    fontWeight: 400
    lineHeight: 1.5
  title:
    fontFamily: "var(--font-ui)"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.3
  heading:
    fontFamily: "var(--font-ui)"
    fontSize: ".9375rem"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "var(--font-ui)"
    fontSize: ".8125rem"
    fontWeight: 400
    lineHeight: 1.5
  message:
    fontFamily: "var(--font-ui)"
    fontSize: ".8125rem"
    fontWeight: 400
    lineHeight: 1.6
  input:
    fontFamily: "var(--font-ui)"
    fontSize: ".8125rem"
    fontWeight: 400
    lineHeight: 1.6
  secondary:
    fontFamily: "var(--font-ui)"
    fontSize: ".75rem"
    fontWeight: 400
    lineHeight: 1.5
  action:
    fontFamily: "var(--font-ui)"
    fontSize: ".8125rem"
    fontWeight: 400
    lineHeight: 1.5
  status:
    fontFamily: "var(--font-ui)"
    fontSize: ".75rem"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  control: "6px"
  button: "7px"
  row: "8px"
  composer: "12px"
  dialog: "14px"
  canvas: "14px"
spacing:
  compact: "6px"
  group: "8px"
  canvas-gap: "8px"
  row: "12px"
  section: "18px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    typography: "{typography.action}"
    rounded: "{rounded.button}"
    padding: "6px 11px"
  button-default:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.action}"
    rounded: "{rounded.button}"
    padding: "6px 11px"
  field:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "8px 10px"
  channel-selected:
    backgroundColor: "{colors.accent2}"
    textColor: "{colors.ink}"
    rounded: "{rounded.row}"
    padding: "9px"
  filter-selected:
    backgroundColor: "{colors.accent2}"
    textColor: "{colors.accent}"
    rounded: "{rounded.control}"
    padding: "3px 7px"
  task-card:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.ink}"
    rounded: "{rounded.row}"
    padding: "13px 15px"
  status-review:
    backgroundColor: "{colors.review-bg}"
    textColor: "{colors.review}"
    typography: "{typography.status}"
    rounded: "{rounded.control}"
    padding: "3px 7px"
  composer:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.composer}"
    padding: "12px 14px 9px"
---

# Daily 现行设计规范

本文件仅维护当前有效的视觉令牌、布局与组件规则（自退役前的 `apps/workbench/DESIGN.md` 迁移保留，原件见保护标签 `archive/pre-code-cleanup-2026-12-27`）。产品信息架构与功能边界见 [docs/product/prd.md](../product/prd.md)，交互验收方法见 [docs/product/methodology.md](../product/methodology.md)。历史设计提案与旧版审计已归档至 `docs/archive/workbench-DESIGN-history-2026-12-15.md`（不作为现行依据）。

## 1. 视觉与排版基线

- **色值与主题**：以上方 YAML 头部为维护源，浅色（纯中性丝绒冷灰底壳 + 悬浮纯珍珠白纸面，严格零暖黄零米色）与深色液态石墨主题沿用同一语义令牌，正文、弱文与强调色对比度至少 `4.5:1`，图标/焦点/状态线至少 `3:1`。不得仅用颜色传达状态，必须附带文字。
- **字体**：不联网加载字体。Windows 优先 `Segoe UI Variable Text / Segoe UI`、`Noto Sans SC / Microsoft YaHei UI / 微软雅黑`；macOS 优先系统界面字体与苹方；等宽优先本机系统等宽字体。
- **层级**：页面标题 `18/24px`、分区标题 `15/21px`、正文/消息/输入 `13/20–21px`（行宽控制在 `48em` 内）、时间/来源/状态 `12/18px`（数字等宽）、独立阅读器 `14/24px`。
- **网格与圆角**：基础间距 `4 / 8 / 12 / 16 / 24 / 32px`，画布间 `8px`，画布与弹窗圆角 `14px`，输入框 `12px`，卡片/行 `8px`，按钮 `7px`，表单控件 `6px`。

## 2. 令牌级交互与无障碍约束

> 侧栏结构、项目页签、全局常驻 `[◫]` 右侧弹出栏与视觉气质由唯一设计真值 [DESIGN.md](../../DESIGN.md) 维护，本节仅保留令牌与基础交互红线。

- **即时反馈与异常恢复**：当下必须知道的状态（采集、持久化结果、审批等待、选中对象）直接显示；写入失败必须就地报错并保留输入，禁止显示成功提示；长任务超过 `450ms` 展示处理中状态。
- **键盘与焦点**：键盘焦点使用 `2px` 强调色描边；实底主按钮与发送按钮保留至少 `3:1` 内框；弹层支持 `Esc` 关闭并回到触发器，`⌘/Ctrl+K` 全局搜索，`⌘/Ctrl+B` 切换左侧栏，`⌘/Ctrl+\` 切换右侧弹出栏。
- **视觉克制与隔离**：拒绝无语义渐变、装饰性闪星、重复状态胶囊与层层套卡；面向客户的独立视图严禁露出内部提示词、Bot 内部讨论、仓库机密与终端日志。

## 3. 令牌一致性检查

新核心前端实现须消费上方 YAML 头部令牌（原参考实现 `apps/workbench/public/style.css` 与 `.impeccable/design.json` 已封存于保护标签 `archive/pre-code-cleanup-2026-12-27`）。
