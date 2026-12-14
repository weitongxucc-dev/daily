# Windows 交互验收 · 群分工与待处理

[群分工 #138](https://github.com/weitongxucc-dev/daily/issues/138) · [待处理 #139](https://github.com/weitongxucc-dev/daily/issues/139)

用隔离档案和合成课堂材料。群分工使用本地模板，待处理夹具模拟正常问询、图谱提案和宿主退出时已发送但未确认的引导。真人试用另见 #70。

## 回归入口

在仓库根目录运行。将环境变量 `MIRADESK_TEST_EXE` 指向本轮 `Daily.exe` 可复跑打包宿主和桌面，默认走源码 Electron。测试截图分别写入 `DAILY_TEAM_SHOTS`、`DAILY_UX_B_SHOTS` 指定目录。

```powershell
node apps/workbench/test/team-runs-ui.mjs
node apps/workbench/test/pending-actions-ui.mjs
node --test apps/workbench/test/pending-actions.test.mjs apps/workbench/test/turn-island.test.mjs apps/workbench/test/team-runs.test.mjs
```

- 群分工场景区分普通群消息、指定一位助手答复和显式多人协作。核对交稿人、依赖、授权材料、调用上限、模型来源和回传位置。更换主责、撤销单份材料、预算不足、125% 缩放的键盘导航、取消和连续两次确认均有断言。已有分工回归另覆盖复核失败、按预算重试与撤权。
- 同一频道用三个原话题触发问询、审批和未知回执。全部标为已读后待处理仍保留，切空间及重启后可回原请求。浮岛回跳使用桌面桥，自动化发出展开信号并操作浮岛内的按钮。未知引导撤回为本会话草稿且不启动模型，再处理问询和撤回审批来源。失效审批同时从浮岛、主界面和图谱列表隐藏，过期写请求被宿主拒绝。
- 旧版对照指向 0.4.19 便携包，按脚本分别增加 `DAILY_TEAM_BASELINE=1` 或 `DAILY_PENDING_BASELINE=1`。该模式使用同一组夹具，截图为 `before-group-plan.png`、`before-inbox.png`、`before-receipt.png`。改后文件为 `after-group-plan-活动安排.png`、`after-group-footer-活动安排.png`、`after-pending.png`、`after-island.png`、`after-receipt.png`。

分工确认参考 Mira 的协作与队列回执，收件箱筛选参考 Zulip 的近期对话和话题关注。保留 Daily 自有授权、预算与每轮回执。 [Mira 协作](https://mira.pro/docs/team) · [Mira 排队与引导](https://mira.pro/docs/queue) · [Zulip 近期对话](https://zulip.com/help/recent-conversations)
