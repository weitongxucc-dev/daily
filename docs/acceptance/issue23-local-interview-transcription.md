# #23 访谈原件本地转写验收

2026-12-11 在 Windows x64 源码工作台用 Electron 45.3.2 验收。宿主用 Python 3.12、Faster Whisper 1.2.1、CTranslate2 4.9.0、PyAV 19.0.2 和 Systran Faster Whisper small，CPU INT8，语言设为 `zh`。模型文件 SHA-256 为 `3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671`。推理读取本地模型和按 SHA 保存的音频字节。

## 样本与预期语义

使用 [I-01 合成录音](../../apps/workbench/test/fixtures/i01-local-asr.wav)。Windows Microsoft Huihui Desktop 合成普通话，PCM 16 kHz 单声道，总长 20.34 秒。音频 SHA-256 为 `2ba450d63a0ccd63e247f3b8557ffc9f736d98757eefd73fed26f811bc676444`。桌面上传时使用名称「访谈样本.wav」。上传后断言资料尚无转录，随后从资料库点击「本地转写」。合成脚本朗读的原话是「我们要求客服收到工单后，在三十分钟内进行首次人工响应。主管回忆，昨天每条工单的首次人工响应都超过了三十分钟。他没有核对工单日志。」

| 时间段 | 本次模型输出 |
| --- | --- |
| 00:00.000 – 00:09.000 | 我們要求克服收到供單後,在30分鐘內進行首次人工響應。 |
| 00:09.000 – 00:17.000 | 主管回憶,昨天每條供單的首次人工響應都超過了30分鐘。 |
| 00:17.000 – 00:20.000 | 它沒有核對供單日誌。 |

自动回归检查首次人工响应和 30 分钟目标的语义。模型输出繁体，并把「客服」「工单」误识为「克服」「供單」。这里保留实际输出。主管的超时回忆和 30 分钟目标来自访谈。W-17 的 09:00 提交、09:12 首次人工响应来自测试生成的 XLSX「记录」表 B2、C2，单条反例计算为 12 分钟。

## 桌面与宿主结果

- 转写保存到原 docId，资料修订从 1 到 2，保留原件 SHA 和每段起止时间。重试同一请求返回原结果，以新请求提交旧修订返回 409。
- 负责人用该转写和 W-17 定案。点击「定位到录音」实测播放器跳到 9 秒，同一引文持久化了 17 秒的结束位置和未改写的转写原句。点击「定位到单元格」选中 C2 的 09:12，同一行显示 B2 的 09:00。
- 自动化业务审查使用工作台本地审查器。实际语音识别使用 Faster Whisper CPU 推理。本次实测语料为合成普通话。

[资料库分段](../screenshots/issue23-local-transcript.png) · [审查原件定位](../screenshots/issue23-original-anchor.png)

## 复跑

从仓库根目录准备模型目录，保持下载和推理分开。Windows 的 Python 原生依赖需要 x64 Visual C++ 运行库。

```powershell
python -m pip install faster-whisper==1.2.1
python -c "from huggingface_hub import snapshot_download; snapshot_download('Systran/faster-whisper-small', revision='536b0662742c02347bc0e980a01041f333bce120', local_dir='node_modules/issue23-model', allow_patterns=['config.json','model.bin','tokenizer.json','vocabulary.txt'])"
$env:DAILY_WORKBENCH_ASR_MODEL = (Resolve-Path 'node_modules/issue23-model').Path
$env:DAILY_WORKBENCH_ASR_LANGUAGE = 'zh'
node apps/workbench/test/local-asr-ui.mjs
```

在本机验收用 `DAILY_WORKBENCH_ASR_PYTHON` 指向工作树内 `node_modules/issue23-asr/Scripts/python.exe`，模型为工作树内 `node_modules/issue23-model`。本机缺少系统级 `msvcp140.dll`，验收虚拟环境从现有 Microsoft WebView2 使用本地运行库。可用 `DAILY_TEST_ELECTRON` 指定 Electron 可执行文件，`DAILY_TEST_ASR_SHOTS` 指定截图目录。

宿主通过现有的命令协议对上传后的录音执行以下请求。每次操作用新的 `requestId`，同一操作重试沿用原编号。

```json
{
  "op": "doc.transcribe",
  "requestId": "example-unique-request-id",
  "params": {
    "space": "<spaceId>",
    "id": "<audioDocId>",
    "expectedRevision": 1
  }
}
```

可通过 `POST /api/command` 发送该请求。CLI 等效为 `node apps/workbench/cli.mjs cmd doc.transcribe @params.json`，文件包含上例的 `params`。成功返回 `{ id, revision }`，其中 `revision` 为宿主状态版本。使用 `GET /api/state` 读取资料修订、`blob.sha`、`original.sha` 和 `original.entries` 内的 `seconds`、`endSeconds`、`stamp`、`endStamp` 与 `quote`。
