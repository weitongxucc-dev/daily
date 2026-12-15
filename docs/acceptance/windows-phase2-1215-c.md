# Windows 第二阶段 · C 线导航与空间

基线 `355703fda1cf18bfb5453636686f334988d46d8b`，实现 `428e2e6ef05b55faea37a93d220d3727214cfaa4`。Windows 工作台 0.4.20，源码 Electron 45.3.2。使用独立工作台档案、临时 Git 仓库、合成文档、回环 TLS 和配对身份。正式截图复跑将自动历史扫描根指向空测试路径。

## #143 验收

| 场景 | 实测 | 证据 |
| --- | --- | --- |
| 通用与专业导航 | 空白工作空间默认依次显示消息、成员、资料库，现场入口收起。所有者从「更多」显示或收起现场工具。已有闭环的专业空间保留问题闭环和企业图谱，刷新历史 `#loops` 路径仍显示已切换的采上下文阶段。 | `before` / `after` 的 `01-general-desktop-light.png`、`03-general-narrow-dark.png`，`after/05-professional-deep-link.png` |
| 同名空间、窄屏与键盘 | 1450 像素浅色及 760 像素深色。空间选择器按稳定编号区分同名项。Enter 打开，重复匹配时 Enter 聚焦结果，方向键选行，Escape 回触发按钮。窄屏弹层在视口内。切乙方后搜索甲方话题为零结果。 | `before` / `after` 的 `02-space-picker-desktop.png`、`04-space-picker-narrow.png` |
| 同名 Git 目录与阅读恢复 | 两个同名目录绑定不同提交，现存未提交编辑未显示。缺失路径报错，原绑定入口可改填有效目录。甲 → 乙 → 甲及宿主与 Electron 重启后恢复甲方话题、未发草稿、阅读位置和 Git 目录。乙空间未显示甲方正文、话题和草稿。 | `after/07-invalid-path.png` 至 `after/12-process-restart-restored.png`，`after/16-repo-restored-after-restart.png` |
| 明确转事项 | 读稿后事项仍为零。界面确认前看到频道、固定第 1 稿和负责人；确认后产生一项，宿主重复确认返回同一 ID。配对成员降为只读后旧草稿消失，只读访客仍可打开授权会话，转事项动作隐藏。 | `after/13-confirm-conversion.png`、`after/15-downgraded-device.png` |
| 配对与委派 | 设备面板明确是以成员身份访问当前宿主。组网面板分别描述项目执行与审批回传。双回环宿主验证发起与接收权限分开、每单审批、执行或回传前撤权、离网影响和旧回执保留。 | `after/14-device-scope.png`、`regression/space-network-ui-leave-confirmation.png` |

首次候选复跑时脚本等待普通频道输入框，但恢复成功的页面显示话题输入框。改为等待工作台导航。随后实测发现绑定提交保留而重启后选中目录变成默认目录。本线将已绑定仓库 ID 和目录按原空间保存，重启后重新从固定提交取目录。两处失败及恢复证据保留在 `after`。

## #10 剩余条件

复核 [第一阶段记录](windows-phase1-1215.md)。本轮补到同名空间、同名 Git 目录恢复及跨空间搜索，并覆盖专业闭环阶段刷新。低权限正式成员的旧引用失效、原件撤权、解绑清空继续由既有回归覆盖。可选项目的通用多阶段切换、历史档案迁移、全部助手／记忆／来源／交付／工具配置的跨客户组合仍未逐项验收。正式 Windows 同包、真实跨机器网络及 #70 真人体验另验。

设计参考以工作台 [DESIGN B1/B9/C8/C9](../../apps/workbench/DESIGN.md) 为准。空间与工作目录各自有清晰归属，Git 界面明确显示当前使用的快照。参照 [Mira 工作区与会话](https://mira.pro/docs/zh/concepts) 和 [Orca 的实际 Git worktree](https://orca.dev/docs/model/worktrees)。

## 复跑

从仓库根目录设置 `MIRADESK_TEST_EXE` 为目标便携包的 `Daily.exe`，或设置 `DAILY_TEST_SOURCE_ELECTRON` 为已有源码 Electron。`DAILY_NAVIGATION_SHOTS` 指定截图目录。`--baseline` 只在 `355703f` 上运行同一脚本。复跑既有 `phase1-scope-ui.mjs` 和 `space-network-ui.mjs` 时可用 `ELECTRON_OVERRIDE_DIST_PATH` 指向已存在的 Electron 目录，并通过 `DAILY_WORKBENCH_CLAUDE_SESSIONS_ROOT`、`DAILY_WORKBENCH_CODEX_SESSIONS_ROOT` 隔离扫描。

```powershell
node apps/workbench/test/phase2-navigation-ui.mjs
Push-Location apps/workbench
node test/phase1-scope-ui.mjs
node test/document-reader-ui.mjs
node test/space-network-ui.mjs
node --test test/space-network.test.mjs
$tests = @('file-desk','desk-plans','pairing','fde-loops','enterprise-graph')
node --test ($tests | ForEach-Object { "test/$_.test.mjs" })
Pop-Location
npm.cmd run typecheck
git diff --check
```

改前／改后专项、三项既有 Electron 回归、26 项专项测试及类型检查通过。截图及日志目录 `D:/Mira 逆向/Daily-整改-1215/phase2/C`。
