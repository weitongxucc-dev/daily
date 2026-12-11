# Mac 真机的组网离网与客户签收

来源端使用 Windows，受托端使用独立 Mac。两端运行同一份 Daily 源码并互相校验宿主、组网、配对、资料库和签收相关文件的 SHA-256 指纹。使用 Node.js 22.15+、OpenSSL 和 Python 3。夹具启动隔离的数据目录与 HTTPS 监听器，测试结束只关闭自己启动的宿主。

## 先验证离网

从仓库根目录在 Windows 启动来源端。下面两个地址用两台机器各自的局域网 IPv4 替换，绑定文件必须是新文件。

```powershell
node apps/workbench/test/network-field.mjs source C:/path/to/isolated/binding.json WINDOWS_IPV4 MAC_IPV4 --departure
```

将同版 `apps/workbench`、`packages/connectors/src` 和本轮生成的绑定文件放到 Mac 的独立目录。不必复制 `node_modules`。绑定文件含本轮握手凭据，只交给指定的测试设备。Mac 从该目录运行受托端，传入自己的局域网 IPv4。

```sh
node apps/workbench/test/network-field.mjs target ./binding.json MAC_IPV4 --departure
```

来源宿主派发合成 W-17，Mac 记录一个待审 Run，并核对 12 / 30 分钟。Windows 离网，Mac 确认同一条委派被禁用，审批被宿主拒绝。Mac 重启后再次核对该委派的 ID、Run 和阻塞原因，来源宿主确认原话题零条回传。

## 联合验证 #29/#34

两端都使用 `--integrated`。Windows 来源端先转写合成 I-01，再在同一条原消息、同一张事项和同一份 W-17 上分别测试四种授权。四个连接分别用于成功回传、撤回回传权、执行前撤权、待审时离网。重试和重连后逐个核对 Run 和回执数量。受托端从包内导入同一合成录音及人工标注，并生成同一工作簿。来源端用两份原件的 SHA-256 核对输入一致。

来源端用成功返回原话题的回执和本地复核证据核对首次响应分钟数，再定案交付 v2，内部继续编辑至 v3。Mac 使用具名客户测试会话签收 v2 的第 3 行。Windows 核对签收人、文档 ID、版本、行号、引文及阅读和签收时间。

现场模式输出两个设备的平台和源码指纹，以及委派和签收记录的可对照 ID。测试过程中的配对码、会话 cookie、绑定文件和设备证书不入 Git。若用 `DAILY_FIELD_ALLOW_LOOPBACK=1` 在同一台机器跑开发自检，输出会标记 `field:false`。

## 2026-12-11 联合回归记录

Windows 来源宿主从无转录的 I-01 开始，使用本地 Faster Whisper 识别主管对超时的回忆。审查同时引用录音第 9 至 17 秒和 W-17 工作表「记录」的 B2、C2。负责人批准写入后，宿主把证据和回执回复到原话题，定案据此记录首次响应为 12 分钟，整体超时率仍待补样本。[转写与原件定位](issue23-local-interview-transcription.md)

两个独立 Windows 宿主完成了同单联合回归。工单 `91769094-e2cb-444b-9cee-eb3044cad263`、原话题 `21859110-22c7-4282-bd84-1dc7b8d3837d`。待审离网后重连保持同一 Run、零回传。另一授权断线重发只开工一次，得到原话题回执 `0b7e7280-77ef-425a-965d-596b2c135930`。执行前撤权为零次开工，回传前撤权为零次送达。内部已写到 v3 时，具名客户测试会话签收了文档 `9576078e-8382-47d2-b590-b07693a10acc` 冻结 v2 的第 3 行「W-17 提交 09:00，首次人工响应 09:12，用时 12 分钟。」这次运行的现场标记为 `field:false`。

Windows 便携版另用 W-17 在实际文件写入和回执发布之间终止宿主。恢复并重送批准后，实际写入、Evidence、原话题回执的计数各为 1。取消后重启再重送，三项新增计数均为 0。[恢复后的桌面](../screenshots/review-write-recovered.png)

合入 main 的剩余验收项是在指定的 MacBook Air 运行同版受托端，取得 `field:true` 的离网记录和本次签收回执，并在 Windows 来源端核对。上面的同机工单仅记录开发回归。
