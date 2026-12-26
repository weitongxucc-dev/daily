# Windows 0.4.6 · 多助手协作与本机转写

2026-12-12 在 Windows x64 打包的 Daily.exe 及包内宿主执行。各组使用隔离空间、测试授权及合成资料。常规端到端使用本地归档助手，CLI 故障由测试夹具控制。结果不能用于评估外部模型的准确率或真人上手率。

## 用户路径

| 路径 | 结果 |
| --- | --- |
| [建群选人](../screenshots/046-team-picker.png) | 含自建角色和默认助手。键盘空格选人、改总控、邀请真实配对身份、移除成员、移除助手、从选装 FDE 助手团建群。群外管理员看不到群历史及附件。成员移出后再读写被拒；已有私信不可带入。 |
| [活动安排](../screenshots/046-team-plan-0.png) | 原消息 fcca3bfb-f14e-4b8c-b185-51991725f2ce。取消方案后任务数不变。确认后第一位读活动备忘，第二位只读前序稿，总控拿两稿。三次调用，零正式事项。 |
| 现场交付 | 原消息 7cf6617e-2710-43ce-a432-fe325d71a3b8。点回两份交稿和工作表 B2，核对活动时间待决问题。 |
| [双原件并行核查](../screenshots/046-team-verified-sources.png) | 原消息 09a39344-d884-4c70-b882-205b415f5f8b，汇总 042142a5-fe45-4cc9-887b-a107d23085fc。I-01.wav 上传时无转录，本机识别后再分工。取证助手只收录音，审查助手只收 W-17.xlsx。总控汇总时只收到两稿，无原件附件。稿件可能含原文。汇总点回 00:09–00:17，播放器起点误差小于 0.1 秒。记录!B2 和 C2 聚焦并显示 09:00 和 09:12。零正式事项。 |
| 中断 | 受控 CLI 执行失败只重试该步骤，前序不重跑，后续可汇总。撤权、取消、移出成员会阻止新调用。单测覆盖暂停、继续、循环依赖、材料变更与次数预算。已发出的请求无法收回。 |
| 本机转写 | 桌面自检后宿主和客户端均重启，损坏音频不保存，取消不落稿。周会与访谈两段真实识别，原话题补录后继续，现场采集卡绑定 v2 后再修改仍保留旧稿。只读成员被拒。详见[素材与复跑步骤](issue23-local-interview-transcription.md)。 |
| 日常和专业回归 | 私信追问、找回第二稿及重启恢复，零正式事项。独立的专业回归单 f3d67d62-c9a1-4c8f-b5be-963a9a94b2a7 经审批恢复、核对和一次受控写入，独立配对测试身份签收 v2。此组使用预置转录，和上面的新录音核查分开计。 |

本地转写依赖现有 Python、faster-whisper 和离线模型。桌面测试只替代原生文件选择器的路径返回。I-01 中“工单”出现“供單”的误听，做判断前应回听。相邻两段可以共享起止时间，验收按完整时间范围选择。位置扩展标签必须同时匹配本轮冻结条目与录音时间或表格地址，拒绝不匹配的编号。

## 错误结论的处理

额外使用本机 Qwen3 4B 与一次性命令行测试适配器，模型不随产品分发。长请求曾超时，缩短要求后两份原稿正确列出访谈时间和表值，总控却误判 09:00 到 09:12 超过 30 分钟。只接受可核对的编号。旧格式附有时间的编号须与冻结条目匹配。带旧占位词的单元格引文同时要求编号和紧邻的完整原值吻合。

对完整且未截断的标准工单表，在有权读取该表的参与者端检查已引用的提交、首次人工响应、时限三格，工单须唯一。用同日分钟差核算，跨日、缺列、重复编号及缺少引用不作推断。最多展示十条。总控从交稿获取核算结果。只对常见中文超时说法提示潜在冲突；规则可能误报或漏报，不能替代人工验收。

在最终个人试点包的隔离档案中重放上述模型三份答复，汇总 6602a6ec-789a-44f7-a64f-8ca1c2e5a92f 优先显示 12 分钟、未超时，提示复核，保留原稿，回听与点表通过。[错误答复回放截图](../screenshots/046-replay-verified-sources.png)。回放使用原始输出，不计为新推理。常规 team-originals-ui 回归与单元测试另行核对时间差、错判和不完整授权。

## 复跑

在仓库根目录构建 Windows 包后，将 MIRADESK_TEST_EXE 设为该包 Daily.exe 的绝对路径。DAILY_TEST_ASR_HOME 指向含 issue23-model 和 issue23-asr 的测试依赖目录。运行 node apps/workbench/tools/newcomer/generate.mjs，并将输出目录设为 DAILY_NEWCOMER_KIT。

~~~powershell
npm.cmd --prefix apps/workbench run build:win
node apps/workbench/test/team-members-ui.mjs
node apps/workbench/test/team-runs-ui.mjs
node apps/workbench/test/team-recovery.mjs
node apps/workbench/test/team-originals-ui.mjs
node apps/workbench/test/local-asr-setup-ui.mjs
node apps/workbench/test/first-use-windows-ui.mjs
node apps/workbench/test/provider-recovery-ui.mjs
node apps/workbench/test/newcomer-ui.mjs
node apps/workbench/test/newcomer-observer-ui.mjs
npm.cmd run test:windows-journeys
npm.cmd run test:workbench
~~~

## #70 真人试用仍开放

[换书日材料与独立观察说明](../../apps/workbench/tools/newcomer/README.md)已预验。脚本完成私信两稿、未读语音提示、群内两份交稿、零正式事项、首屏恢复与模型失败重试。离线观察页测试失败分母、退出、回访、备份校验及零网络请求。真人参与者为 0，尚无首次可用时长、独立成功率或次周复用结论。
