# 右侧伸缩工作台 · 外壳、载体与证据

**评审候选，待主理人定稿** · 2027-01-02 · macOS 桌面优先 · 基线 `ce19044`。入口见[离线样板](../../../experiments/reusable-right-workbench/index.html)。范围依据 [DESIGN](../../../DESIGN.md)、[令牌](../tokens-baseline.md)、[PRD 第 3、5、8 节](../../product/prd.md)和 [ADR-005](../../decisions/005-v1-core-tech-architecture.md)。以下描述目标契约，源码现况单列。未授权修改业务代码。

**用一笔退单验收。** 财务说等了八分钟，系统说两秒就处理完了。实施人员边读讨论边查两处时间，圈出把入库写成送达的页面，把证据交给助手，最后由人判断还缺什么。中途去开会，回来仍能从报告第七段接着读。成功的标志是说得清差的 478 秒在哪、凭什么、下一步查什么。

## 1. 三区与对象归属

先问是否需要一边看原处一边操作。需要长期对照、会回来继续的对象才占一个工作标签。

|位置|对象与入口|边界和返回|
|---|---|---|
|左 · 组织工作|项目、会话、助手与能力、资料库，底部全局设置|选归属，列可见对象。项目资料和个人资料分开，换项目先撤下旧内容，再读新范围。|
|中 · 理解与协作，L6|首页、项目五页、会议、任务会话、单聊、多助手讨论、执行轨迹、人工拍板、完整设置中心|保留目标、提问、各助手自己的公开过程、回答与决定。打开轨迹保留对话位置，返回按消息定位。全局预算和语音偏好移回设置中心，不占工作标签。|
|右 · 查看与处理，L5|报告工作稿、原件、核对表、改动对比、网页、终端、旁白、会议手记；从成果反查时可开只读步骤证据|同一对象、版本和权限复用标签，来源回跳指向中区完整轨迹。可导出的文件才给“用本机应用打开”。图谱等宽画布可默认全宽，反向打开“问助手”。|
|L1 / L2|切换、勾选 / 原地改名、加任务、改事实|留在行内，输入法选字优先。无输入离开不建档。|
|L3 / L4|选成员、选模型、启动台菜单 / 建助手、跨页交办、导入、删除确认|一次性创建表单永不进右栏。有输入换页保草稿，取消主动放弃，失败原地保留，成功后才清表并定位新对象。|

**入口变迁。** [外壳](../../../apps/desktop/src/main.tsx)当前按 dock 条件挂载，主栏 38% 下限，工具 300px 下限、初值 45%。[Dock](../../../apps/desktop/src/Dock.tsx)三选一，浏览器卸载发 close。改为外壳稳定挂载，既有轨迹入口转中区，浏览器转可留存标签，设置转 L6。首次引导不露入口。进入工作后包括设置页在内右上角同一坐标常驻，空时打开启动台。单框搜资料或输入网址，六格为旁白、网页、终端、项目资料、个人笔记、改动对比，按授权与实际可用性呈现。个人对象独立范围，无权读不显示名称。样板将个人笔记和项目资料合入文件区，六格使用第 2.2 节的组合。

**独立客户视图硬关闭。** 切入前收妥本地草稿，失败留在内部页并阻断切入。撤销窗口内部能力、取消请求、清空弹层与引用显示，销毁内部标签树与原生网页，取消订阅，单独渲染脱敏交付白名单。主进程及后台拒绝旧窗口令牌、快捷键、深链、回调、拖入与截图；隐藏按钮不算隔离。已授权后台任务由后台独立管理。退出重验身份后默认收起，按冷恢复打开，网页需重新进入。

**对照依据**（前序调研资料，未实机测竞品）。[Notion](https://www.notion.com/help/views-filters-and-sorts) 侧看记录时列表可操作，适合对照，居中适合一次确认。Daily 固定层级，省去每次选打开方式。[VS Code](https://code.visualstudio.com/docs/editing/getting-started/userinterface) 单击复用斜体预览、双击或编辑留住，适合扫资料。网页有表单、终端有进程，直接固定，防止预览替换毁现场。用连续开十份资料再改一份检验，若已改对象被替换即否决。

## 2. 组件选型与工程边界

选型沿用前序方案与施工单的调研结论。版本仅作该轮参考，本单未重新查询最新发布或安装客户端依赖。正式引入须核对锁版、许可、离线体积和进程成本。

|领域与候选（版本 / 许可）|桌面接入与代价|决定|
|---|---|---|
|[react-resizable-panels](https://registry.npmjs.org/react-resizable-panels/latest) 4.28.3 MIT|React 18/19，已有 Group、Panel、Separator。v4 数字为像素，百分比显式字符串。|沿用锁版，避免第二个分栏器。提交布局用 onLayoutChanged，拖动中仅更新几何。|
|[dockview](https://registry.npmjs.org/dockview/latest) / [dockview-react](https://registry.npmjs.org/dockview-react/latest) 8.11.1 MIT|React 适配含 19，[分组、浮窗、停靠](https://dockview.dev/docs/)完整，多窗口增加权限、网页归属与焦点成本。|暂缓。若要独立多组停靠，优先重评，禁止自写停靠树。|
|[flexlayout-react](https://registry.npmjs.org/flexlayout-react/latest) 0.11.2 MIT|React 18/19，[布局模型](https://github.com/caplin/FlexLayout)可序列化，样式、恢复版本与现有外壳双管。|暂缓。只有需要用户保存多套复杂布局才值得。|
|[Radix Tabs](https://registry.npmjs.org/@radix-ui/react-tabs/latest) 1.2.8 + [@dnd-kit/core](https://registry.npmjs.org/@dnd-kit/core/latest) 6.3.1 / [sortable](https://registry.npmjs.org/@dnd-kit/sortable/latest) 10.0.0，均 MIT|均容纳 React 19，可与看板共用传感器依赖。[Tabs](https://www.radix-ui.com/primitives/docs/components/tabs) 受控值与 forceMount，隐藏时另设 inert；键盘排序与切换须分键。|**选用**，一排标签。只写对象身份、固定和关闭策略，不重造焦点与拖放引擎。|
|[Tiptap React](https://registry.npmjs.org/@tiptap/react/latest) / [core](https://registry.npmjs.org/@tiptap/core/latest) 3.35.4、[ProseMirror state](https://registry.npmjs.org/prosemirror-state/latest) 1.4.4，均 MIT|React 17–19 适配，底层独立。按需加载基础扩展，统一依赖版本，不引收费协作。|**选用**，节点携带稳定块号，事务过滤只作交互提示，后台复核版本、作者、冻结和人工锁。|
|[TanStack React Table](https://registry.npmjs.org/@tanstack/react-table/latest) 9.3.8 MIT|React ≥18，无样式模型，另测 v9 行列及虚拟滚动，无公式能力承诺。|**选用**，应用只持有选择、版本和证据映射，复杂计算交本机表格。|
|[@pierre/diffs](https://registry.npmjs.org/@pierre/diffs/latest) 1.7.3 Apache-2.0|React 18.3/19，[行批注、分栏、虚拟化](https://diffs.com/)，解包约 12.8 MB，含 Shiki 依赖。|**选只读审阅**，异步分包，语法与主题本地按需，验证离线策略和大文件。人工锁按块另标，不能靠增删色推断作者。|
|[CodeMirror MergeView](https://registry.npmjs.org/@codemirror/merge/latest) 6.13.0 MIT / [diff2html](https://registry.npmjs.org/diff2html/latest) 3.8.34 MIT|均独立于 React。前者须管理编辑器实例和销毁，后者适合静态补丁报告，须管生成内容安全与大文本渲染。|改为编辑冲突时选前者，只导出静态报告时评估后者。不并装三套。|
|[xterm](https://registry.npmjs.org/@xterm/xterm/latest) 6.0.0 + [fit](https://registry.npmjs.org/@xterm/addon-fit/latest) 0.11.0 / [web-links](https://registry.npmjs.org/@xterm/addon-web-links/latest) 0.12.0 / [search](https://registry.npmjs.org/@xterm/addon-search/latest) 0.16.0，均 MIT|Chromium 直接挂载，React 以 ref 管生命周期。延迟加载，限制回滚，显示后适配尺寸，链接交主进程审核。|**选用**，只读仿真与检索，禁自动剪贴板和任意输入执行。多子终端可切换、新建、复制、清屏，清屏不删证据，不造转义序列解释器。|
|[Electron](https://registry.npmjs.org/electron/latest) MIT，沿用 45.5.0|[WebContentsView](https://www.electronjs.org/docs/latest/api/web-contents-view) 在主进程，独立于 React。额外渲染进程的常驻内存比 JS 包更需实测。|**选用**，按项目 [session](https://www.electronjs.org/docs/latest/api/session) 隔离，页内批注。强认证才转项目专属受控 Chrome，不做通用浏览器。|

### 2.1 可复用外壳与载体注册表

[入口](../../../experiments/reusable-right-workbench/index.html)由本地经典脚本按顺序装配，无需构建或本地服务器。正式接入应以模块导入替换脚本顺序。[内核](../../../experiments/reusable-right-workbench/src/kernel.js)负责分栏、可见性、热状态、标签顺序与最近使用、摘录、焦点和引用路由。[注册表](../../../experiments/reusable-right-workbench/src/registry.js)负责能力声明。[中区](../../../experiments/reusable-right-workbench/src/center.js)负责发送与任务上下文。载体只接收当前对象、宿主回调和授权数据。样板用 projectData 提供合成数据，生产版必须从后台按授权解析，禁止载体自己跨项目找文件。

```ts
interface CarrierDefinition {
  id: number
  master: string
  label: string
  icon: string
  exportable: boolean
  pinOnOpen: boolean
  mount(root: HTMLElement, context: CarrierContext): void | Promise<void>
  captureState(tab: Instance): HotState
  restoreState(tab: Instance, state?: HotState): void
  focusAnchor(tab: Instance, anchor: Anchor): void | Promise<void>
}
```

1. 接入时在 `src/carriers/` 增加挂载函数。在注册表声明所属母版、图标和能力，在项目资料中提供对象键与展示名称。载体类型不充当实例键。项目持有实例表、顺序、最近使用堆栈、草稿、摘录与引用。新类型不修改分栏、关闭或路由代码。
2. `mount` 仅在首次打开时运行，异步完成前屏蔽未就绪控件。失败留在原位，可重新打开。已挂载页面收起时 inert，切页时 hidden。状态分两层，公共层记双轴滚动，局部通过 capture / restore / fit / jump 扩展。同一页重绘前记录双轴位置，待新内容就绪后一次替换并恢复，实际翻页才归顶。当前样板复用窗口内节点和回调，关闭普通标签仍缓存实例，便于回访。正式版用第 3 节的稳定标识、版本化快照与释放策略，禁止序列化函数或节点。
3. `context.pin()`、`dirty(changed, { empty }?)`、`open(target,anchor)`、`cite(type,label,content,go,mode)` 是向外壳发请求的通道。新建工作稿第一次有内容时自动列入项目文件。未主动命名或保存的临时稿清空后移出列表，关闭时释放实例。具名导入稿清空仍保留。引用方式分仅对话、仅摘录和两者。回源先激活对象再恢复滚动，最后执行显式锚点，不能被旧滚动覆盖。修改后的文稿拒绝旧选区盲跳。正式版对全部类型复核版本与权限。
4. 文件标签才有本机打开入口。样板明确提供下载后本机打开，不宣称已调用操作系统。编辑只影响副本，下载不等于原件写回。打开另一张表另建标签。若原位替换有修改的副本，先显示 L4 确认弹窗，取消或按 Esc 保留修改。网页、终端、旁白无此按钮。网页与有运行状态的工具打开即固定。其余单击进斜体预览，双击标签、修改、标注、拖排将其固定。Alt 加左右键重排，左右键切页，Delete 关闭标签。
5. 左侧三个项目与四个场景仅是此次走查范围，正式产品仍按 DESIGN 的完整导航。空白企业项目无案例。山屿商店显式进入后才生成演示对象，华沣物流只有独立拣货记录。离线客户视图移除导航及整棵内部工作树，不挂载内部控件、不路由快捷键，退出收起。该隔离只验证显示行为。

### 2.2 六套母版与十八种载体

启动台把常用工具与文件分开。单框按文件名、类型和母版名过滤，回车打开第一项或处理明确网址。无网络时只解析登记的演示地址，其他地址就地说明并允许返回。工具六格为新建工作稿、旁白、网页、终端、版本对比、流程画布。文稿、图片、音视频等按对象名查找，编号仅用于测试。

|母版|载体与主要动作|回访依据与限制|
|---|---|---|
|阅读与写作|01 工作稿，Tiptap 富文本、任务勾选、CodeMirror 源码、差异、大纲、下载。每份稿子一枚标签，只有标签和合并工具条两层。02 原文支持 PDF 翻页、缩放和文字。16 邮件按纯文本呈现并打开附件。12 汇报重排文字、调整顺序与放映。|文稿选中文字或当前段，引用和摘录分开。原文保留页码，邮件保留主题，汇报按原页对象回看。复杂 Markdown 转换可能改变格式。Word 提取正文，汇报不复刻原版动画。|
|表格与分析|03 定位、筛选、原行排序、编辑副本、撤销、导出。04 选择日期与门店，点异常订单回到原表。|两行冻结头各 32，滚动按整行对齐。筛选隐藏选择即禁用引用并说明。未修改不可撤销。12/23 的 M182 对应 C14 实付 120、D14 应退 140。分析使用原始快照，工作副本不反写。|
|影像与原音|14 录屏按原比例布局，4.1 秒暂停框选、记录、引用，支持标记导出。05 原音逐句定位、倍速、手工校对。13 图片旋转、缩放、框选、裁出。15 两稿滑动、并排、叠加与选稿理由。|时间戳与归一化矩形共同定位。未选择时禁用导出选区。双稿使用统一蓝线及高对比手柄，素材保留原色。离线音轨及逐字稿来自合成示例，无实时转写。|
|审阅与查证|07 逐项审阅与自由文本比较，选定保留后仅保留按钮为主，全部处理后导出。06 网页操作、点选、框选互斥。08 终端分组、搜索、运行、停止、摘录回跳、旁开页面。|比较注明人工锁定与待决定。网页有版本检查。回跳终端先清筛选再高亮，宽度不足 520 时轨迹上移。离线终端每秒复核一笔合成订单，仅保留滚动窗口，既不执行系统命令也不连接门店。|
|协作与交付|10 工作项按编码、工作项验收、制品测试、正式部署、客户签收、业务效果分别记录依据。09 旁白按完整订单号查询，可停止并明确选取结论。|前五项未齐时效果下拉框有禁用边框且无点击光标。旁白分线程，过程在每位角色回答之前，未主动引用不进对话。只演示本地核对和交付记录。|
|画布与文件|11 流程节点拖动、改名、添加后续或连接已有节点、缩放及导出 SVG。17 文件包可筛选、按需提取、打开文稿。18 二维图层、三维拖转、实体和线框。|节点按对象回查。零选择禁用提取，包内说明进入独立文稿标签。二维仅直线，三维限小型二进制 STL，深度检测用于遮挡，不支持工程测量。|

解析链沿用原样板的 PDF.js（Apache-2.0）、Mammoth（BSD-2-Clause）、ExcelJS、PapaParse、fflate（MIT）等随包依赖与 [许可](../../../experiments/reusable-right-workbench/vendor/LICENSES.txt)。正式包复核各版本与传递许可，按需拆分。原样板的预编译依赖与合成样例分离存放，未带入原展示菜单或嵌套页面。vendor 仅抽取原样板的解析与编辑依赖，增加本地脚本导出、离线地址兼容以及上游兼容性回退的匿名调试记录，未引入远程脚本。assets.js 是脱敏样例的内嵌字节表。

### 2.3 校准表

本单以 [tokens.css](../../../experiments/reusable-right-workbench/src/tokens.css) 为唯一样板令牌源，保持全局基线只读。浅色弱文由 #686B73 校准为 #626670，深色弱文由 #9A9FA9 校准为 #A8ABB6，深色分隔由 #2A2C32 校准为 #303239。悬停、选择、增删底色均从当前主题推导。

|语义|浅色|深色|
|---|---|---|
|外壳 frame|#F2F3F5|#101114|
|主纸面 paper|#FFFFFF|#16171B|
|次面 bg|#F7F7F8|#1C1D21|
|正文 fg|#141518|#F2F3F5|
|辅助 mut|#626670|#A8ABB6|
|分隔 bd|#E5E6EA|#303239|
|主操作、焦点 blue|#2454BD|#A6BFFF|

界面标题 18/24，分区 15/21，控件 13/20，辅助 12/18，独立阅读 14/24，文稿标题 26/34、章节 20/28、小节 16/24，代码 13/21。数字等宽，字体仅用本机。阅读净宽上限 760，左右各 32，窄于 550 改为 20。段落间 12，章节前 32。间距 4 / 8 / 12 / 16 / 24 / 32，圆角 6 / 7 / 8 / 12 / 14。标签和工具条各 36，按钮 28，图标 16，键盘焦点 2。溢出工具条可滚轮横移，末端渐隐随剩余宽度消失，摘录数量永不折掉。切换按钮文案统一经 setButtonLabel 更新 span、标题和可访问名，保留原图标节点。

## 3. 核心一 · 五标签连续性

**现状与必须补齐的能力。** [网页管理器](../../../apps/desktop/electron/project-browser.ts) 只有一个 view，open 先关闭旧页，横坐标还被限制在窗口 30% 以右，直接放大会裁掉左部。[terminal.ts](../../../apps/host/src/service/terminal.ts) 的 TerminalManager 由后台持有，按项目查找，只允许人发起受限 Node 脚本，同一任务限一条运行，最多 64 个会话，128 条内存环及 seq 事件，shutdown 会中止。多标签不自动解除执行限制。正式多子终端需把互斥细化到任务下经批准的用途槽（测试、预览），同槽独占，合并预算，分别停止，回收前结算。没有真实双向伪终端承诺。

[documents.ts](../../../apps/host/src/service/documents.ts) 已分个人与项目、原件与脱敏 chunk，不能假设每份表格已有单元格地址。[discussions.ts](../../../apps/host/src/service/discussions.ts) 已有 12 节、版本、人工修改锁、助手冲突另存与冻结拒写。沿用该事务，补 expectedVersion 比较，冲突返回差异，禁止重写整篇绕锁。旁白另建临时线程，主对话只接收人选中的结论与来源。

### 可落盘状态与进程所有权

以下为拟增 TypeScript 契约，Id 均为不透明稳定标识。应用外壳只持引用与视图，原件、版本、草稿正文、权限及事件由 daily-host 在同一 SQLite 管理。

```ts
type Id = string
type Scope = {projectId: Id, contextId: Id, itemId?: Id}
type Scroll = {top:number, left:number, first:Id, offset:number, width:number}
type Surface =
 | {kind:'report', conversationId:Id, version:number, section:Id, caret:[number,number]}
 | {kind:'sheet', documentId:Id, revision:Id, sheet:Id, row:Id, col:Id, address:string}
 | {kind:'web', pageId:Id, safeLocationRef?:Id, navigation:number}
 | {kind:'terminal', active:Id, children:{terminalId:Id, epoch:Id, lastSeq:number,
     firstVisible:number, followTail:boolean}[]}
 | {kind:'aside', threadId:Id, draftId?:Id, selection:[number,number]}
 | {kind:'source'|'diff'|'trace', objectId:Id, revision:Id, anchor:Id}
type Tab = {id:Id, mode:'preview'|'pinned', scroll:Scroll, surface:Surface, draftId?:Id}
type Snapshot = Scope & {schema:1, revision:number, ratio:number, lastSplit:boolean,
  order:Id[], tabs:Record<Id,Tab>, active:Id|null, recent:Id[], mainDraftId?:Id,
  citationIds:Id[], focusTarget?:Id, lastEvent:number}
type Live = {snapshot:Snapshot, view:'closed'|'split'|'full'|'forbidden',
  epoch:number, follow:{mode:'manual'}|{mode:'follow',runId:Id,after:number},
  overlay:'none'|'launcher'|'pick'|'box'|'note', pendingNavigation?:Id}
```

- **分区**。键为本机用户、项目、工作上下文（会话或任务），项目级工作区另有固定上下文。个人空间单独命名，不能以空项目兜底。每次切换 epoch 递增，先隐藏原生视图并断旧订阅，等保存回执，清空前台投影后才装入目标。迟到响应同时比对 scope、epoch、请求号。新项目默认 closed、0.5、无标签、无草稿、无引用；首次打开只见启动台。缺权限不回显旧标题。
- **不变量**。order 无重复且与 tabs 等集，active 属于集合或空集时为 null，最多一个干净预览。对象键含范围、类型、稳定来源与版本；同键聚焦，版本不同可对照。开新预览只替换旧的干净预览。开始编辑、启动、批注、双击或拖排先固定。关当前切回最近使用的存活项，最后一项关闭回启动台。关闭脏页保留草稿或显式放弃，保存失败留页。关闭终端标签仅断显示，另有明确停止及重接入口。
- **转移**。closed → split 按上次比例或默认值，split ↔ full 改尺寸，任一态 → closed 保留全部现场。收起先冻结可见锚点、退出选择、移回焦点并设 inert，不清 order，不触发卸载，不下发 stop。切页保持稳定 key，排序只改 order，禁止索引作 key。forbidden 只能经内部权限重建。系统节能、源站自行跳转、撤权或进程死亡进入恢复路径。
- **存储**。按输入顺序写草稿日志，按交互结束提交视图快照，滚动合并到每 200ms 一次，切换、关闭前强制刷入。单事务比较 revision、校验引用范围、写入新修订与最后事件游标，保留上一完整版本。只有回执后才显示已保存。断电只保证最后已提交版本，未回执输入可能丢失。失败保留内存、提示“这次没能保存，请重试”，不擅自切走。冷启动先验 schema、完整性和授权，损坏回退上一版并说明，均不可用则空启动台和恢复入口，不笼统当作新项目。

|收起十分钟的检查点|热恢复，进程存活且内容未变|崩溃后|
|---|---|---|
|立项报告第七段|同一编辑器和选区，等字体、尺寸稳定，同宽恢复精确双轴偏移；重排按 section 和段内偏移。|重读该版本及锁，旧版已失效时显示差异，拒绝盲写。|
|财务核对表 C14|保留工作表、稳定行列号、排序与滚动，等虚拟行挂载再定位。|先查版本和行列映射，改序标明新地址，删除则回原快照，禁止套用同名格。|
|内置浏览器|主进程以范围和 pageId 持有同一个 view，切走或遮挡用 [setVisible(false)](https://www.electronjs.org/docs/latest/api/view)，保留最后非零 bounds，恢复先校验再定界显示，不执行 loadURL。|视图死亡只展示安全地址和“重新打开”，不恢复表单、密码或提交操作。持久分区不保证页面内存。|
|实时终端|daily-host 继续执行。订阅按 epoch、terminalId、seq 去重，重连先订阅暂存增量，再从游标补到高水位，合并后显示；手动上翻不追尾。|界面崩溃查原进程。后台重启换 epoch，记录中断，禁止自动重跑。须新增脱敏分段日志及受限留存，超过环或留存有缺口明示“这段记录已不完整”。|
|旁白追问|保留独立输入节点、草稿、选区和线程，采纳仅挂到主输入器。|按 draftId 和版本读回已落盘内容，不自动发送，不挪到别的会话。|

原生页保持 attached，只有窗口迁移才 removeChildView 后重挂同一实例；关页、退出、客户视图或撤权才销毁。窗口缩放时以主进程核准的布局矩形为限，扣除工具条、分隔热区与遮挡，按缩放换算到窗口逻辑像素，逐帧合并更新，废除固定 30% 限位。原生页会盖住网页层弹窗，打开覆盖菜单前先隐藏，批注层则在被标页面内绘制。内存压力优先暂停新增网页并提示用户选择关闭，禁静默淘汰这五页。验收测同一 webContents.id、导航代次、表单值、滚动、无新加载请求；第三方页面自行刷新必须显式报变化。

## 4. 核心二 · 八步查证协议

[traces.ts](../../../apps/host/src/service/traces.ts) 按 projectId、runId 取步骤、消息和成果，已有 stepId / messageId，尚无终端区间外键。必须由实际执行方写绑定，禁止靠输出相似、标题或时间猜测。下列事件按 kind 分派，权限凭据仅主进程与后台校验，界面只持短期引用。

```ts
type Step = {runId:Id, stepId:Id, messageId:Id}
type Segment = Step & {terminalId:Id, epoch:Id, firstSeq:number, lastSeq:number}
type Page = {pageId:Id, navigation:number, origin:string, viewport:[number,number],
  scroll:[number,number], zoom:number, scale:number}
type Mark = Page & {rect:[number,number,number,number], imageRef:Id, summaryRef:Id,
  target:{mode:'element', nodeRef:Id}|{mode:'region'}, note:string}
type Anchor = {type:'web', value:Mark}|{type:'output', value:Segment}
 | {type:'cell', documentId:Id, revision:Id, sheet:Id, row:Id, col:Id, address:string}
 | {type:'block', conversationId:Id, version:number, section:Id}
 | {type:'aside', threadId:Id, messageId:Id}
type Events = {
 anomaly:Step, trace:Step, locate:Segment, preview:{source:Segment,locationRef:Id},
 ready:Page, mark:Mark, attach:{anchor:Anchor,draftId:Id},
 submit:{draftId:Id,revision:number,citations:Id[],recipient:Id,requestId:Id}
}
type Link = {[K in keyof Events]:Scope & {kind:K,data:Events[K],eventId:Id,
 causeId:Id|null,seq:number,epoch:number,actor:'human'|'host',grantRef:Id}}[keyof Events]
type Grant = Scope & {windowId:Id, recipient?:Id, expiresAt:number, policyRev:number,
 objectIds:Id[], allow:('read'|'navigate'|'capture'|'cite'|'send')[], localOnly:boolean}
```

|步骤与事件|真实触发与结果|失败和接管|
|---|---|---|
|1 anomaly|助手对三笔有授权脱敏样本指出首笔入库 2 秒、送达另等 478 秒，中区展示依据与“打开执行轨迹”。|没有记录只显示待查，不自动换页。|
|2 trace|人点开，中区同轮高亮步骤，保留消息锚点、筛选与右栏。|无权停止，缺 messageId 明示“找不到原消息”。|
|3 locate|人点“定位终端输出”，校验步骤绑定，右栏打开对应子终端、高亮闭区间，暂停追尾。|环已覆盖则补历史，仍缺就标缺段，可回原步骤。|
|4 preview|人点预览地址，按本次授权服务登记和来源区间核验，记录导航意图。|未登记、地址失效或跳转越界时留在原处，不打开外部应用。|
|5 ready|同页聚焦或新建项目隔离页，收到匹配导航完成且页面可用才显示。|加载中显示“正在打开网页”，失败可返回。晚到完成不抢焦点。|
|6 mark|人点选或框选，预览安全截图与摘要，写批注。多选逐块独立确认。|页面移动或换版重新核对，取消不发送。|
|7 attach|点“引用到对话”，生成项目证据引用，挂入原会话草稿，保留正文和光标。|会话已换或无法落盘则保留批注，不能挂入新项目。|
|8 submit|人明确发送，复核接收者与材料后冻结正文、引用版本和请求号，助手据此继续核对送达口径。|失败保留输入，外部结果未知只按请求号对账；未收到执行证据不显示已修复。|

**权限链**。后台通过受信窗口反查身份、项目、会话、任务、成员、来源及用途，逐跳校验 grant 的对象、到期时间、策略修订和动作，发送再取当前权限交集。禁止 A 的地址、引用、日志、截图、菜单缓存进 B；仅本地材料拒绝外发。eventId 去重，按同一范围的 seq 检缺，causeId 回溯，异步返回校验 epoch 和最新请求号。已过期来源可在授权下看当时快照，提示“内容已变，请重新选择”，禁止自动绑定同名对象。

**网页围栏**。沿用 persist:daily-project- 加后台核准的项目号，sandbox、contextIsolation、webSecurity 开启，禁 Node、弹窗、下载、默认权限及后台服务端口。所有跳转逐次核准协议、主机、端口和项目授权，禁带凭据地址。依据 [Electron 安全指南](https://www.electronjs.org/docs/latest/tutorial/security) 验证发送窗口与 frame。用户启用时才在 [隔离世界](https://www.electronjs.org/docs/latest/api/web-contents) 执行随包固定脚本，捕获指针、阻断原页点击，悬停描边，框选取视口 CSS 像素矩形。移除蒙层后主进程按实际截图和视口尺寸比例裁剪，前后校验导航、滚动、缩放和目标。只取可见角色、标签与脱敏摘要，不传整页、表单值、凭据或脚本，跨源框、敏感区或无法可靠遮挡时拒采。页面内容只作证据，不能发命令。退出即解绑。

**跟随与手动锁**。默认手动，只有点“跟随当前步骤”才订阅指定运行的新步骤，允许更新已展开的干净预览，禁止移动键盘焦点或打开新网址。手动换页、选字、上滚、输入、拖动、批注或收起立即置 manual 并递增交互代次，未完成自动跳转失效。后台只累加未读，明确“恢复跟随”才从当前水位继续。用户主动跳转是一次性指令，不解除锁。

**方案 A**。引用组与输入左边对齐，只一枚 ↳，标签约 136×24、12px 常规，间隔 6px，正文 15px。按实际宽度预留 +N，展开能预览、回源、删除。无材料不占高。发送后引用行位于用户消息正文上方、随用户消息整体靠右对齐，且不可移除。主输入单一边界，中文组字不发，Shift+Enter 换行。

## 5. 核心三 · 所有页面共用一条宽度规则

由外壳 ResizeObserver 测量可用宽度 W（扣外框和左栏，分隔热区覆盖不占宽），中区与右区各自使用容器查询。先尝试保留 212px 左栏，打开工作区后 W 若不足 920px，左栏临时收为 52px 图标轨，宽度恢复后还原个人选择。设中区下限 400px、右区下限 380px。W ≥ 800 时右宽为 clamp(max(380,0.45W), rW, min(0.55W,W−400))，中宽为余量。W=840 时可用 380–440px，W=1200 时 540–660px。W < 800 自动单面专注，提供返回对话，不覆盖记忆比例。全宽占 W，中区保活且不可聚焦。用户手动全宽与窄窗强制全宽分别记录。尺寸恢复只解除自动态。

|中区场景|分栏、拖动、全宽时不变量|
|---|---|
|顶栏及全站|项目名 min-width:0、单行省略，预留至少 4 字，悬停/聚焦读全名。主操作 flex-shrink:0 靠右，项目五页和讨论胶囊中段横滚、边缘渐隐；任务详情工具仅 <440px 收入更多。全宽仍留项目识别与返回。|
|对话|阅读列最大 760，左右留 16–24，轮次轨独占 24，<480 缩为 16，点开才浮出摘要。输入器底锚，引用条和悬停操作不盖正文，变宽按首条可见消息及偏移恢复。|
|安静四列看板|grid-template-columns:repeat(4,minmax(240px,1fr))，列间 12，只有列区横滚，永不 2×2。保留每列纵向进度、选卡与筛选。|
|双屏会议|未展开且中宽 ≥800 左右 55:45，展开或更窄上下 52:48。只换网格，逐字稿和讨论同时可见，双滚动与输入保持，采音在外壳之外持有，不随布局启停。全宽返回后核对连续音频时间码。|
|事实、图谱、资料|默认图谱旁列资料；中宽 <720 将目录移到图下，保留选点、缩放、视口中心。点原件才进右栏。|
|执行轨迹|按 [E4](../../product/specs/E4-trace-and-evidence.md) 约束。上部概览、筛选、三泳道独立横滚，下部列表与详情 55:45，极窄时下部内部横滚。局部分隔只作用下半区，关闭局部详情不动全局。|
|交付、活动、名册、设置、首页|列表可换行，次要列进详情，主操作固定。按同一 W 算法，不为单页另建抽屉。客户视图例外见第一节。|

## 6. 核心四 · 桌面手感与可达性

- r 默认 50%，双击分隔线或在分隔线上按 Home 重置。现行 PRD 45%–55% 与两侧安全最小值取交集；更宽拖动候选为 380px 至 W−400px，需另行批准才放开，当前长表走全宽。拖动期间捕获指针，1px 可见线、10px 命中，0ms 过渡，左右键每次 1 个百分点，到界停止，不因拖出松手而折叠。
- 展开 210ms cubic-bezier(.2,.8,.2,1)，收起 170ms ease-in，减少动态效果时均为 0ms。快速反转以最新意图为准，不能等动画结束才保存。⤢ 调同一棵树，返回原比例。标签单行可横滚，活动项自动露出，拖排或键盘移动后保焦点，关闭键与切换键分离。
- ⌘\ / Ctrl+\ 切换。Esc 一次只退一层，输入法 → 顶层菜单、选择或局部详情 → 批注模式 → 手动全宽 → 收起，收起后还焦触发点。网页与终端获焦时由主进程路由外壳键，其余按键留给原控件。
- 文字和常用交互态最低对比度 4.5:1，焦点和状态线至少 3:1。空态直接选工具，加载只占当前视口，出错保留上下文，满载只在内容区滚动。

## 7. 五条验收旅程与施工顺序

|旅程|动作与通过条件|一票否决|
|---|---|---|
|空白起步|打开、退出启动台，零标签、输出、引用、成果。显式进入示例才有数据。|仅打开便建档、采音或开工。|
|五页连续|报告第七段、C14、网页填值并滚动、终端运行、旁白未发，收起 600 秒再开。逐项比对第 3 节，另测后台新增超过 128 条。|页面重载、游标漂移、日志悄悄缺段、草稿串线。|
|八步联动|按第 4 节，从三笔记录定位到网页，点选与框选各走一遍，发出后按引用回查。另测手动锁、乱序和失效来源。|无授权自动发、错误定位或切走用户正在读的页。|
|隔离|两个项目使用同名文件和同站点不同登录，切换时注入迟到回调，再进入客户视图尝试快捷键和深链。|任何旧项目原文、登录或内部能力泄漏。|
|崩溃与窄窗|分别中断界面、网页、后台及快照写入，回查最后修订。900×620、1320×850、宽屏与缩放下拖动，测会议连续性、四列、轨迹详情、两主题、键盘。|自动重跑、假称恢复、主操作挤掉或录音断流。|

**估算 25–48 人日**，以已有本地单用户底座为前提，含开发和回归，不含重型表格、远端同步、第三方认证适配与产品审批等待。

|顺序|人日|过关后再推进|
|---|---:|---|
|原生风险验证|3–5|多页隐藏、原生遮挡、输入焦点、缩放裁图及两项目隔离在签名壳复测。|
|外壳与布局|4–7|稳定标签、缩放、键盘、会议和全站容器门禁。|
|快照与恢复|4–7|迁移、事务、草稿、切项目、故障注入。|
|证据编辑与旁白|4–8|人工锁、核对表、差异、引用冻结、撤权。|
|终端和轨迹|4–8|多槽授权、日志补洞、精确跳转和回源。|
|网页批注与串联|4–8|隔离页、截图脱敏、两种选择、发送复核。|
|端到端回归|2–5|五旅程全量，真机长时、内存、客户视图和异常对账。|

### 离线走查与证据边界

在仓库根目录运行 `open experiments/reusable-right-workbench/index.html`，或直接双击。分发时保留整个目录。先在空白项目展开启动台，导入可信 Markdown、CSV 等本地文件或新建文稿。再切换山屿商店，从“打开执行轨迹”走到“定位终端输出”，旁开预览页，点选金额或框选提示，输入批注、引用、发送、回跳。用 + 继续打开项目材料，切换华沣物流检查隔离。确认外发前始终由人选择证据。

运行 `node experiments/reusable-right-workbench/verify.mjs`。脚本由 Git 公共目录解析同仓桌面依赖并启动本机 Chrome，可用 CHROME_PATH 指定可执行文件。用独立离线上下文检查主路径、失败回退、禁用态、项目切换、客户隔离和六母版。十分钟用虚拟时钟逐秒推进。宽度指实际工作台内容宽度，1280 使用全宽，616 使用分栏，375 使用单面。色值检查覆盖核心令牌组合和交互色，未进行全界面逐像素审计。图纸检查会在同一角度读取画布像素，比较实体与线框的覆盖面积，再验证切回实体及恢复图层时的画面。

原生验收仍需独立完成。样板只保留本窗口状态，刷新后清空。只使用可信小文件，勿导入客户原件。录音与视频由本机播放器播放，会议仅回放，旁白不调用模型，主对话仅追加本地消息。网页为本地可操作节点，批注保留位置和说明，不采集真实网页截图。后台进程、浏览器隔离存储、崩溃冷恢复、持久化事务、原生打开与写回、外发、实时录音、客户授权、跨平台字体和读屏仍未验证。正式排期为接入估算，须经独立质检和主理人走查后再进入客户端。
