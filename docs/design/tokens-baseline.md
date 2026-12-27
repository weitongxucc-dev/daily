---
name: Daily
description: 面向个人与团队的本地多 Bot 工作台，使用浅灰窗体、悬浮白色画布和随主题切换的蓝色主操作。
colors:
  bg: "#f5f5f4"
  paper: "#fff"
  panel: "#f8f8f7"
  border: "#e5e5e4"
  ink: "#191a1c"
  mute: "#64656a"
  soft: "#eeeeed"
  accent: "#2454bd"
  accent-ink: "#fff"
  danger: "#a42f25"
  accent2: "#e6eaf1"
  line: "#cbd6f2"
  green: "#327763"
  greenbg: "#e3f1e9"
  rail: "#f5f5f4"
  railtext: "#5a5c63"
  dark-bg: "#161719"
  dark-paper: "#1d1e20"
  dark-panel: "#161719"
  dark-border: "#353639"
  dark-ink: "#f1f1f3"
  dark-mute: "#b6b7be"
  dark-soft: "#34353c"
  dark-accent: "#a6bfff"
  dark-accent-ink: "#1d1e20"
  dark-danger: "#ffaaa3"
  dark-accent2: "#2c3747"
  dark-line: "#5e4a70"
  dark-green: "#a4dcc9"
  dark-greenbg: "#29433b"
  dark-rail: "#1e1f23"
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

- **色值与主题**：以上方 YAML 头部为维护源，浅色（暖灰底壳 + 悬浮白纸画布）与深色主题沿用同一语义令牌，正文、弱文与强调色对比度至少 `4.5:1`，图标/焦点/状态线至少 `3:1`。不得仅用颜色传达状态，必须附带文字。
- **字体**：不联网加载字体。Windows 优先 `Segoe UI Variable Text / Segoe UI`、`Noto Sans SC / Microsoft YaHei UI / 微软雅黑`；macOS 优先系统界面字体与苹方；等宽优先本机系统等宽字体。
- **层级**：页面标题 `18/24px`、分区标题 `15/21px`、正文/消息/输入 `13/20–21px`（行宽控制在 `48em` 内）、时间/来源/状态 `12/18px`（数字等宽）、独立阅读器 `14/24px`。
- **网格与圆角**：基础间距 `4 / 8 / 12 / 16 / 24 / 32px`，画布间 `8px`，画布与弹窗圆角 `14px`，输入框 `12px`，卡片/行 `8px`，按钮 `7px`，表单控件 `6px`。

## 2. 布局与交互约束

- **三区侧栏 + 主画布 + 按需右栏**：
  - 侧栏按 [prd.md](../product/prd.md) 分为顶栏、全局高频区、企业项目/笔记本树、全部会话（带筛选漏斗）与贴底账号/设置。
  - 收起侧栏只改变导航宽度，必须保留当前项目、会话、输入草稿与选中记录。
  - 局部检视（如 `E4` 轨迹详情仅切分下半区 55%/45%）不得影响全局工作区开关和上方概览/泳道比例。
- **即时反馈与异常恢复**：
  - 当下必须知道的状态（采集、持久化结果、审批等待、选中对象）直接显示；判断依据按需展开。
  - 写入失败必须就地报错并保留输入，禁止显示成功提示；长任务超过 `450ms` 展示处理中状态。
- **键盘与焦点**：键盘焦点使用 `2px` 强调色描边；实底主按钮与发送按钮保留至少 `3:1` 内框；弹层支持 `Esc` 关闭并回到触发器，`Ctrl/Cmd+K` 全局搜索，`Ctrl/Cmd+B` 切换侧栏。
- **视觉克制**：拒绝无语义渐变、装饰性闪星、重复状态胶囊与层层套卡；未配置用中性提示，受限说明条件，失败提供恢复动作。
- **客户视图隔离**：面向客户试用的界面严禁露出内部提示词、Bot 内部讨论、仓库机密与终端日志。

## 3. 令牌一致性检查

新核心前端实现须消费上方 YAML 头部令牌（原参考实现 `apps/workbench/public/style.css` 与 `.impeccable/design.json` 已封存于保护标签 `archive/pre-code-cleanup-2026-12-27`）。
