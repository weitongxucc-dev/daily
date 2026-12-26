# #72 · 定时助手执行验收

用 Windows 源码 Electron（45.3.2）、真实工作台界面、隔离账号与临时数据目录验收。日程、助手、私信、频道和用量均为合成数据。测试宿主使用模拟的 `deepseek-flash`，用于核对助手默认模型的选择、调用次数和额度失败。应用通往已配置模型供应商的路径复用现有模型绑定与调用逻辑。

| 操作 | 观测结果 |
| --- | --- |
| 输入「每个工作日整理合成日程」，选 09:00 和 America/New_York | 工作日已识别，执行时刻留空等待补充。核对页显示下次时刻、执行助手、模型来源、回传私信、授权内容和次数。取消后零条计划。 |
| 从自动化页用一句话创建 12 秒后的一次任务 | 再次核对前没有保存；实际计时调用模拟模型一次。从运行记录回到原私信查看结果。 |
| 宿主停机跨过触发时间，然后重启两次 | 周期计划仍启用。第一次重启只补跑一次，第二次没有重派同一次。设为跳过的计划有原因和原频道记录，没有模型调用。 |
| 到期前暂停或撤回授权 | 通过实际宿主命令设置，实际触发点后均为零次。 |
| 模拟供应商返回额度失败 | 失败可从运行记录回到原频道。后续手动请求被阻止，总共只请求一次。全程零事项。 |

截图：[补充工作日时间](issue72-routines/01-clarify-workday.png) · [授权预览](issue72-routines/02-review-workday-zone.png) · [原私信回复](issue72-routines/03-result-original-dm.png) · [补跑记录](issue72-routines/04-recovered-once.png) · [原频道额度失败](issue72-routines/06-provider-quota-original.png)

从仓库根目录复跑。源码模式设置 `DAILY_TEST_SOURCE_ELECTRON` 为 Electron 路径。正式包模式改用 `MIRADESK_TEST_EXE`，脚本直接使用该包内宿主与 Renderer，模型仍由夹具提供。

```powershell
$env:DAILY_ROUTINE_SHOTS = Join-Path (Get-Location).Path 'apps/workbench/.local/issue72-routines'
node apps/workbench/test/routines-ui.mjs
node --test apps/workbench/test/routines.test.mjs apps/workbench/test/desk-plans.test.mjs apps/workbench/test/operations.test.mjs apps/workbench/test/field-workflow.test.mjs apps/workbench/test/license.test.mjs
```

工作日按周一至周五计算。时区使用 IANA 名称，夏令时不存在或重复的一次时间要求另选。错过判断容许 5 秒调度延迟，补跑的窗口为 15 分钟。重启时已经开始但没有完成的执行会给出中止记录。此轮实测覆盖本机所有者路径，实际供应商、配对设备撤权和正式包留待联验。定时授权只含本轮文本、助手职责和显式选择条件所需的共享待采集卡标题。
