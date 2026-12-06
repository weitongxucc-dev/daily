# DAILY-011 桌面真实验收与回归 Smoke 计划

## 目标

这份计划为 Daily 桌面边界提供一条可重复的最小验收路径。验收对象是 Electron 主进程、Preload 桥接、Renderer 交互、本地 Runtime 持久化和文件导出之间的边界，主流程从本地 Issue 进入 Run，再经过 Evidence 与 Context Package 审核，最后导出 Markdown Deliverable。

验收不依赖 Plane、GitHub、REA 安装或远程账号。默认使用 Daily 的 Mock REA 或 Local Files 路径，外部服务只作为额外集成测试。

## 三种结果的判定方式

| 层级 | 入口与命令 | 可以证明的内容 | 不能替代的内容 |
| --- | --- | --- | --- |
| 真实 Electron 交互 | `npm --prefix apps/desktop run dev`，或构建后 `npm --prefix apps/desktop run start` | BrowserWindow、真实 Preload、contextIsolation、Renderer 点击和表单、IPC、系统目录选择与保存对话框、同一用户数据目录重启 | 不能只凭页面显示推断所有 Runtime 状态，需在重启后重新读取并记录本地对象 |
| Node 模拟 | `npm run test:runtime`，重点是 `packages/runtime/src/p0.3-acceptance.test.ts` | 本地 Store、Mock REA、失败 Run、Evidence/Context 审核、Solution Issue 血缘、Deliverable 内容与导出、部分恢复和错误边界 | 不创建 BrowserWindow，不运行 contextBridge，不触发真实对话框，也不能证明 IPC sender 校验 |
| 构建与静态检查 | `npm run typecheck`、`npm run build:desktop`、`git diff --check` | TypeScript 类型、主进程编译、Renderer 打包和补丁格式 | 构建通过不等于 UI 可用，也不等于真实 Electron 验收通过 |

执行报告必须逐项标记 `通过`、`失败` 或 `未执行`，并写明运行层级。不能把 Node 模拟或构建结果记为真实 Electron 通过。

## 可重复环境

### 前置条件

- Node 与 npm 可用，首次运行先执行 `npm install`。
- 在仓库根目录执行命令，避免从 `apps/desktop` 目录运行时解析路径不同。
- 准备一个新的空目录作为选中的本地 Workspace。目录内可放入一个无敏感信息的 `README.md`，用于验证 Local Files 读取范围。
- 为每轮真实 Electron 验收使用新的 Electron 用户数据目录，或在验收报告中记录当前 `app.getPath("userData")`。应用数据位于该目录下的 `daily/`，其中包括 `issues.json`、`runs.json`、`evidence.json`、`context-packages.json`、`deliverables.json`、`audit.json` 和 `workspace-config.json`。
- 不配置 GitHub、REA Token、Plane 地址或外部 API。若环境已有配置，报告中应注明配置来源和是否实际使用。

### 启动命令

开发模式使用下面的命令，Electron 主进程会等待 Vite 开发服务器后打开窗口。

```sh
npm --prefix apps/desktop run dev
```

构建后的启动顺序如下。`build:desktop` 会生成主进程和 Renderer 产物，`start` 通过 Electron 打开产物。

```sh
npm run build:desktop
npm --prefix apps/desktop run start
```

需要隔离用户数据时，把 Electron 的 `--user-data-dir` 参数传给 `start`，并在报告中记录该临时目录。示例命令如下。

```sh
SMOKE_PROFILE="$(mktemp -d)"
npm --prefix apps/desktop run start -- --user-data-dir="$SMOKE_PROFILE"
```

应用退出后再次使用相同的 `SMOKE_PROFILE` 启动，用于重启恢复检查。不要删除该目录后再宣称验证了恢复。

## 最小真实 Electron 路径

每轮从全新的临时 Profile 和空 Workspace 开始。点击和结果按顺序记录，截图至少包含 Issue、Run、Context 状态和导出结果。

### 1. 空工作区与边界

1. 启动应用，确认窗口由 Electron 打开，Renderer 没有 Node 集成，页面能显示 Workspace 选择入口。
2. 选择前置条件中的空 Workspace 目录，确认标题栏显示该目录名，应用只把它作为本地目标路径。
3. 观察 Issue 列表和空状态。当前 `DailyRuntimeService` 在全新数据目录中会写入三个默认 Issue，因此“空工作区”只能证明选中的文件夹为空，不能直接证明 Issue 数量为零。若产品验收要求零 Issue，应将该项记为失败或待修复，并保留截图和数据目录说明。
4. 尝试启动 Run 前不选择 Workspace，或在尚未选择 Workspace 的 Profile 中点击 Run。预期主进程拒绝请求并显示 `Select a local workspace folder before starting an Agent Run`，不能访问 Workspace 外路径。
5. 在已选择 Workspace 后用默认的 `workspace://current-project` 目标启动 Run。再用开发工具或等效入口尝试一个 Workspace 外的绝对路径，预期主进程拒绝并显示 `Agent target must stay inside the selected workspace`。

### 2. 创建本地 Issue

1. 点击 `+ New issue`，选择已有 Issue Type 和本地 Agent，填写标题与描述，提交 `Create Issue`。
2. 预期新 Issue 进入 Todo，出现在当前 Issue 列表，项目、Stage、Issue Type 和 Agent 关系可见。刷新页面后仍能看到该 Issue。
3. 取消新建窗口，确认不会产生 Issue。
4. 如要验证字段边界，选择带必填自定义字段的 Issue Type，先留空提交。预期显示字段校验错误，不能写入半成品 Issue。

### 3. 启动 Run 和查看 Evidence

1. 在刚创建的 Issue 页面点击 `Run analysis`，目标保持 `workspace://current-project`。
2. 默认未配置 REA 时，默认 Investigator Agent 使用 Local Files 路径完成 Run。预期 Run History 出现一条本地 Run，最终状态为 `completed`，Evidence 数量大于零，Issue 关联的 Run 和 Evidence 在刷新后仍存在。Mock REA 只用于 Node 模拟检查。
3. 打开 Evidence 页面，确认每条 Evidence 显示来源、类型和状态。不要把仅有数量变化当成来源审查通过，至少打开一条 Evidence 并记录其来源摘要。
4. 在 Evidence Viewer 点击 `Approve`，刷新后状态仍为 `approved`。通过 Audit 列表或 Node 模拟检查确认存在 `evidence.reviewed` 记录。

### 4. Context Package 审核

1. 回到 Issue 页面，打开生成的 Context Package，确认其状态初始不是 `approved`。
2. 点击 `Approve Context`，预期状态变为 `approved`，刷新后仍保持，Audit 中有 `context.reviewed`。
3. 若 Context Package 存在冲突，逐项打开来源，选择 `Mark in review`、`Resolve conflict` 或 `Accept uncertainty` 之一，填写证据依据或选择 View。刷新后确认冲突审查结果仍在 Context Package 中。
4. 在 Context 未批准前点击生成交付物或创建 Solution Issue，预期操作被拒绝并显示需要先批准 Context Package。该失败路径必须记录。

### 5. Deliverable 导出

1. Context 批准后点击 `Generate Markdown`，预期 Deliverable Preview 显示 Markdown 内容和来源 Context Package。
2. 点击 `Export .md`，在保存对话框中选择一个不存在的 `.md` 文件，预期文件写入成功，Audit 中有 `deliverable.exported`，文件内容包含 Context Package 标识和 Evidence 引用。
3. 再次导出到同一个文件，预期被拒绝并显示文件已存在。该路径验证了 `wx` 写入保护，不应覆盖已有文件。
4. 在保存对话框中点击取消，预期界面显示 `Export canceled.`，不产生导出 Audit，也不创建文件。

### 6. 失败、取消和恢复

#### 失败

1. 在 Settings 中配置一个不存在或返回非零退出码的本地 REA 命令，执行 Health Check 或 Run。
2. 预期 Run 进入 `failed`，界面显示可理解的错误，日志和界面不泄露命令参数、环境值或私有 stderr。Node 验收用临时失败脚本复现 `rea_cli_failed`，可作为失败证据。
3. 恢复为默认 Mock REA 或 Local Files 后重新运行，确认失败 Run 保留在历史中，新 Run 可以独立完成。

#### 取消

1. 真实界面目前只为 Squad Run 提供 `Cancel`。配置一个 Squad 后，在其未完成时点击 `Cancel`，预期 Squad 和活动子 Run 进入 `cancelled`，按钮状态和历史一致。
2. 单 Agent Run 当前没有 Renderer 取消按钮或 `run:cancel` IPC handler，不能把单 Agent 的取消标记为真实 Electron 通过。使用 Node 状态机测试验证 `cancelled` 状态、事件和可重试规则，并在报告中记录这个边界缺口。

#### 重启恢复

1. 完成至少一个 Issue、Run、Evidence、已批准 Context 和 Deliverable，并记录临时 Profile 路径。
2. 正常退出 Electron，再使用相同 Profile 启动。预期 Workspace Root、Issue、Run History、Evidence、Context 状态和 Deliverable 均能重新读取，导出文件仍在原位置。
3. 若要覆盖未完成 Run，使用 Node 模拟将 Run 或 Squad Run 保持为 `queued`、`running` 或 `blocked` 后重新构造持久化 Store，确认 `recoverable()` 能列出它。真实 Electron 当前启动路径没有自动恢复执行器，重启后能读到记录不等于会自动续跑，报告必须区分“记录恢复”和“执行恢复”。

## IPC sender 校验

主进程的每个业务 `ipcMain.handle` 都先执行 `assertTrustedSender`，只有当前 `mainWindow.webContents` 可以调用。`app:get-runtime` 是运行信息入口，当前没有 sender 校验，验收时只把它作为公开运行信息读取，不把它当作业务写入权限。

真实 Electron 验收需要证明下面两点。

1. 正常 Renderer 通过 Preload 暴露的方法可以调用 `issue:list-local`、`issue:create-local`、`run:start`、审核和导出入口。
2. 非当前窗口的 WebContents 不能调用受保护的业务通道，主进程应抛出 `Untrusted IPC sender`，且不能写入 Issue、Run、Evidence、Context、Deliverable 或 Audit。

当前仓库没有独立的第二窗口或自动化 Electron Harness，因此第二点需要在真实 Electron 验收中用受控测试窗口或后续 Harness 记录。Node 模拟不能伪造 `IpcMainInvokeEvent` 并据此宣称 sender 校验通过。若这一步未执行，报告必须写 `未执行`。

## Node 模拟检查

仓库已有的 `p0.3-acceptance.test.ts` 覆盖了最小本地端到端数据链路，并在 `npm run test:runtime` 中执行。单独运行命令如下。

```sh
node --experimental-strip-types packages/runtime/src/p0.3-acceptance.test.ts
```

IPC sender 边界还提供了不依赖 Electron 二进制的纯函数检查，命令如下。

```sh
npm run test:desktop-security
```

该检查覆盖可信主窗口、未知 WebContents 和主窗口尚未建立三种情况。它证明 sender 比较规则和错误结果，不能替代真实 Electron 的第二窗口调用验证。

该检查使用 `MockReaTransport` 和临时目录，临时创建 Electron `safeStorage` stub 以调用同一 `DailyRuntimeService` 入口。它覆盖这些结果。

- 成功 Run、Connector Call、Evidence 和 Context Package 的血缘。
- 非零 CLI 退出转为失败 Run，且私有 stderr 不进入错误结果。
- Evidence 批准、Context 批准、Solution Issue 关联和 Markdown 内容。
- Deliverable 导出、防止覆盖已有文件和导出 Audit。
- 自定义 Issue Type 字段校验和非法 Issue 状态转换。

`p0.3-acceptance.test.ts` 不创建 BrowserWindow，不执行 Renderer 点击，不显示系统目录或保存对话框，不验证实际 Preload 暴露对象，不验证 IPC sender，也不证明自动重启续跑。`packages/runtime/src/squad.test.ts` 还覆盖 Squad 取消、重试和持久化恢复，运行完整的 `npm run test:runtime` 才能包含这些检查。

## 回归命令和报告模板

每次 DAILY-011 回归至少运行下面的命令。

```sh
npm test
npm run typecheck
npm run build:desktop
git diff --check
```

命令结果只代表对应层级。报告使用以下字段，避免把构建通过写成 UI 验收。

```text
日期与平台：
提交：
Electron 启动方式：dev / build + start
临时 Profile：
临时 Workspace：

真实 Electron
- 空工作区：通过 / 失败 / 未执行，证据：
- 本地 Issue：通过 / 失败 / 未执行，证据：
- Run 与 Evidence：通过 / 失败 / 未执行，证据：
- Context 审核：通过 / 失败 / 未执行，证据：
- Deliverable 导出、覆盖保护、取消：通过 / 失败 / 未执行，证据：
- 失败 Run：通过 / 失败 / 未执行，证据：
- Squad 取消：通过 / 失败 / 未执行，证据：
- 重启读取恢复：通过 / 失败 / 未执行，证据：
- IPC sender：通过 / 失败 / 未执行，证据：

Node 模拟
- npm run test:runtime：通过 / 失败，输出：
- p0.3-acceptance：通过 / 失败，输出：

构建结果
- npm test：通过 / 失败，输出：
- npm run typecheck：通过 / 失败，输出：
- npm run build:desktop：通过 / 失败，输出：
- git diff --check：通过 / 失败，输出：

限制与未覆盖项：
```

## 当前实现限制

- 全新 Runtime 数据目录会创建三个默认 Issue，不能直接满足“零 Issue 的空工作区”语义。
- 单 Agent Run 没有取消 IPC 或 Renderer 控件，取消验收只能覆盖 Squad Run 或 Node 状态机。
- Electron 启动时会恢复 Workspace 配置和本地 JSON 记录，但没有自动扫描并继续执行未完成 Run 的启动流程。
- `app:get-runtime` 当前没有 sender 校验，业务通道仍由 `assertTrustedSender` 保护。
- 真实 IPC sender 的负向测试没有现成 Harness，必须单独执行并保留证据，或后续补充专用 Electron 测试入口。
- `npm run build:desktop`、TypeScript 检查和 Node 测试都不能替代真实 Electron 的点击、对话框、失败提示、重启和权限边界验收。
