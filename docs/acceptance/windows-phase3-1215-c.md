# Windows 第三阶段 · C 线文档与来源

候选基线 `5f671556680648db39af38267a79a80673f73eaa`。Windows 工作台 0.4.20，源码 Electron 45.3.2。以合成《科学的春天》双组同名稿、两个同名空间、两套同名目录和回环 HTTPS 配对档案验证。启动前令 Claude 和 Codex 历史扫描指向各自的空测试路径。通过现有桌面入口操作实际宿主。

| 场景 | 现象与验证 |
| --- | --- |
| 消息、话题、右栏与资料库 | 原入口可打开来源会话。新增「定位交付消息」直达所选稿次的原回复并突出显示。「返回稿件」恢复起点页面、同一文件、稿次和阅读位置。资料库搜索保留，话题草稿保留，关闭阅读器后焦点回打开文件的控件。两版乙组同名正文原始下标 1 → 0 → 1，始终按完整路径切换。临时来源回看保留原频道的未读位置。 |
| 工作区与过期响应 | 预览标明目录、文件路径和稿次，Git 文件标绑定提交。从工作区预览打开右栏后回到原控件。模拟记录最近访问的回复延迟，改走工作区后旧回复不再弹开右栏。 |
| #10 遗留档案与隔离 | 用缺少文件修订和空间隐私版本的合成档案验证宿主迁移。旧公开稿仍以 v1 阅读，旧私信附件获得原有所有者范围。TLS 配对成员读取旧私信附件、读取另一个同名空间的稿件均返回 404。切换同名空间与同名目录无串读，回原空间保留目录。 |
| 撤回与降权 | 通过配对成员实测降为访客后临时返回入口、此前未发草稿清除。原话题撤回后，来源动作提示失效，留在当前有权查看的固定稿。未创建事项。 |

改前从资料库进入来源会话，未直接定位交付回复。改后能从桌面和窄屏按同一步骤往返。初次候选窄屏关窗后焦点落在导航栏，原因是最近访问回执重绘资料卡后，原触发节点已经离开文档。现用重绘前保存的动作、文档和原文件下标恢复焦点，改后键盘复跑通过。保留失败图作为对照。

主要证据在 `D:/Mira 逆向/Daily-整改-1215/phase3/C/`。`before` 和 `after` 各有桌面/760 像素的资料库阅读器与来源图。`after/07-workspace-file.png` 至 `after/10-source-unavailable.png` 记录工作区、跨空间、降权及失效。扩展回归日志在 `regression`。

## 复跑

从仓库根目录设置 `MIRADESK_TEST_EXE` 为便携包 `Daily.exe`，或设置 `DAILY_TEST_SOURCE_ELECTRON` 为已有 Electron。`DAILY_PHASE3_SOURCE_SHOTS` 指定专项截图目录，`--baseline` 只对 `5f67155` 运行。其他既有脚本也须在启动前隔离 `DAILY_WORKBENCH_CLAUDE_SESSIONS_ROOT` 和 `DAILY_WORKBENCH_CODEX_SESSIONS_ROOT`。

```powershell
$env:DAILY_DOCUMENT_JOURNEY_MODE='fixture'
$tests = @('phase3-document-source-ui','document-reader-ui','document-same-file-journey','phase2-navigation-ui','web-source-pane-ui','running-preview-ui','document-formats-ui','html-reader-entry-ui','document-draft-ui')
foreach ($name in $tests) {
  node "apps/workbench/test/$name.mjs"
  if ($LASTEXITCODE) { throw $name }
}
$unit = @('chat-deliveries','file-desk','library','pairing','annotations','html-annotations')
node --test ($unit | ForEach-Object { "apps/workbench/test/$_.test.mjs" })
npm.cmd run typecheck
git diff --check
```

正式 Windows 集成包、真实客户历史档案以及 #10 全部跨客户扩展配置和项目阶段组合仍待专项联验。此轮旧档复核限已有宿主迁移路径。来源定位限具有可见交付回执的稿件，无回执的旧稿仍可使用原本的来源会话入口。网页及本机运行验证使用合成回环服务，助手回稿用本地协议夹具。
