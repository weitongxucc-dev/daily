---
id: 024-reusable-right-workbench-polish
type: frontend
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "node experiments/reusable-right-workbench/verify.mjs"
---
# 施工单：右侧伸缩工作台（可长期复用板块）专项深度打磨

## 1. 目标与立项快照
- **基线提交**：`main @ ce1904402909b438f9b768877d2f29bf6de8a3df`
- **关联产品规格**：[prd.md](../../product/prd.md)（第 3、5、8 节）· [DESIGN.md](../../../DESIGN.md)（第 1、2.1、2.4、2.5 节）· [E4 轨迹与证据](../../product/specs/E4-trace-and-evidence.md) · [tokens-baseline.md](../../design/tokens-baseline.md)
- **要解决的问题**：将现有两份割裂资产——① `design-right-collapsible-workbench` 的三区伸缩外壳/五标签连续性/八步联动骨架，与 ② `/Users/Zhuanz/Documents/Codex/2027-01-02/Daily-工作区设计系统-六套母版/` 的六套母版/18 类载体视觉与解析资产——深度融合并拔高至**可长期复用的独立核心板块**标准：具备「统一三区外壳 + 可插拔载体注册表 + 空白首启与演示隔离 + 6 套母版全载体打磨（彻底清零此前实测的 4 项 P1 与 7 项 P2 缺陷）+ 全链路 Scheme A 引用与连续性验证」，在独立工作树内完成设计规格与高保真可交互样板并通过三权分立质检，供主理人最终拍板后指导正式客户端接入。

## 2. 防造轮子调研闸门
- **能否直接复用现有资产与成熟开源方案？**
  - **复用既有内部资产**：
    1. 复用 `/Volumes/Dujiangyan-VM/Orca/Daily/design-right-collapsible-workbench/docs/design/modules/right-collapsible-workbench.md` 的状态契约、权限链、响应宽度算法与分期估算；
    2. 复用 `/Users/Zhuanz/Documents/Codex/2027-01-02/Daily-工作区设计系统-六套母版/` 的六套母版视觉规范、排版标尺、配色对比度及 18 类载体交互模式（含 `样例文件/` 脱敏合成测试素材），但彻底去除其展示型 18 项假侧栏与 `01` Markdown 内嵌 `iframe` 拼装弊端。
  - **正式接入开源组件矩阵（沿用核验过的 MIT / Apache-2.0 方案，不自造底层引擎）**：`react-resizable-panels`（分栏）、`Radix Tabs` + `@dnd-kit/sortable`（多标签与拖拽排序）、`Tiptap` + `CodeMirror 6`（工作稿与源码）、`TanStack Table`（数据表）、`@pierre/diffs`（只读代码/文稿对比）、`@xterm/xterm`（终端仿真）、Electron `WebContentsView`（项目隔离内置浏览器）、`PDF.js` / `Mammoth` / `ExcelJS` / `PapaParse` / `fflate`。
- **为何必须在本工作树独立打磨？**：现有两份资产分别缺外壳协同与缺载体完成度，且六套母版样板实测存在 4 项 P1 与 7 项 P2 体验缺陷；必须先以「外壳内核 + 载体插件注册表」的可长期复用结构打磨至一线桌面标杆（Codex / Linear / Notion / VS Code / Orca），经 Tab 2 独立 5 维质检与主理人实机走查定稿后再进入 `apps/desktop/` 正式施工，杜绝边写边返工。

## 3. 视觉与交互契约
- **关联设计稿**：[DESIGN.md](../../../DESIGN.md) + [tokens-baseline.md](../../design/tokens-baseline.md) + 本单产出 `docs/design/modules/right-collapsible-workbench.md`
- **必含交互状态**：空白零数据首启（`+` 统一启动台）/ 加载态 / 报错态 / 满载态（多标签溢出、长列表、窄屏 `<800px` 与 `375px`）/ 浅色与深色双主题（全部核心文本与交互控件对比度 `>= 4.5:1`，图标/焦点/状态线 `>= 3:1`）/ 独立客户视图硬关闭态。
- **文案与美学底线**：纯中性丝绒灰白与液态石墨材质阶梯（零黄偏、零旧版青绿残留色、零工程黑话、零廉价警告条），统一消费单一 Design Token 源（消除 `tokens-baseline`、`workspace.css` 与 `md.css` 的三处色值漂移）。

## 4. 授权改动范围与绝对禁区
- **允许新增与修改**（仅限独立工作树 `024-reusable-right-workbench` 内）：
  - `docs/design/modules/right-collapsible-workbench.md`（合并升级为唯一活设计规格 + 可长期复用板块接口契约）
  - `experiments/reusable-right-workbench/`（模块化源码、离线可打开样板 `index.html`、Playwright 自动化全量验证脚本 `verify.mjs` 及构建/自检说明；可按需拆分为清晰小模块，严禁单文件臃肿难以维护）
- **绝对禁区**：严禁修改 `apps/desktop/`、`apps/host/`、`AGENTS.md`、`DESIGN.md`、`docs/README.md`、`docs/product/`、`docs/archive/`、`upstream/plane/`、`packages/plane-*` 或任何全局 Skill 目录；严禁改动 `/Users/Zhuanz/Documents/Codex/2027-01-02/Daily-工作区设计系统-六套母版/` 原始参考目录；严禁 `git commit` / `git push`。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [ ] **`[UI/状态真实性]` 零数据首启与演示隔离**：默认进入空白项目，工作台默认收起，打开 `[◫]` 仅展示干净启动台（零标签、零输出、零引用、零预填案例）；仅当用户显式切入「演示项目」时才加载完整排查案例；不同项目间标签、草稿、摘录与引用严格隔离；切入「独立客户视图」彻底硬关闭右侧工作台与全部快捷键。
- [ ] **`[UI/设计]` 拒绝平庸堆砌与拼装感，清零 4 项 P1 + 7 项 P2 缺陷**：
  - 彻底取消 Markdown `iframe` 拼装与三层 `108px` 顶栏，将其重构为顶栏一等可多开标签（最多两层紧凑工具栏、零重复 `···`、文件切换立即关闭、原生选区直入主对话 Scheme A 引用条与摘录托盘）；
  - 修复 `07` 保留原文按钮视觉主次颠倒、`06/09` 切文案抹除图标、`15` 残留旧版 `#207c79` 青绿分界线、`03` 冻结表头下切半行残影与筛选后引用误导提示、`08` 带搜索词回跳失败与窄屏未上移轨迹栏、`10/13/17` 前置未满足按钮/禁用下拉框像可点、`14` 半宽黑边浪费空间与 `17` 压缩包 `.md` 落窄抽屉。
- [ ] **`[UI/治理]` 可长期复用板块架构与零工程黑话**：内核壳（分栏、多标签预览/固定/拖拽排序、五标签现场保持、Scheme A 引用协议、Follow/Manual 锁、全局响应宽度 `W`、分层 `Esc`、`⌘\`）与载体插件注册表解耦，方便未来沉淀复用并无痛接入正式 Electron + React 客户端；所有可见文案说人话、无空 `catch {}`。

## 6. 验收清单与分级证据
1. **统一可复用设计规格与接口契约（`docs/design/modules/right-collapsible-workbench.md`）**：统一外壳内核协议、载体注册表接口、6 套母版 × 18 类载体规范、统一色值/字号/间距令牌表、五标签连续性 + 八步查证协议、全站中区响应规则及分期接入路线图。
2. **旗舰级离线可交互样板（`experiments/reusable-right-workbench/`）**：
   - 真三区协同（左项目切换：空白项目 / 演示项目 / 第二项目；中区支持切换「对话协作 + Scheme A 引用条 / 四列看板 / 双屏快捷会议 / 执行轨迹」；右区为可拖拽伸缩 `[◫]` 多标签工作台，支持 `⌘\`、双击分隔线还原、预览/固定标签、拖拽排序、同载体多开、全宽 `⤢`、分层 `Esc`、独立客户视图硬关闭）；
   - 六套母版全部落地且所有 4 项 P1 + 7 项 P2 缺陷清零，并覆盖 18 类载体分类入口与典型可交互流程；
   - 深浅双主题无外网离线打开（`0` 外网请求、`0` console error、`0` page error）。
3. **全自动验证脚本（`experiments/reusable-right-workbench/verify.mjs`）**：
   - 覆盖空白起步、多项目隔离、独立客户视图硬关闭、5 标签 600s 虚拟收起连续性、8 步跨工具联动进 Scheme A 引用条、中区四视图（含双屏会议自动横竖切换、四列看板单行横滚）挤压韧性、全部 4 项 P1 + 7 项 P2 回归断言、`1280 / 616 / 375` 无溢出以及浅/深色核心对比度 `>= 4.5:1`。
- [ ] 四路径与真实性闭环验证（零数据 / 正常闭环 / 异常恢复与禁止发生态 / 多项目隔离与重开恢复）
- [ ] 宿主机硬门禁（`verify_commands`）全部 `exit 0` + 主控真机截图视觉走查
- [ ] Tab 2（Claude）跨家族只读 5 维质检裁决 `PASS` 或 `PASS WITH NOTES`（且零写入）
- [ ] 主理人亲自走查样板并拍板定稿

## 7. 验证命令与实测结果
（待 Tab 1 施工与宿主机硬门禁完成后回填）
