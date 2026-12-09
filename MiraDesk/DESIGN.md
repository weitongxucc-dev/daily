---
name: MiraDesk
description: 依据 Mira 0.0.880 的八张桌面实机截图，使用浅灰入口栏、按模块切换的列表、白色内容面板及蓝色选中态。
colors:
  bg: "#f7f7f9"
  paper: "#fff"
  panel: "#f7f7f9"
  border: "#e1e1e5"
  ink: "#202126"
  mute: "#62646b"
  soft: "#efeff2"
  accent: "#3059c2"
  accent2: "#e8edfa"
  line: "#cbd6f2"
  green: "#327763"
  greenbg: "#e3f1e9"
  rail: "#efeff1"
  railtext: "#5a5c63"
  dark-bg: "#202022"
  dark-paper: "#252528"
  dark-panel: "#29292c"
  dark-border: "#414146"
  dark-ink: "#f3f0ea"
  dark-mute: "#b5b1b8"
  dark-soft: "#333337"
  dark-accent: "#d1b9fa"
  dark-accent2: "#40334e"
  dark-line: "#5e4a70"
  dark-green: "#a4dcc9"
  dark-greenbg: "#29433b"
  dark-rail: "#19171e"
  dark-railtext: "#cfc7dd"
  review: "#795418"
  review-bg: "#fff0cf"
  failed: "#8c3a32"
  failed-bg: "#ffe4df"
typography:
  title:
    fontFamily: "Inter, \"Microsoft YaHei UI\", \"Segoe UI\", sans-serif"
    fontSize: "19px"
    fontWeight: 700
    lineHeight: 1.4
  heading:
    fontFamily: "Inter, \"Microsoft YaHei UI\", \"Segoe UI\", sans-serif"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: 1.4
  body:
    fontFamily: "Inter, \"Microsoft YaHei UI\", \"Segoe UI\", sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.55
  message:
    fontFamily: "Inter, \"Microsoft YaHei UI\", \"Segoe UI\", sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.8
  action:
    fontFamily: "Inter, \"Microsoft YaHei UI\", \"Segoe UI\", sans-serif"
    fontSize: "12px"
    fontWeight: 550
    lineHeight: 1.55
  status:
    fontFamily: "Inter, \"Microsoft YaHei UI\", \"Segoe UI\", sans-serif"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.55
rounded:
  control: "6px"
  button: "7px"
  row: "8px"
  composer: "12px"
  dialog: "14px"
spacing:
  compact: "6px"
  group: "8px"
  row: "12px"
  section: "24px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.paper}"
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

# MiraDesk 设计系统

## Overview

**设计方向 · 从频道消息到任务验收**

频道保留工作的来处。一条普通消息与一张任务卡可以出现在同一条时间线上，按卡片进入详情可以查看工作要求、执行记录和各版交付，再从「回原消息」返回讨论。

深紫导航条为整个工作空间提供定位。频道列表和右侧资料栏以浅色面板分隔，白色中央栏留给消息和工作内容。深色主题沿用相同的栏目、线条和状态文字。

- 频道切换与任务状态使用不同的颜色。
- 消息、任务名称和负责人在不同视图中沿用同一套字号层次。
- 侧栏收起后，中央内容和输入框仍在同一视图。

## Colors

| 用途 | 浅色角色 | 界面中的用法 |
| --- | --- | --- |
| 导航定位 | `rail`、`railtext` | 左侧导航始终使用深底，图标下保留栏目名称。 |
| 紫色强调 | `accent`、`accent2`、`line` | 实色按钮负责发送和通过验收。浅紫用于选中频道、引用和筛选项，淡紫线条用于输入框和任务卡左边。 |
| 内容层次 | `paper`、`bg`、`panel` | 中央内容与输入框用纸白，任务卡和资料栏用暖白，频道面板用浅灰。 |
| 文字与分隔 | `ink`、`mute`、`border`、`soft` | 正文用深色，时间和辅助说明用灰色。细边线分隔栏目，浅灰底提示可交互行的悬停。 |
| 任务状态 | `green` / `greenbg`、`review` / `review-bg`、`failed` / `failed-bg` | 「执行中」和「已验收」共用绿底深色字，「待验收」用琥珀色，「执行失败」用红色，其余为中性底。 |

外观可以跟随系统，也可选浅色或深色。深色主题将基础角色换为同名的 `dark-*` 值，强调色变亮以适配深色底。待验收和失败标签在两种主题中使用同一组前景与背景色。

## Typography

优先使用 Inter，简体中文由 Microsoft YaHei UI 等系统字体回退。正文（14px）的默认行高为 1.55，消息正文与工作要求的行高为 1.8，保留用户换行。窗格标题（19px）标识正在查看的频道或任务，空状态标题（24px）在留白中居左。操作按钮（12px，字重 550）与状态标签（11px）各用一档。消息时间（10px）放在作者同行。较长的频道名以省略号收尾，消息正文可在长串字符中换行。

## Layout

| 视口宽度 | 栏目与切换 |
| --- | --- |
| 大于 1100px | 导航条 68px、频道栏 244px、中央弹性栏、资料栏 236px。频道栏和资料栏可收起。 |
| 761–1100px | 导航条缩至 62px、频道栏缩至 222px。资料栏从右侧覆盖展开，宽 230px。 |
| 760px 及以下 | 保留 50px 导航条与中央栏。点击页头频道按钮，从导航条右缘展开频道抽屉，宽度取 260px 和「视口减 64px」中的较小值。「收起频道列表」按钮在抽屉顶部。 |

整个工作台占满动态视口高度。中央栏的消息或记录列表独立滚动，页头与底部输入框保留位置。宽屏正文左右留白随宽度在 17–42px 之间变化，窄屏收至 14px。桌面输入框与侧边保持流动间距，窄屏左右各留 9px。

## Elevation & Depth

常驻区域靠一条细边线和相邻底色建立层次。覆盖中央内容的侧栏才使用横向阴影，左抽屉向右投影，右资料栏向左投影。对话框使用半透明紫黑遮罩，弹窗内容在 85dvh 高度内滚动。

## Shapes

筛选项和表单字段用小圆角（6px），操作按钮略圆（7px）。频道行和任务卡共用圆角（8px），输入区（12px）和对话框（14px）随面积增大放宽圆角。通用线性图标使用 18px 画布、1.65 的描边宽度和圆端点。

## Components

- **频道与导航。** 主导航采用图标加短标签，悬停和当前栏目显示较亮的深紫底。频道行保留头像、名称和副标题。当前频道使用浅紫底，同时标记为当前页面。
- **消息输入框。** 外框内放多行输入和底部工具，右端保留发送按钮。焦点进入后外框变紫。Enter 发送，Shift+Enter 换行，输入法组字期间的 Enter 交由输入法处理。
- **任务卡。** 整张卡片可打开详情。顶行左侧标「任务」，右侧放状态。中间为标题，末行列出助手和交付版本数。左边线宽 3px，其他三边为 1px。
- **任务验收。** 待验收详情将实心「通过验收」和描边「退回修改」放在同一操作行。退回时填写修改意见。执行记录、版本与「回原消息」分别保留入口。
- **对话框和键盘。** 表单使用有标签的字段。操作排在底部右侧并支持换行。按钮与链接的键盘焦点为外偏 3px 的 2px 紫色描边。Ctrl/Cmd+K 打开搜索，Ctrl/Cmd+B 切换频道栏。抽屉打开时可按 Esc 收起，焦点回到对应页头按钮。

## Do's and Don'ts

- 沿用「待验收」「已验收」「执行中」等状态词，并在卡片和详情中保持一致。
- 让长消息保留换行，让工具按钮和筛选项在窄屏自然换行。
- 避免用颜色单独传达验收结果。
- 避免用浮动卡片阴影分隔普通消息、任务卡和资料列表。
