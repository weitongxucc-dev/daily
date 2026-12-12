---
name: Daily
description: 面向个人与团队的本地多 Bot 工作台，使用浅灰窗体、悬浮白色画布和随主题反转的黑白主操作。
colors:
  bg: "#f5f5f4"
  paper: "#fff"
  panel: "#f8f8f7"
  border: "#e5e5e4"
  ink: "#191a1c"
  mute: "#64656a"
  soft: "#eeeeed"
  accent: "#2454bd"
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
    fontSize: ".875rem"
    fontWeight: 400
    lineHeight: 1.62
  input:
    fontFamily: "var(--font-ui)"
    fontSize: ".875rem"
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
    backgroundColor: "{colors.ink}"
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
| 操作层级 | `accent`、`accent2`、`line` | 主操作使用 ink 和 paper。蓝色用于链接、焦点和筛选，灰底标记当前对话。 |
| 内容层次 | `paper`、`bg`、`panel` | 中央工作区、频道列表和资料栏用纸白，任务卡用浅暖灰。 |
| 文字与分隔 | `ink`、`mute`、`border`、`soft` | 正文用深色，时间和辅助说明用灰色。细边线分隔栏目，浅灰底提示可交互行的悬停。 |
| 任务状态 | `green` / `greenbg`、`review` / `review-bg`、`failed` / `failed-bg` | 「执行中」和「已验收」共用绿底深色字，「待验收」用琥珀色，「执行失败」用红色，其余为中性底。 |

外观可以跟随系统，也可选浅色或深色。深色主题将基础角色换为同名的 `dark-*` 值，强调色变亮以适配深色底。待验收和失败标签在两种主题中使用同一组前景与背景色。

## Typography

窗口界面用本机字体。Windows 的西文优先用 Segoe UI Variable Text 或 Segoe UI，中文优先选已安装的 Noto Sans SC，其可变字重适合区分列表名称、选中项与正文。没有该字体时回退到 Microsoft YaHei UI 或 Microsoft YaHei。macOS 使用系统界面字体和苹方。代码字体优先使用本机 Cascadia Mono、Consolas、SFMono-Regular 或 Menlo。字体无需联网加载。

外观提供 87.5%、93.75%、100%、112.5%、125% 五档字号。默认 100% 下，欢迎标题和页面标题为 18px，分区标题为 15px。常规界面和列表名称为 13px。摘要、时间和状态为 12px。用户可以在外观里直接切换，重启后保留选择。

消息页标题为 16px，聊天、话题、输入框为 13px，行高 1.6。其他页面的 Markdown 预览为 14px。聊天正文保留换行，行宽上限为 48em。消息间距 10px，列表行内上下留 5px。列表名称字重 400，选中项 600，摘要和时间 400。

私信中自己的消息靠右，助手答复靠左。群聊按作者顺序左对齐，分稿可展开，汇总附可点击的原稿。话题保持原消息、回复和交付的顺序。助手提问直接在原消息下答复。处理记录默认折叠，只展示可核验的动作与时间，模型和用量再展开查看。

## Layout

| 视口宽度 | 栏目与切换 |
| --- | --- |
| 大于 1100px | 导航条与频道栏按视口宽度收放，中央栏保持弹性，资料栏打开时占用独立列。频道栏和资料栏可收起。 |
| 761–1100px | 频道栏缩窄，资料栏从右侧覆盖展开，最大宽度 360px。 |
| 760px 及以下 | 保留 45px 导航条和中央栏。点击页头频道按钮，从导航条右缘展开最大 300px 的频道抽屉。「收起频道列表」按钮在抽屉顶部。 |

macOS 在图标轨上方保留 40px 的原生窗口控制区。窗口顶部和面板页头空白区可拖动，按钮、链接和输入控件保留点击与键盘交互。Windows 沿用 32px 顶部窗口区，窄屏浏览器不预留标题区。工作台占满标题区之外的动态视口高度。中央栏的消息或记录列表独立滚动，页头与底部输入框保留位置。宽屏正文左右留白随宽度在 17–42px 之间变化，窄屏收至 14px。桌面输入框与侧边保持流动间距，窄屏左右各留 9px。

## Elevation & Depth

常驻区域靠一条细边线和相邻底色建立层次。覆盖中央内容的侧栏才使用横向阴影，左抽屉向右投影，右资料栏向左投影。对话框使用半透明紫黑遮罩，弹窗内容在 85dvh 高度内滚动。

## 助手形象

研究助手用墨黑星环，写作助手用朱橙花瓣，资料归档员用海蓝方舱。图形提供第一层区分，颜色提供第二层区分，名称始终是识别依据。保持头像与身份绑定，状态用独立的文字表达。自建角色可在六种轮廓和八种颜色中选择，用方向键切换并实时预览。墨黑随主题反转，确保深色背景下也能辨识。

[Grok Bot 设置](https://docs.grok.com/grok-bot/bots)提供角色形状和颜色的交互参考。[xAI 品牌指南](https://x.ai/brand)提供黑白对比参考。Daily 的六个轮廓由项目自行绘制。市场预览、成员、消息和会话共用一份绘制逻辑。见[Windows 实机走查](../../docs/acceptance/windows-general-workbench.md)。

### 动效按任务状态触发

参考 [GrokBot Animation Anatomy](https://github.com/ArvinYin1/grokbot-animation-anatomy) 的身体和眼睛分轨、视线投影与事件驱动思路。Daily 用自己绘制的 SVG 和自行生成的关键帧。轮廓稳定，身体可轻微压缩回弹，眼睛沿弧线移动，眨眼嵌入一次反应。没有引入参考仓库的播放器、配方或素材。

| 触发 | 反馈 | 时长 |
| --- | --- | --- |
| 指针进入空白页头像或单条会话 | 朝来向转头 | 870 ms |
| 当前话题开始执行 | 俯视扫读 | 1700 ms |
| 任务等用户补充 | 侧头抬眼 | 1000 ms |
| 交稿待验收或编辑器选新样式 | 压低后回弹 | 950 ms |

详情状态以文字为准。已交稿仍需人验收。任务卡在同一对话刷新时续播剩余时间，重新进入时不播旧稿。离开页面或系统要求减少动态效果时立即停下。见[动作对照](../../docs/screenshots/daily-motion.gif)，演示为便于比较并排循环，实际交互只播放一次。

## Shapes

常驻画布采用 14px 圆角。筛选项和表单字段用小圆角（6px），操作按钮略圆（7px）。频道行和任务卡共用圆角（8px），输入区（12px）和对话框（14px）随面积增大放宽圆角。通用线性图标使用 18px 画布、1.65 的描边宽度和圆端点。

## Components

- **频道与导航。** 主导航采用图标加短标签，悬停和当前栏目使用主题强调底。频道行保留头像、名称和副标题。浅色主题的当前频道使用浅灰底，同时标记为当前页面。
- **消息输入框。** 外框内放多行输入和底部工具，右端保留发送按钮。焦点进入后外框使用强调色。Enter 发送，Shift+Enter 换行，输入法组字期间的 Enter 交由输入法处理。
- **任务卡。** 整张卡片可打开详情。顶行左侧标「任务」，右侧放状态。中间为标题，末行列出助手和交付版本数。左边线宽 3px，其他三边为 1px。
- **任务验收。** 待验收详情将实心「通过验收」和描边「退回修改」放在同一操作行。退回时填写修改意见。执行记录、版本与「回原消息」分别保留入口。
- **助手答复。** 短问直接给答案。进入工作会话后，原要求、答复正文和本轮交付各有明确位置；公开执行记录可展开。现场判断附可核对的来源，等待本人操作时显示交接卡。仅当宿主有本轮测量数据时才显示耗时和用量。
- **对话框和键盘。** 表单使用有标签的字段。操作排在底部右侧并支持换行。按钮与链接的键盘焦点为外偏 3px 的 2px 强调色描边。Ctrl/Cmd+K 打开搜索，Ctrl/Cmd+B 切换频道栏。抽屉打开时可按 Esc 收起，焦点回到对应页头按钮。

## Do's and Don'ts

- 沿用「待验收」「已验收」「执行中」等状态词，并在卡片和详情中保持一致。
- 让长消息保留换行，让工具按钮和筛选项在窄屏自然换行。
- 避免用颜色单独传达验收结果。
- 避免用浮动卡片阴影分隔普通消息、任务卡和资料列表。
