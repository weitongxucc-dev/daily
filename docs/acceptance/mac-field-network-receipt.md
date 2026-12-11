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

两端启动时都用 `--integrated`。Windows 的 `apps/workbench/test/field-signoff-pipeline.mjs` 提供 `prepareFieldDelivery(host)`。它负责生成、定稿和交付同一份 v2，并将内部资料继续编辑到 v3。Mac 通过测试绑定的 HTTPS 读取本次具名客户配对码，使用 Daily 客户专用会话打开实际交付页，并引用正文中含 09:00 和 09:12 的行签收。Windows 从发布记录核对回执的成员、文档 ID、稿次、原文行、阅读和签收时间。

现场模式输出两个设备的平台和源码指纹，以及委派和签收记录的可对照 ID。测试过程中的配对码、会话 cookie、绑定文件和设备证书不入 Git。若用 `DAILY_FIELD_ALLOW_LOOPBACK=1` 在同一台机器跑开发自检，输出会标记 `field:false`。
