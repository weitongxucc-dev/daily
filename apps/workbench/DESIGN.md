---
name: Daily
description: Mac 优先的本地协作工作台，使用浅灰窗体、悬浮白色画布和柔和蓝色选中态。
colors:
  bg: "#f3f3f5"
  paper: "#fff"
  panel: "#f7f7f9"
  border: "#e6e6eb"
  ink: "#202126"
  mute: "#62646b"
  soft: "#efeff2"
  accent: "#2e5ce5"
  accent2: "#e6effe"
  line: "#cbd6f2"
  green: "#327763"
  greenbg: "#e3f1e9"
  rail: "#f3f3f5"
  railtext: "#5a5c63"
  dark-bg: "#222328"
  dark-paper: "#28292e"
  dark-panel: "#222328"
  dark-border: "#404149"
  dark-ink: "#f1f1f3"
  dark-mute: "#b6b7be"
  dark-soft: "#34353c"
  dark-accent: "#a6bfff"
  dark-accent2: "#314263"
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
  title:
    fontFamily: "system-ui, -apple-system, \"PingFang SC\", \"Microsoft YaHei UI\", sans-serif"
    fontSize: "19px"
    fontWeight: 700
    lineHeight: 1.4
  heading:
    fontFamily: "system-ui, -apple-system, \"PingFang SC\", \"Microsoft YaHei UI\", sans-serif"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: 1.4
  body:
    fontFamily: "system-ui, -apple-system, \"PingFang SC\", \"Microsoft YaHei UI\", sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.55
  message:
    fontFamily: "system-ui, -apple-system, \"PingFang SC\", \"Microsoft YaHei UI\", sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.8
  action:
    fontFamily: "system-ui, -apple-system, \"PingFang SC\", \"Microsoft YaHei UI\", sans-serif"
    fontSize: "12px"
    fontWeight: 550
    lineHeight: 1.55
  status:
    fontFamily: "system-ui, -apple-system, \"PingFang SC\", \"Microsoft YaHei UI\", sans-serif"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.55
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

# Daily 工作台设计系统

## Overview

**设计方向 · 从频道消息到任务验收**

频道保留工作的来处。一条普通消息与一张任务卡可以出现在同一条时间线上，按卡片进入详情可以查看工作要求、执行记录和各版交付，再从「回原消息」返回讨论。

浅暖灰窗体承载图标轨，中央工作区、频道列表和右侧资料栏使用独立白色画布。画布以极淡细边框和 8px 间隙分隔。深色主题沿用相同的栏目和结构。

- 频道切换与任务状态使用不同的颜色。
- 消息、任务名称和负责人在不同视图中沿用同一套字号层次。
- 侧栏收起后，中央内容和输入框仍在同一视图。

## Colors

| 用途 | 浅色角色 | 界面中的用法 |
| --- | --- | --- |
| 导航定位 | `rail`、`railtext` | 浅色模式下左侧导航融入暖灰窗体，深色模式使用深灰导航底。 |
| 蓝色强调 | `accent`、`accent2`、`line` | 实色按钮负责发送和通过验收。浅蓝用于已选频道、引用和筛选项，边线用于输入框和任务卡。 |
| 内容层次 | `paper`、`bg`、`panel` | 中央工作区、频道列表和资料栏用纸白，任务卡用浅暖灰。 |
| 文字与分隔 | `ink`、`mute`、`border`、`soft` | 正文用深色，时间和辅助说明用灰色。细边线分隔栏目，浅灰底提示可交互行的悬停。 |
| 任务状态 | `green` / `greenbg`、`review` / `review-bg`、`failed` / `failed-bg` | 「执行中」和「已验收」共用绿底深色字，「待验收」用琥珀色，「执行失败」用红色，其余为中性底。 |

外观可以跟随系统，也可选浅色或深色。深色主题将基础角色换为同名的 `dark-*` 值，强调色变亮以适配深色底。待验收和失败标签在两种主题中使用同一组前景与背景色。

## Typography

优先使用系统界面字体，简体中文在 macOS 优先用苹方，在 Windows 可回退至 Microsoft YaHei UI。正文（14px）的默认行高为 1.55，消息正文与工作要求的行高为 1.8，保留用户换行。窗格标题（19px）标识正在查看的频道或任务，空状态标题（24px）在留白中居左。操作按钮（12px，字重 550）与状态标签（11px）各用一档。消息时间（10px）放在作者同行。较长的频道名以省略号收尾，消息正文可在长串字符中换行。

## Layout

| 视口宽度 | 栏目与切换 |
| --- | --- |
| 大于 1100px | 导航条与频道栏按视口宽度收放，中央栏保持弹性，资料栏打开时占用独立列。频道栏和资料栏可收起。 |
| 761–1100px | 频道栏缩窄，资料栏从右侧覆盖展开，最大宽度 360px。 |
| 760px 及以下 | 保留 45px 导航条和中央栏。点击页头频道按钮，从导航条右缘展开最大 300px 的频道抽屉。「收起频道列表」按钮在抽屉顶部。 |

macOS 在图标轨上方保留 40px 的原生窗口控制区。窗口顶部和面板页头空白区可拖动，按钮、链接和输入控件保留点击与键盘交互。Windows 沿用 32px 顶部窗口区，窄屏浏览器不预留标题区。工作台占满标题区之外的动态视口高度。中央栏的消息或记录列表独立滚动，页头与底部输入框保留位置。宽屏正文左右留白随宽度在 17–42px 之间变化，窄屏收至 14px。桌面输入框与侧边保持流动间距，窄屏左右各留 9px。

## Elevation & Depth

常驻区域靠一条细边线和相邻底色建立层次。覆盖中央内容的侧栏才使用横向阴影，左抽屉向右投影，右资料栏向左投影。对话框使用半透明紫黑遮罩，弹窗内容在 85dvh 高度内滚动。

## Shapes

常驻画布采用 14px 圆角。筛选项和表单字段用小圆角（6px），操作按钮略圆（7px）。频道行和任务卡共用圆角（8px），输入区（12px）和对话框（14px）随面积增大放宽圆角。通用线性图标使用 18px 画布、1.65 的描边宽度和圆端点。

## Components

- **频道与导航。** 主导航采用图标加短标签，悬停和当前栏目使用主题强调底。频道行保留头像、名称和副标题。浅色主题的当前频道使用浅蓝底，同时标记为当前页面。
- **消息输入框。** 外框内放多行输入和底部工具，右端保留发送按钮。焦点进入后外框使用强调色。Enter 发送，Shift+Enter 换行，输入法组字期间的 Enter 交由输入法处理。
- **任务卡。** 整张卡片可打开详情。顶行左侧标「任务」，右侧放状态。中间为标题，末行列出助手和交付版本数。左边线宽 3px，其他三边为 1px。
- **任务验收。** 待验收详情将实心「通过验收」和描边「退回修改」放在同一操作行。退回时填写修改意见。执行记录、版本与「回原消息」分别保留入口。
- **对话框和键盘。** 表单使用有标签的字段。操作排在底部右侧并支持换行。按钮与链接的键盘焦点为外偏 3px 的 2px 强调色描边。Ctrl/Cmd+K 打开搜索，Ctrl/Cmd+B 切换频道栏。抽屉打开时可按 Esc 收起，焦点回到对应页头按钮。

## Do's and Don'ts

- 沿用「待验收」「已验收」「执行中」等状态词，并在卡片和详情中保持一致。
- 让长消息保留换行，让工具按钮和筛选项在窄屏自然换行。
- 避免用颜色单独传达验收结果。
- 避免用浮动卡片阴影分隔普通消息、任务卡和资料列表。
