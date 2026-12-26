# Daily 问题复盘与治理根因审计

- **日期**：2026-12-26
- **核验基线**：`main@425deee`
- **核验范围**：源码静态核验、模块级反例复现、GitHub Issues 复核、仓库文档与协作治理评审。未执行 Windows 实机全流程复验，未修改现有业务代码，也未覆盖现行权威规则文档（`AGENTS.md`、`PRODUCT.md`、`DESIGN.md`、`docs/issue-roadmap.md`）或恢复已暂停任务。
- **本次讨论确认的产品方向（待正式落盘）**：Daily 应学习 **Orca / T3 Code** 的定位，作为用户已有订阅与本机 Agent Harness（Claude Code、Codex、Kimi Code ACP，后续可扩展 OpenCode / 通用 ACP）之上的**多 Agent 协作控制面**，不再自行重造重型多模型供应商管理平台。

> 本文件作为问题与治理根因的持久记录，防止后续遗忘。对权威规则、代码与路线图的实际修改须在明确授权后逐项执行。

---

## 一、已核实问题清单

### A. AI 原生能力的结构性缺陷

#### 1. 大量依赖正则表达式理解用户意图
- **证据文件**：[apps/workbench/chat-dispatch.mjs](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/chat-dispatch.mjs#L21-L36)、[L96-L109](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/chat-dispatch.mjs#L96-L109)、[L174-L182](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/chat-dispatch.mjs#L174-L182)
- **现象与复现**（已交稿合成会话，未调用真实模型）：
  - `进度怎么样？` → 正常查询进度
  - `进度怎么样了？` → 重新加入执行队列
  - `请问，已经写好了吗？` → 重新加入执行队列
  - `还需要多久？` → 重新加入执行队列
  - `现在进度如何？` → 正常查询进度
- **根因**：`isProgressQuestion` 只覆盖了极窄的句式（漏掉“怎么样了”“写好了吗”“还要多久”）；同一文件还用正则硬处理资料查找、单字寒暄（如 `^的$`）与改稿指代。未命中即落入执行队列，在真实环境下存在**额外模型调用与费用风险**。

#### 2. 助手追问被误判成交付成果，措辞变化影响是否建稿
- **证据文件**：[apps/workbench/turn-outcome.mjs](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/turn-outcome.mjs#L1-L8)、[L19-L45](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/turn-outcome.mjs#L19-L45)、[apps/workbench/host.mjs](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/host.mjs)
- **现象与复现**：
  - 用户要求「写一封会后跟进邮件」，模型回复「我还没看到会议记录，能把纪要发来吗？」时，Daily 会创建文档、显示「正文已写好」，并在进度查询中宣布「已提交，等你验收。最新交付是第 1 稿。」
  - 同一份真实邮件正文，仅改变提问方式：
    - `写一封会后跟进邮件` → 生成稿件
    - `能帮我写一封会后跟进邮件吗？` → 不生成稿件，仅作普通回答
- **根因**：
  - `conversationIntent` 开头只剥离了 `请|麻烦`，无法识别「能帮我写…」等自然表达。
  - `unstructuredQuestion` 依赖三组硬编码正则同时命中（且 `input` 词表缺少“纪要”“记录”等常见词）；只要模型自然追问而未返回约定 JSON，兜底逻辑即按 `turnIntent === "draft"` 强行判为 `delivery`。

#### 3. 多 Bot 智能分工主要依靠关键词正则与固定权重，忽略否定语义
- **证据文件**：[apps/workbench/public/team-suggestion.js](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/public/team-suggestion.js#L1-L45)
- **现象与复现**：输入 `不要写成稿，只要对比分析两个方案。` 时，程序仍推荐写作助手作为主责并要求写出草稿。
- **根因**：`suggestDivision` 只通过关键词正则匹配角色并叠加人工权重；命中 `成稿` 即给写作助手 `+8` 权重，直接压过对比分析类匹配。目前因需用户确认未直接造成误派，但已暴露核心多智能体分工缺少真实语义理解。

---

### B. 多 Bot 协作深度不足

#### 4. 群分工执行时清空助手专业能力
- **证据文件**：[apps/workbench/team-runs.mjs](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/team-runs.mjs#L239-L250)
- **代码现状**：群分工创建任务时写死：
  ```js
  repository: null,
  tools: [],
  fieldActions: [],
  memory: "",
  lessons: "",
  skills: [],
  ```
- **矛盾**：该处理源于权限隔离与防越权审计，但结果导致用户配置的助手记忆、经验、技能和工具在群协作中全部失效。后续需在显式授权范围内保留助手专业能力，而不是简单清零。

#### 5. 重试耗尽预算后卡死汇总，且冲突判断依赖正则
- **证据文件**：[apps/workbench/team-runs.mjs](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/team-runs.mjs#L172-L185)、[L222](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/team-runs.mjs#L222)、[L260](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/team-runs.mjs#L260)、[L296-L331](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/team-runs.mjs#L296-L331)
- **现象**：两名助手 + 一次汇总，总预算 3 次；其中一名失败后重试成功，两人均已交稿，但汇总步骤因预算耗尽进入 `status = "budget"`，无法继续。当前 `teamCommand` 缺少保留已有成果、追加预算授权并续跑汇总的操作路径。
- **补充**：`summarizeTeam` 对“是否与表格核算冲突”“分歧线索”“待决项”的提取同样依赖固定正则。
- **整体局限**：当前群协作仍以预先确认的静态步骤为主，缺乏动态任务规划、执行中灵活调整分工及更完整的失败恢复闭环。

---

### C. 过度建设与范围膨胀

#### 6. 自研多模型供应商管理栈偏重且能力割裂
- **证据文件**：[apps/workbench/model-providers.mjs](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/model-providers.mjs)、[provider-vault.cjs](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/provider-vault.cjs)、[provider-vault.ps1](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/provider-vault.ps1)、[provider-desktop.cjs](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/provider-desktop.cjs)、[public/provider-settings.js](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/public/provider-settings.js)、[public/chat-model-picker.js](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/public/chat-model-picker.js)（关联议题 `#100`、`#101`、`#140`）
- **现状与矛盾**：零外部 SDK 依赖，纯手写 OpenAI 兼容 HTTP/SSE、防 Key 泄露分片过滤、Windows WinForms + DPAPI 加密弹窗、三段校验（可达/目录/实测）、品牌图标白名单、跨供应商目录与收藏筛选。
- **局限**：协议仅覆盖 `openai-chat`（无 Anthropic/Gemini 原生、无完整 Tool Calling 循环），凭据库仅支持 Windows DPAPI（非 Windows 直接不可用）；导致直连 HTTP 模型与完整 CLI Agent Harness（Codex / Claude Code / Kimi ACP）的能力模型天然割裂。
- **演进原因追溯**：源于 2026-12-12 将目标用户扩为“零技术背景 Windows 普通人”、Windows 端借 DeepSeek API 快速跑在线联验，并在后续多线程执行与严格审计中持续防御性膨胀。

#### 7. 在核心主路径验证前横跨 16+ 产品领域
- **证据**：[apps/workbench/public/market-catalog.js](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/public/market-catalog.js) 已内置 **23 个角色模板、9 个助手团**。
- **并行维护的领域**：即时消息与群聊（含投票/表情）、多 Agent 协作、会话与执行、文档阅读/编辑/HTML 批注/Office 导出、基础表格、内嵌多标签浏览器、Git 工作区管理、企业知识图谱 + 内置 MCP、FDE 现场诊断、小应用/静态发布、客户稿件签收、跨宿主组网与 Android 伴侣端、自动化调度、本地语音转写、Ed25519 离线激活码等。
- **代价**：每个领域都带来设计、权限、数据恢复、测试与回归成本，稀释了核心意图理解、协作深度和主路径稳定性的投入。

---

### D. 数据可靠性与隐私风险

#### 8. 草稿保存/删除失败静默吞错（#153）
- **证据文件**：[apps/workbench/public/workspace-view-state.js](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/public/workspace-view-state.js#L15-L24)
- **现象**：模拟 `localStorage` 空间不足后，保存第二稿仍显示成功但重建存储仅剩第一稿；删除失败后重新读取，已删旧稿回显。
- **根因**：`set()` 和 `delete()` 均使用空 `catch {}` 直接忽略存储异常，导致内存缓存与持久化状态脱节。

#### 9. 启动时主动预请求扫描外部 AI 工具 30 天历史（#155）
- **证据文件**：[apps/workbench/public/discovery.js](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/public/discovery.js#L45-L50)
- **现象**：`preload()` 在用户尚未主动选择导入历史前，同时调用 `scanAgents()` 与 `scanSessions()`（请求 `sessions?days=30`）。
- **边界**：本次核验未读取真实历史，也未发现该路径自动外发数据，但违背了“引擎检测与历史读取分离、按需授权扫描”的隐私边界。

#### 10. 混合工程错误穿透普通用户界面（#154）
- **证据文件**：[apps/workbench/public/user-error.js](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/public/user-error.js#L6-L9)
- **现象**：三条合成异常均原样穿透：
  - `发送失败 HTTP 502`
  - `未完成 task_status=PENDING`
  - `操作失败 err_code=503`
- **根因**：过滤逻辑只要文本包含任意中文字符且未命中路径/密钥/超长正则即直接放行。

---

### E. 长期技术架构与验证债务

#### 11. 核心状态全量深拷贝 + 单 JSON 同步落盘
- **证据文件**：[apps/workbench/host.mjs](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/host.mjs#L158-L176)
- **现状**：每次 `change()` 都执行 `structuredClone(state)` → 遍历全部空间与任务 → `JSON.stringify(next)` → `writeFileSync(temp, ..., { flush: true })` → `renameSync(temp, file)` 并广播 SSE。
- **风险**：原子替换降低了半写入损坏风险，但数据规模增长后可能阻塞 Node 主线程并引发并发超时/抖动（待压测定量，与 `#149` 相关）。

#### 12. 大文件职责过度集中，前端无类型且大量依赖 `innerHTML` 重绘
- **规模统计**（`apps/workbench` 主要 JS/CSS 模块合计约 45,454 行，JS 模块约 3.88 万行）：
  - `apps/workbench/public/app.js`：**5,440 行**（22 处 `innerHTML`）
  - `apps/workbench/host.mjs`：**1,958 行**
  - `apps/workbench/public/desk-files.js`：**1,582 行**
  - `apps/workbench/model.mjs`：**1,311 行**
  - `apps/workbench/public/desk-market.js`：**1,040 行**
- **风险**：核心文件同时承载入口、状态、业务判断与异常恢复，多线程开发极易冲突与回归；无类型原生 JS + `innerHTML` 整块重绘也是焦点丢失（`#150`）、滚动跳动（`#149`）、草稿与空间状态串台（`#140`/`#91`/`#153`）反复复发的结构性原因。

#### 13. 仓库内并存两套割裂架构，根级验证不覆盖正式工作台
- **证据文件**：[package.json](file:///Volumes/Dujiangyan-VM/Daily/package.json)、[tsconfig.workspace.json](file:///Volumes/Dujiangyan-VM/Daily/tsconfig.workspace.json)、[apps/workbench/mcp-http.mjs](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/mcp-http.mjs#L3-L6)
- **现状**：
  - `npm start` 启动 `apps/workbench`（正式产品，4.5 万行 JS），仅从 `packages/connectors` 引入了 3 个文件，未复用 `packages/contracts` 与 `packages/runtime`；
  - `npm test` 主要覆盖 `packages/*` 与研究原型 `apps/desktop`（含 `node_modules` 约 129 MB），`npm run typecheck` 完全不覆盖 `apps/workbench`；
  - 仓库还持续背负 `upstream/plane`（约 67 MB）与 `packages/plane-*` 的维护关注度；
  - 正式工作台必须单独跑 `npm run test:workbench`，根级全绿极易造成误判。

#### 14. 外部运行时与平台耦合分散
- **证据**：`apps/workbench` 含 33 处 `win32`/PowerShell 分支，外挂 3 个 Python 脚本（`fde-xlsx.py`、`office-text.py`、`local-asr.py`）和 1 个 PowerShell 脚本（`provider-vault.ps1`），macOS（`#20`/`#21`）长期暂缓，`android/` 伴侣端处于半游离状态。

---

### F. 研发交付与产品验证缺口

#### 15. 缺乏真实新用户验证（#70）
- **现状**：截至 `2026-12-26`，GitHub 共 32 张开放议题（P0: 13、P1: 10、P2: 8、待决策: 1）。`#70` 最新公开验收记录仍显示**真人样本为零**，尚未验证普通用户能否独立首聊、理解群分工、次日找回成果与次周复用。

#### 16. 版本号不能唯一标识代码（#156）
- **现状**：已记录两个均显示为 `0.4.20` 的候选环境，抽查文件分别对应不同提交，导致修复与实机反馈难以精准对应。

#### 17. 脚本测试全绿掩盖自然语言与状态组合失效
- **现状**：七组相关测试 33 项全部通过，但独立构造的自然语言反例与故障输入仍复现了误排队、误交稿、措辞敏感、否定语义失效和草稿静默丢失；此外当前工作树缺少 `parse5` 依赖，导致完整群协作测试无法直接启动（独立模块验证已复现反例）。

---

## 二、根因分析：文档体系与协作模式的治理漏洞

上述问题并非孤立的代码 bug，背后反映出**文档体系治理**与**多 Agent / AI 协作模式治理**上的 7 个结构性漏洞：

### （一）文档体系治理漏洞

1. **追加式文档导致“现行权威”与“历史快照”混杂**
   - [DESIGN.md](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/DESIGN.md)（647 行）和 [docs/issue-roadmap.md](file:///Volumes/Dujiangyan-VM/Daily/docs/issue-roadmap.md)（249 行）把现行规则、历史批次、旧样稿结论堆在同一文件中；权威分散在 `AGENTS.md`、`PRODUCT.md`、`DESIGN.md`、`product-boundary.md`、`product-blueprint-v1.md`、`product-requirements.md`、`consulting-problem-delivery-prd.md`、`issue-roadmap.md` 等 7–8 份交叉引用的文档里（`docs/` 共 62 份 MD、210 张 PNG）。
   - **后果**：执行者容易读取过时前提，文档治理本身越来越重，却依然没挡住根本方向偏差。

2. **规则重“像素合规与隔离红线”，缺“架构决策门（ADR）”**
   - 现有规则对颜色令牌、焦点框、Plane 隔离、截图格式、脱敏写法约束极细，但**没有任何架构红线或 ADR 机制**去拦截：
     - 用正则替代语义理解（`chat-dispatch.mjs`、`turn-outcome.mjs`、`team-suggestion.js`）；
     - 重复造commodity轮子（自建多模型供应商与 DPAPI 弹窗）；
     - 单 JSON 全量同步写入替代 SQLite；
     - 5,440 行无类型原生 JS + `innerHTML` 持续膨胀（甚至 [DESIGN.md L184](file:///Volumes/Dujiangyan-VM/Daily/apps/workbench/DESIGN.md#L184) 曾明确倾向“沿用现有页面脚本，避免迁移框架”）。
   - **后果**：小细节管得越来越严，大架构在没人把关的情况下自由腐化。

3. **只有“禁止删除/保留兼容”，没有“止损/退役（Stop-Doing）与前提冲突裁决”机制**
   - 文档反复强调保留旧入口、旧链接、旧角色与未明确授权退役的能力，却没有对互相冲突的产品前提做强制裁决——例如：
     - 「零技术背景、没听过 FDE 的 Windows 小白」 vs 「不卖 Token、BYOK 自配 API」 vs 「本机 CLI Harness 驱动」；
     - 「正式产品 `apps/workbench`」 vs 「仓库级验证与 TS 类型检查只护着 `apps/desktop` 和 `packages/*`」。
   - **后果**：范围呈**单向棘轮（只加不减）**，新概念叠加在未消解的旧前提上，越背越重。

4. **验收门禁偏“合规留证”，缺“对抗性反例”与“真人否决门”**
   - 流程鼓励产出测试绿灯、截图、回执文档，但没有强制要求：
     - 对自然语言入口做对抗性反例集测试（多一个“了”、换个礼貌问法、带否定词）；
     - 在真人试点样本为 0（`#70`）时，自动冻结新领域扩张。
   - **后果**：产生“工程非常忙碌、文档极其完备、测试全部通过”的高产错觉，掩盖核心体验并不可靠的事实。

---

### （二）协作模式治理漏洞

5. **多线程 AI 执行“忠实局部条款、盲视全局常识”**
   - 现有多线程交接表强调“独占文件、边界清晰、只改约定范围”，却缺少让执行者质疑上游假设的出口。
   - 当审计要求“绝对不越权”时，执行者为了稳过检查直接写死清空 `memory / skills / tools`；当 `#100` 被列为 P0 时，执行者顺着规范把 DPAPI、三段校验、目录筛选、品牌图标全部做满；当单测只测固定句式时，执行者只补窄正则分支。
   - **后果**：局部任务个个达标，全局产品越来越拧巴。

6. **围绕“上帝文件”按文件互斥拆线，逼出打补丁式旁路模块**
   - 因为 `public/app.js`（5,440 行）和 `host.mjs`（1,958 行）职责过度集中且需单人独占写入，并行线程只能向外长出越来越多的启发式小模块（`chat-dispatch.mjs`、`turn-outcome.mjs`、`team-suggestion.js`、`user-error.js`）来规避写冲突。
   - **后果**：本来应该下沉为**统一语义契约、明确状态机或 UI 组件抽象**的问题，被切碎成一堆彼此割裂的正则和兜底规则。

7. **“AI 调研 → AI 审计 → AI 开票 → AI 写码 → AI 验收”的自增强闭环**
   - 缺乏定期的**人工产品/架构止损检查点**和**统一提交门禁**（根级 CI 未覆盖 `apps/workbench`、构建物缺少唯一 commit 摘要）。
   - AI 极擅长在已有框架内发现新的边角缺口并开出新票（如从 `#100` 衍生 `#140`、`#154`），不断强化原有支线的复杂度，却很少主动提议“**砍掉这个前提 / 删掉这套自建层**”。

---

## 三、建议优先级与治理改进方向（草案，待确认）

### 产品与工程五步顺序

| 顺序 | 方向 | 核心目标 |
| --- | --- | --- |
| 1 | 执行可信度止血 | 不误派、不重复排队、不虚报交稿、不静默丢稿、不偷扫历史、不透出工程错误 |
| 2 | Agent 架构重选型 | 对齐 Orca / T3 Code：以用户已有订阅 / CLI Harness / ACP 为底座，冻结或退役重型自研供应商管理 |
| 3 | 多 Bot 协作深化 | 用语义/结构化契约替代关键词正则；在显式授权内保留助手记忆/技能/工具；支持追加预算续跑汇总 |
| 4 | 数据与工程地基 | 评估 `workspace.json` 向 SQLite 演进；拆解大文件；统一 `npm test` / 类型检查覆盖正式工作台；构建绑定唯一 commit 摘要 |
| 5 | 真人产品验证 | 推进 `#70`：从空白安装、首次交付、群分工到次日找回与次周复用 |

### 配套治理修补（4 项最小改动）

1. **现行规则瘦身与分离**：权威文档只保留“当前有效规则”，历史批次、快照与验收记录独立归档，避免混写。
2. **引入轻量 ADR 与 Stop-Doing 清单**：重大技术选型（是否自研模型层、是否引入 SQLite/组件框架、意图识别用规则还是模型契约）必须过一页 ADR；明确冻结/退役范围，打破只加不减的棘轮。
3. **升级验收门禁**：核心 AI 入口必须附带**自然语言对抗反例集**（否定词、口语变化、追问 vs 交付）；`#70` 真人样本未破零前，原则上冻结新外围领域扩张。
4. **在 AI 多线程派工前加“人工前提确认门”**：拆线前先由人确认“该前提本身是否值得做、是否对齐产品主定位”，避免 AI 忠实地把错误方向做到极致。
