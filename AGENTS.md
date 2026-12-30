# 项目协作宪法 (AGENTS.md)

开工、恢复或集成前先运行 `git rev-parse --show-toplevel`、`git status -sb`、`git worktree list` 核对分支、HEAD 与未提交内容。

## 1. 三权分立角色
- **主控 (Orchestrator / agy)**：拆解需求、组织调研、起草施工单、用 Orca 拉工作区、在宿主机跑硬门禁、驱动 Tab 1 / Tab 2 流转、仲裁与归档。
- **施工者 (Executor / Tab 1 Codex)**：仅在施工单授权目录内改代码，严禁私自 commit/push，严禁触碰禁区。
- **质检者 (QA / Tab 2 Claude)**：跨模型家族**绝对只读**审查，严禁写入任何文件，仅输出 `PASS` / `PASS WITH NOTES` / `BLOCK`。

## 2. 全项目通用死刑红线（每轮必守，命中即 BLOCK）
1. **先调研后动工，严禁自建轮子**：新增工具、框架、组件或核心能力前，必须先查现有仓库、官方 CLI 与成熟开源方案；未在施工单写明调研结论不准开写。
2. **AI 原生优先，严禁正则硬解语义**：涉及用户意图识别、否定句、追问 vs 交稿、多 Bot 分工与非结构化分类，严禁手写正则表达式硬匹配凑合。
3. **人话交付，严禁暴露工程语言**：面向终端用户的界面、报错提示、引导文案中，严禁出现命令行、文件路径、技术栈名词、规格编号、slug/hash 或内部状态码（如 `stderr`、`exit code`、`worktree`、`API 500`）。
4. **视觉与规格先定稿后编码**：未经 `docs/specs/active/` 施工单与主理人拍板（UI 须先过 `DESIGN.md` / `docs/design/` 定稿），严禁修改 `apps/` 或 `packages/` 正式业务代码。
5. **先证据后结论（Evidence before assertion）**：严禁凭印象宣称“已修复/已通过”；必须贴出真实命令与 `exit 0` 输出；严禁通过调大测试超时、关闭校验或模拟页面冒充真实交付。
6. **状态真实性与过程优先，严禁伪造已发生状态**：一切界面与返回状态必须有真实前置触发与数据依据（未开始不采音、未开工无成果、未保存不报已保存、无有效输入不留空垃圾）；演示数据与真实业务严格分离，移除演示数据后用户仍须能从零完成核心旅程。

## 3. Daily 专属安全与产品红线
1. **不吞错、不偷扫**：禁止空 `catch {}` 忽略持久化/写盘失败（保存失败必须阻断成功回执）；禁止未经用户主动开启静默扫描其他 AI 工具历史对话或 `~/.claude/skills`、`~/.codex/skills`。
2. **未知副作用不自动重放**：跨系统写入（GitHub、飞书、文件外发）超时或断连必须结算为 `unknown` 并交人工对账，严禁自动重试造成重复副作用。
3. **凭据与跨客户隔离**：凭据、API Key、客户原件不得进入 Renderer、源码、提交、日志或报告；本机 CLI 凭据永不上云；跨客户项目严禁直接读取彼此资料；`upstream/plane`、`packages/plane-*` 保持隔离。
4. **保护协作者改动与禁读归档**：禁止用 `reset`/`checkout`/`restore` 或批量杀进程丢弃工作；未获授权不自动合并、推送或删工作树；**禁止将 `docs/archive/` 当作现行依据**。
5. **文档直接覆盖更新**：规则变更直接改唯一活文档，严禁在末尾追加“某月某日历史快照”。

## 4. 汇报铁律（两段式）
所有交付与阶段汇报必须包含两段：
- **【给主理人的 3 句话】**：纯大白话讲清现状、对产品/体验的影响、下一步需要主理人拍板什么。
- **【AI 间技术交接块】**：精确分支、提交哈希、改动文件、实测命令与退出码、未验收边界。

## 5. 导航索引（按需下钻）
- 全局文档地图：[docs/README.md](docs/README.md)
- 产品总纲与排期：[prd.md](docs/product/prd.md) | [roadmap.md](docs/product/roadmap.md)
- 视觉与组件真值：[DESIGN.md](DESIGN.md)（令牌基线：[docs/design/tokens-baseline.md](docs/design/tokens-baseline.md)）
- 角色细则：[orchestrator.md](.agents/roles/orchestrator.md) | [executor.md](.agents/roles/executor.md) | [qa.md](.agents/roles/qa.md)
- 施工单模板：[docs/specs/_template.md](docs/specs/_template.md)
- 实战排雷与红线孵化池：[docs/lessons-inbox.md](docs/lessons-inbox.md)
