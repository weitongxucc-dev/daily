---
id: 003-exp-p0-6-meeting-asr
type: infra-tool
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix experiments/p0-6-meeting-asr test"
---
# 施工单：P0-6 高标准双轨采音、本机实时 ASR 与会中副驾驶前置实验

## 1. 目标与立项快照
- **基线提交**：`main @ d3f0b47`
- **关联产品规格**：[F1-F4-quick-meeting-and-asr.md](../../product/specs/F1-F4-quick-meeting-and-asr.md) · [ADR-005](../../decisions/005-v1-core-tech-architecture.md) · [data-and-api.md](../../data-and-api.md)
- **要解决的问题**：在物理隔离的实验目录 `experiments/p0-6-meeting-asr/` 验证 Apple Silicon macOS（实机 `arm64 / macOS 27.2.1`）高标准快捷会议底座：**免虚拟声卡双轨采音（系统音 + 麦克风）+ 15s 分段原子落盘 + 本机离线中文实时/增量 ASR 选型基准 + 只读挂载已确认图谱的会中低打扰副驾驶延迟与防误判验证**，产出 `REPORT.md` 作为里程碑 4 正式实现的技术依据。

## 2. 防造轮子调研闸门
- **双轨采音现成方案调研**：
  - macOS 15+ 原生 `ScreenCaptureKit`（`SCStreamConfiguration.capturesAudio = true` 与 `captureMicrophone = true`）已原生支持**免 BlackHole / Loopback 虚拟声卡**的双轨音频采集（参考开源 `jftuga/mac-audio-recorder`、`connerkward/macos-screen-recorder` 与 Electron 宿主拉起轻量 Swift CLI 侧车经管道传输 PCM 的成熟架构）。
  - 本机已就绪 `/usr/bin/swift` 与 `/opt/homebrew/bin/ffmpeg`。**严禁自研虚拟声卡内核驱动**。
- **本机离线中文实时 ASR 现成方案与实机盘点**：
  - **本机已就绪工具与模型（无需从零安装，严禁复制/提交权重入仓）**：
    - `whisper.cpp 1.9.1` 全家桶（Homebrew）：`/opt/homebrew/bin/whisper-cli`、`whisper-stream`、`whisper-server`、`whisper-vad-speech-segments`、`parakeet-cli`、`parakeet-quantize`；
    - 既有 Whisper 权重：`/Volumes/Dujiangyan-VM/AI视频日记/models/whisper/ggml-small.bin`（`465 MB`）与 `/Volumes/Dujiangyan-VM/声迹/infra/local-whisper-models/small.pt`（`483 MB`）；
    - 既有 `mlx_audio` Python 3.11 运行时：`/Volumes/Dujiangyan-VM/AI视频日记/model-runtime`（已内置 `qwen3_asr`、`qwen3_forced_aligner`、`sensevoice`、`parakeet`、`fun_asr_nano`、`fireredasr2`、`whisper` 等模型实现代码）；
    - 既有 Qwen3 语音权重：`/Volumes/Dujiangyan-VM/AI视频日记/models/qwen3-tts-12hz-0.6b-base-8bit`（`1.2 GB`，注意这是 **TTS 合成模型**，当前盘上暂未缓存 `Qwen3-ASR` 识别权重；可直接用于合成逼真的 `BX-0681` 中文多说话人测试音频）。
  - **主理人已明确授权（2026-12-29）**：`P0-6` 可选下载一份轻量 `Qwen3-ASR` MLX 权重到被忽略的本机缓存目录（如 `~/.cache/huggingface/hub` 或 `experiments/p0-6-meeting-asr/.models/`），用于与 `whisper-cli + ggml-small.bin` 真刀真枪同台 PK；**严禁**将模型权重提交进 Git 仓库。
  - 调研主流 Apple Silicon 开源方案对比：
    - `Qwen3-ASR`（MLX Metal GPU）：原生中文与方言/中英混说理解优秀，RTF 约 `0.06`（内存约 `1–2 GB`）；
    - `sherpa-onnx`（SenseVoice / Paraformer / Zipformer）：流式低延迟中文友好，RTF `< 0.05`（内存 `100 MB–1 GB`）；
    - `WhisperKit`（CoreML ANE）：原生 Swift 包集成成熟，多语言泛化稳；
    - `Parakeet`（CoreML ANE）：吞吐极快，但原生偏欧语，中文依赖社区微调模型（如 `Parakeet-CTC-0.6B` Mandarin 端口）。
  - 实验默认开箱即用 **`whisper-cli` + `ggml-small.bin`**（经环境变量配置路径，零入仓复制）跑通**真实离线中文 ASR 基准**，并预留 **`mlx_audio`（`qwen3_asr` / `sensevoice`）适配器钩子**，一旦 `Qwen3-ASR` 权重就位即可一键同台对比。
- **为何必须自建实验薄封装？**
  - 现有开源 CLI 不包含 Daily 专属的会议数据与安全约束：权限/设备缺失显式区分轨状态绝不伪装录音、15s `AudioSegment` 原子写盘与 `sha256` 校验、中断半句标 `pending_review` 隔离、单段转写失败保留原音重试、双时间承诺（`00:58`）幂等映射 `MeetingTaskLink`、以及会中副驾驶严格只读挂载当前 `projectId` 的 `confirmed` 图谱并拦截 `draft`/跨客户数据。

## 3. OpenDesign 视觉契约
- 本单为纯采音/ASR/副驾驶底座前置实验，不涉及任何前端页面或 UI 改动。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `experiments/p0-6-meeting-asr/` 目录内的 Swift 双轨采音探针源码、Node/TS 分段落盘与 ASR 评测调度、会中副驾驶只读冲突检测试验、自动化测试、局部 `.gitignore`（必须忽略 `*.wav`、`*.caf`、`*.pcm`、`*.m4a`、`*.bin`、`*.gguf`、`*.onnx`、`models/` 等音频与模型权重）与 `experiments/p0-6-meeting-asr/REPORT.md`。
- **绝对禁区**：`AGENTS.md`、`DESIGN.md`、`README.md`、`docs/`、`packages/`、`scripts/`、`prototype/`、`experiments/p0-1-dual-agent/`、根目录 `package.json`、`tsconfig.workspace.json`；**严禁**执行 `git commit`、`git push` 或将大体积音频/模型权重纳入 Git 跟踪。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [x] **`[AI]` 严禁手写正则分类否定句与待核实提议**：面对「我不同意这个方案」「还没有同意」「大家决定不实施」「我们按费用承担部门走吧，先查下制度」等活样本，必须通过结构化语义接口契约判定分类，严禁正则硬匹配放行进共识。
- [x] **`[后端]` 严禁吞错丢失原音与转写**：禁止空 `catch {}`；模拟写盘或纪要生成失败时，必须阻断“已保存”回执、保留已落盘 `AudioSegment` 与 `Utterance`，并支持单独重试。
- [x] **`[后端]` 严禁伪装录音与越权读图谱**：权限被拒或某路音轨缺失必须如实回报 `mic` / `system` 轨独立状态；会中副驾驶只读挂载当前 `projectId` 的 `confirmed` 事实，严禁跨客户读取或读取未确认 `draft` 事实。

## 6. 验收清单与分级证据
### 6.1 P0-6 核心验收项（须在 `experiments/p0-6-meeting-asr/REPORT.md` 逐条附真实输出）
1. **Swift `ScreenCaptureKit` 双轨探针编译与状态探测**：在当前 macOS 上编译轻量 Swift CLI 探针（含 macOS 15+ 双轨 `capturesAudio` + `captureMicrophone` 配置），无权限时准确回报缺屏幕录制/麦克风权限，绝不崩溃或伪装采音中。
2. **15s `AudioSegment` 原子落盘与校验**：采用临时文件 + 原子 rename 写入分段音频元数据（`segmentId / meetingId / track / startMs / endMs / sha256 / transcriptionState`），验证崩溃残片不影响已落盘段。
3. **本机离线中文 ASR 实测基准表**：优先用本机已有 **`whisper-cli` + `ggml-small.bin`**（路径通过环境变量注入，严禁复制权重入仓）跑通真实离线中文识别；可选用本机 `qwen3-tts-12hz-0.6b-base-8bit` 或 `ffmpeg`/脱敏音频生成 `BX-0681` 中文测试语料，并预留 `mlx_audio`（`qwen3_asr` / `sensevoice`）适配器钩子（未下载/未授权 `Qwen3-ASR` 权重时如实标注待对比边界，不造假）。记录 RTF、字错率/关键术语命中（`BX-0681`、陈浩、李敏、加签）、峰值 RSS 内存、模型体积与涉密纯离线模式开关校验。
4. **中断半句 `pending_review` 与单段重试**：验证 `"我同意先……"` 中断态强制标为 `pending_review` 禁入共识/行动提取；模拟某一段 ASR 失败后原音段仍完好且可按 `segmentId` 单独重试。
5. **双时间承诺幂等转办**：验证 `00:58`（「今天下班前核对字段，拿三笔退单跑一遍，明早给大家看结果」）同时固化两个绝对日期，并校验 `(meetingId, utteranceId, actionIndex)` 唯一键幂等防重单，以及修改原话后保留确认快照并产出差异提示。
6. **会中副驾驶只读挂载与延迟实测**：构造当前项目 `confirmed` 图谱 vs 未确认 `draft` vs 客户 B 图谱，验证仅 `confirmed` 被读取（其余硬拦截），实测口头与图谱口径冲突检测延迟与低打扰单卡输出。
7. **否定句对抗与写盘失败阻断**：覆盖三条否定反例与写纪要失败阻断回执，汇总成 `REPORT.md`（明确给出 macOS v1.0 推荐双轨方案、离线 ASR 引擎取舍及真机麦克风+线上会议人工复测清单）。

### 6.2 通用交付门禁
- [x] 四路径闭环测试覆盖：正常完成 / 反向核对 / 异常恢复 / 修改重开
- [x] 宿主机硬门禁（`verify_commands`）全部 `exit 0`（由主控在宿主机实跑）
- [x] 跨家族只读质检（Tab 2 Claude）裁决 `PASS WITH NOTES`（`ctx_b16f8e4c4f98`）且 `git status --short --untracked-files=all` 确认零写入
- [x] 严格区分「无头自动化/管线实测」与「真机双人线上会议人工录音复测」边界

## 7. 验证命令与实测结果
- **分支与合并**：`weitongxucc-dev/003-exp-p0-6-meeting-asr @ 75879c5`（10 个新增文件，零音频/权重入仓），已合入 `main`。
- **实验报告**：[REPORT.md](../../../experiments/p0-6-meeting-asr/REPORT.md)
- **宿主机硬门禁（均 `exit 0`）**：
  - `node scripts/check-governance.mjs` → `Governance check PASSED`
  - `DAILY_WHISPER_MODEL=/Volumes/Dujiangyan-VM/AI视频日记/models/whisper/ggml-small.bin npm --prefix experiments/p0-6-meeting-asr test` → **`10 pass / 0 fail / 0 skipped`**（耗时 `5243.12ms`）
  - Swift 编译：`/usr/bin/swiftc -target arm64-apple-macosx15.0 -parse-as-library Probe.swift -o .build/probe` 零诊断，`mic`/`system` 预检均为 `authorized` 且 `recording: false`。
  - **离线中文 ASR 实测（`12.1645s` `Tingting` 合成普通话，`sandbox-exec` 禁用网络）**：
    - `whisper-cli 1.9.1 small`：`2032.60ms` / `RTF 0.167` / RSS `834 MB` / 权重 `488 MB` / 精确命中 `3/5`
    - `MLX Qwen3-ASR 0.6B 4bit`（缓存于忽略目录 `.models/qwen3-asr/`）：`8123.37ms` / `RTF 0.668` / RSS `887 MB` / 权重 `708 MB` / 精确命中 `4/5`（两者均漏掉精确单号 `BX-0681`，必须保留原音复核）。
- **Tab 2（Claude）跨家族只读质检**：`dispatchId=ctx_b16f8e4c4f98`（`msg_c868d7ad614a`），零写入核验 `10/10`，5 维裁决：`工程实现=PASS WITH NOTES / 功能完整性=PASS WITH NOTES / 与PRD一致性=PASS / 产品设计合理性=PASS / 用户体验=PASS / 总裁决=PASS WITH NOTES`。
- **非阻断备注登记（责任人：里程碑 4 正式会议模块施工单）**：
  1. `asr.mjs:40` 实验 CLI 将子进程 `stderr` 拼入报错，正式 UI 须转为纯中文人话提示；
  2. `meeting.mjs:52-58` `rename` 后入库前崩溃的孤儿 WAV 窗口须在正式版补启动对账；
  3. **未验收边界**：真实语义模型立场判断、ASR/NLU/UI 端到端追问延迟、以及双人线上通话采音/串音/蓝牙切换人工复测（见 `REPORT.md` 末尾清单）。
