# P0-6 双轨预检、中文转写与会中追问实验

## 给主理人的 3 句话

本机双轨预检通过，已用同一段合成普通话实跑两种离线识别器，尚未做双人通话采集。Whisper 速度占优，Qwen 多认对一个人名，两者都没准确写出报销单号。建议先用 ScreenCaptureKit 接双轨、Whisper 做增量基线，保留原音校对单号和人名，真人复测后再定默认引擎。

## AI 间技术交接块

工作树 `weitongxucc-dev/003-exp-p0-6-meeting-asr`，实查 HEAD `ae31cb75e37f732ea7519e63c818530aa26e8f86`。macOS 27.2.1 arm64，Swift 6.4.4，Node 22.23.2。仅改 `experiments/p0-6-meeting-asr/`。实验复用系统权限检查、FFmpeg、Node 内置 SQLite、whisper.cpp 与 mlx_audio，无新增 npm 依赖。所有测试数据均为合成或结构化样例。

### 1. 原生预检

`npm run probe` 编译并执行 `.build/probe --probe`。测试内也会重新编译、调用探针。最终编译输出和预检 JSON 如下，exit 0，编译器无诊断。

```text
> build
> mkdir -p .build && /usr/bin/swiftc -target arm64-apple-macosx15.0 -parse-as-library Probe.swift -o .build/probe

{"mic":{"configured":true,"deviceAvailable":true,"permission":"authorized","recording":false},"system":{"configured":true,"deviceAvailable":true,"permission":"authorized","recording":false}}
```

麦克风检查 AVFoundation 授权与默认设备连接，系统音检查屏幕捕获预授权、活动显示器与默认音频输出。系统预检为 false 时只报 `notGranted`，无法细分从未请求与明确拒绝。仅配置 `capturesAudio` 和 `captureMicrophone`，不申请权限、不启动 SCStream。未观测到拒绝授权或设备缺失，未测真实双轨帧、同步、回声、说话人分离或长时稳定性。

### 2. 分段原音和恢复

`meeting.mjs` 接受 16 kHz 单声道有符号 16 位小端 PCM。按轨每 480000 字节切一次，保留尾段。FFmpeg 封装 WAV，同目录独占创建临时文件、刷盘、rename 后才向 WAL 数据库发布含 SHA-256 的 AudioSegment。读取按 meetingId 限定，转写前复核摘要。测试 2 对每轨 31 秒样本校验 [0,15000)、[15000,30000)、[30000,31000) 三段的时间和逐字节解码，合计 6 段。造出两份残片、关闭重开后索引与原音一致，篡改已提交文件会阻断识别。模拟的是崩溃残留，未做断电实验。rename 后、索引写入前崩溃可留下未索引的孤立 WAV，正式版需补对账。

### 3. 真实离线中文识别

下载阶段仅取公开的 `mlx-community/Qwen3-ASR-0.6B-4bit` 版本 `313d850181767edf09f00a9c289becca70e58cd0` 的配置、词表和权重，9 个文件，exit 0，位于忽略目录 `.models/qwen3-asr/`。Whisper 直接用环境变量指向原有文件。合成用 macOS Tingting，语速 185，无热词和提示词。未用 Qwen TTS，未下载 SenseVoice 权重，后者仅核对本机模块签名、模型选择和远程路径拒绝，未实测推理。

从仓库根目录执行，环境变量中路径按本机配置。缺少本地权重时识别报错，不会联网补齐。仅跑 Whisper 可省略两个 MLX 变量和 benchmark 的两个引擎参数。

```sh
export DAILY_WHISPER_MODEL='/Volumes/Dujiangyan-VM/AI视频日记/models/whisper/ggml-small.bin'
export DAILY_MLX_PYTHON='/Volumes/Dujiangyan-VM/AI视频日记/model-runtime/bin/python'
export DAILY_QWEN_ASR_MODEL="$PWD/experiments/p0-6-meeting-asr/.models/qwen3-asr"
export DAILY_OFFLINE_ONLY=1
npm --prefix experiments/p0-6-meeting-asr run benchmark -- whisper qwen3_asr
```

实跑等价命令为实验目录内 `npm run benchmark -- whisper qwen3_asr`，exit 0。输入原文为“陈浩和李敏复核报销单，编号 BX-0681。跨部门报销需要加签，今天再拿三笔退单跑一遍，明早反馈结果。”同一落盘 WAV 长 12.1645 秒，SHA-256 为 `5e93707f76290c9e2c40e61ed2ce2e72999339b856c406a8a655ed13c06d9213`。

| 引擎 | 用时 ms | RTF | 最大 RSS 字节 | 权重字节 | 精确命中 | offlineOnly |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| whisper-cli 1.9.1 small | 2032.602041 | 0.167093 | 834060288 | 487601967 | 3/5 陈浩、加签、退单 | true |
| MLX Qwen3-ASR 0.6B 4bit | 8123.366500 | 0.667793 | 886865920 | 708236945 | 4/5 陈浩、李敏、加签、退单 | true |

- Whisper 原文为“陈浩和黎敏复合报销单。编号:bx0681、跨部门报销需要加签。今天再拿三笔退单跑一遍。明早反馈结果。”
- Qwen 原文为“陈浩和李敏复合报销单，编号BX零六八幺，跨部门报销需要加签。今天再拿三笔退单跑一遍，明早反馈结果。”
- 精确子串匹配区分大小写和连字符，`BX-0681` 两者均未命中，“复核”也都误写。样本只有一条，未估算总体字错率。RTF 为单次新进程墙钟时间除以音频长度，含模型加载，排除合成、转码和落盘。RSS 取 macOS `/usr/bin/time -l` 的 maximum resident set size，不能代表所有 GPU 分配或整机峰值。权重只计 bin 或 safetensors。
- 仅准本地绝对路径和固定引擎，离线开关默认 1，其他值直接拒绝。识别进程通过 `sandbox-exec` 禁用 network*，并设置 HF_HUB_OFFLINE、TRANSFORMERS_OFFLINE。测试 3 验证同配置下套接字绑定被拒绝，子进程 exit 1 并报 `PermissionError: [Errno 1] Operation not permitted`。未做全机抓包。SenseVoice 入口为配置 `DAILY_SENSEVOICE_MODEL` 后运行 `npm run benchmark -- sensevoice`。
- 两者单段 RTF 均小于 1，15 秒分段仍会引入等待，两个轨道串行时 Qwen 的处理时间可能积压。应另测常驻模型与短语音窗，并将识别队列放在录音线程外。当前为同步分段实验，未测流式首字或双轨并发。

### 4. 中断与按段重试

测试 4 在 125000 ms 注入中断，末句“我同意先……”写为 pending_review，语义回调零次，无法转办或进入纪要，人工补全后只留一条。中断标记由采集端传入。单段失败后状态为 done、failed，关闭重开后复核第二段摘要并仅重试该段，结果为两条原话，第一段不再调用识别器。每段只绑定一条实验发言，时间和说话人来自输入，未验证多句切分。

### 5. 双时间与重开差异

测试 5 将“我今天下班前核对字段，拿三笔退单跑一遍，明早给大家看结果。”绑定到 58000 ms，按样例人工确认陈浩、执行日期 2026-12-26、反馈日期 2026-12-27。拒绝相对日期和无效日期，不推算具体下班时刻。SQLite 主键为 (meetingId, utteranceId, actionIndex)，重复确认、改分类再改回仍返回同一 taskId，不同行动序号可独立建映射。“三笔”改为“五笔”后，重开仍保留 confirmedSnapshot 和原音锚点，diff 为 true。仅验证映射和确认快照，未接正式看板或自动日期抽取。

### 6. 会中追问

测试 6 使用只读 SQLite 连接，挂载时绑定项目，查询前拒绝 B 或 draft，SQL 同时限制项目与 confirmed。四条样例中仅返回 A 的两条已确认记录，读前读后数据库摘要一致。样例显式给定整点起算的同步周期，缺少起算依据时跳过。10:08 与批次时刻不一致时只提问，重复事件不再发卡。一次实测输出如下。

```json
{"question":"记录显示每 10 分钟批同步，请确认 10:08 是送达时间还是打开时间？","evidenceRef":"IT/00:42","utteranceId":"U","startMs":8300,"latencyMs":0.030583000000206084}
```

计时从结构化时间和主题输入至本地查询及卡片构造，未含 ASR、自然语言理解、UI 展示或真实图谱接入。该数值只反映一次小样本查询。正式接入需要宿主绑定可信授权上下文。

### 7. 否定句与落盘失败

测试 7 使用结构化语义适配器样例，验证原句证据一致性与立场枚举，无文本规则推断。前三句“我不同意这个方案”“还没有同意”“大家决定不实施”均为 dispute，第三句另存 negative_decision 与原话。“我们按费用承担部门走吧，先查下制度”为 open_question，唯一进入共识草稿的是正向对照。外部传来的分类字段不能覆盖立场约束。样例提供立场，未验证真实语言模型能否正确给出立场。

通过生成异常和 SQLite 触发器 RAISE(ABORT,'disk full') 分别模拟生成失败与写失败。两次均无成功回执、纪要表无记录，重开后原音摘要与逐字稿保持一致。单独重试后读回“原话纪要”，才返回“会议已保存”。未真实耗尽磁盘。

## 门禁输出

`node scripts/check-governance.mjs` exit 0。

```text
Governance check PASSED (AGENTS.md <= 120, docs/README.md <= 80, docs/architecture.md <= 100, links, consistency & safety OK).
```

`npm --prefix experiments/p0-6-meeting-asr test` 注入 DAILY_WHISPER_MODEL 后 exit 0，未注入时仅运行 9 项，无真实 Whisper 入库测试。上方已列构建和探针、追问输出。Node 提示 SQLite 为实验 API。

```text
✔ 1 • native preflight reports two independent tracks without recording (196.640042ms)
✔ 2 • two tracks, 15s boundaries, SHA-256, crash residue and damaged audio (458.14175ms)
✔ 3 • offline-only policy rejects remote inputs and enforces native network denial (50.6155ms)
✔ 3 • real local Mandarin speech passes through Whisper into a durable utterance (2954.052417ms)
✔ 4 • interrupted speech is quarantined before semantics and completed in place (46.219625ms)
✔ 4 • a failed segment alone can be retried by ID after reopening (230.948333ms)
✔ 5 • 00:58 confirmation survives reclassification, retries, edits and reopening (46.1265ms)
✔ 6 • read-only scoped query, one anchored follow-up and no repeats (2.320625ms)
✔ 7 • structured evidence keeps dissent, negative decisions and proposals out of consensus (183.306125ms)
✔ 7 • generation and SQLite write failures block receipt, standalone minutes retry preserves evidence (43.629916ms)
ℹ tests 10
ℹ suites 0
ℹ pass 10
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 4266.818958
```

`git status --short` 显示 `?? experiments/`，`git diff --stat` 无输出，均 exit 0。新增文件均未暂存。用 `git status --short --untracked-files=all` 展开核对，音频、数据库、权重与构建产物均未列入。未提交或推送。主控宿主复验及 Tab 2 跨家族裁决待完成。

## 人工复测清单（未执行）

1. 在获得双方同意后，用具备实际 SCStream 输出回调的宿主分别拒绝、恢复屏幕录制和麦克风权限，拔插设备，确认仅有真实帧时才显示相应轨正在采集。
2. 双人线上通话至少两分钟，分别独说、重叠说、静音、切蓝牙，检查双轨原音、串音、丢帧、同步漂移、15 秒边界和 00:58 回放。
3. 用真人口音核对单号、人名、否定句、双日期和 02:05 半句，实测首字、整句、追问端到端延迟及双轨内存，检查同一冲突只出一卡。
4. 断开采集并重启，核对原音、单段重试、纪要失败恢复、改派后快照和跨项目隔离，再决定默认引擎。
