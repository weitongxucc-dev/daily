# #101 聊天模型选择验收

Windows x64 正式 Daily 0.4.12 便携版，使用独立 Electron 档案、测试授权、实际 Workbench 宿主和 HTTPS 配对。两个同名 Atlas 目录项、计费来源、模型回答和供应商失败由隔离的本地协议夹具提供。测试没有使用外部模型账户或真实账单。

## 接入

- 工作台优先读取当前空间的 `modelCatalog`，兼容快照根级的同名数组。目录项包含 `providerId`、`providerName`、`engine`、`modelId`、`displayName`、`efforts`、`sources`、`available` 和 `unavailableReason`。能力列表使用字符串数组。无目录时「打开供应商设置」进入工作台设置并尝试 `ops.providers`。
- `assistant.save` 的 `modelSelection` 保存助手默认，`null` 表示清除。私信、话题和工作会话的临时偏好保存在本机，按身份、空间、频道、话题、会话及助手定位。群分工可沿用当前偏好，也可单独修改本次参与者和汇总助手的选择。取消分工会丢弃本次修改。
- 发往宿主的是 `{providerId,engine,modelId,effort?,source?}`。私信、会话补充使用 `modelSelection`，群分工和群内消息使用按助手 ID 索引的 `modelSelections`。宿主把模型引用绑定到出站消息、队列条目、协作步骤与交稿。选了模型的运行中补充排入下一轮，当前轮仍使用原选择。
- 与 #100 对接点为 `startHost({models})`。`models.catalog(space,actor)` 同步返回已授权目录，`models.validate(space,actorId,ref,assistantId)` 同步复核，拒绝时抛出脱敏错误。`models.execute({space,task,actorId,selection,previous,signal,onText,measure})` 执行已冻结选择。入队和开始执行时均校验权限及可用性。目录和执行服务尚由测试夹具提供，生产供应商配置、凭据存储、调用和费用回执归 #100 联验。

## Windows 复跑

```powershell
npm --prefix apps/workbench run build:win
$env:MIRADESK_TEST_EXE = (Resolve-Path 'apps/workbench/release/Daily-0.4.12-win-x64/Daily.exe').Path
$env:DAILY_MODEL_PICKER_SHOTS = Join-Path $PWD 'apps/workbench/release/issue101-final-evidence'
node apps/workbench/test/chat-model-picker-ui.mjs
node apps/workbench/test/team-runs-ui.mjs
node apps/workbench/test/document-reader-ui.mjs
npm run test:workbench
```

1. 空目录进入供应商设置。助手配置选默认模型，私信可搜索两个同名模型并区分来源。在 720×740 窗口验证菜单完整显示、方向键选项、回车与 Escape 焦点恢复。[窄窗与选项](../screenshots/issue101-narrow-model-picker.png)
2. 私信改用示例乙，同一私信的两个话题、另一个助手和另一个空间各自保持原选择。同一会话的排队消息绑定示例甲，切换为示例乙、撤回另一条、重启应用和宿主后继续，出队仍用示例甲。[队列冻结](../screenshots/issue101-queued-model.png)
3. 在供应商停用前冻结一条队列消息，恢复队列后宿主拒绝执行，夹具的调用次数不变。再从私信送出失效选择，收到 HTTP 403 且输入保留。恢复助手默认后返回示例甲。[停用提示](../screenshots/issue101-model-unavailable.png)
4. 群聊输入区可分别指定助手模型。分工预览显示各参与者及汇总模型。取消预览没有发消息，重新打开没有继承取消的临时改动。部分失败后从原话题重试，失败步骤继续使用原引用。配对成员降为只读后目录与选择器消失，写入 HTTP 403。正式事项数为 0。[群聊紧凑选择器](../screenshots/issue101-group-model-picker.png)
