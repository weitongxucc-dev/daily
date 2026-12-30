---
id: 016-m4-stage8-audio-asr-sidecar
type: backend
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix apps/host test"
---
# 施工单：里程碑 4 阶段 8 · macOS 双轨采音侧车、本机离线 ASR 产品化与 015 备注收口

## 1. 目标与立项快照
- **基线提交**：`main @ 5baa963`（已完成阶段 1–7 `009–015` 核心后端底座、CLI 适配器、MCP 自动注入、SSE 与守护进程，`112/112` 通过）
- **关联产品规格**：[F1–F4 快捷会议、双轨原音 ASR 与行动转办](../../product/specs/F1-F4-quick-meeting-and-asr.md) · [ADR-005 §2.1/§2.6/§2.7](../../decisions/005-v1-core-tech-architecture.md) · [P0-6 实验报告](../../../experiments/p0-6-meeting-asr/REPORT.md) · [015 归档施工单](../archive/015-m4-stage7-cli-harness-mcp-sse.md)
- **要解决的问题**：在不触碰 UI 的前提下，把 `P0-6` 已验证的 macOS 双轨采音预检（`ScreenCaptureKit`）与本机离线语音识别（`whisper-cli` + `MLX Qwen3-ASR / SenseVoice`）正式产品化进 `apps/host/`，补齐 4 层语音策略与会议分段转写编排，同时关闭阶段 7 质检留下的 3 条非阻塞备注。

## 2. 防造轮子调研闸门
- 直接复用本机 `P0-6` 已实证的 `experiments/p0-6-meeting-asr/{Probe.swift,asr.mjs,mlx_asr.py}` 方案、系统原生 `ScreenCaptureKit` / `AVFoundation` / `CoreAudio`、`whisper-cli` 与 `mlx_audio`；**零自研 ASR 模型、零新增外部 npm 依赖**。

## 3. OpenDesign 视觉契约
- 纯后端 `apps/host/` 采音侧车、离线 ASR 与仅回环接口，不涉及任何前端 UI 改动。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `apps/host/`（每个源码与测试文件 ≤ 300 行，零新增外部 npm 依赖）。
- **绝对禁区**：`AGENTS.md`、`DESIGN.md`、`docs/`、`packages/`、`scripts/`、`prototype/`、`experiments/`、`apps/desktop/`、根 `package.json`；**严禁** `git commit` / `git push`；**严禁**在 `npm test` 中下载模型、访问外网或依赖实体麦克风。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [x] **`[安全]` 零路径/stderr 泄漏与零 `shell: true`**：所有外部命令（探针、采音侧车、ASR）一律 `shell: false`；临时 WAV 落 `os.tmpdir()` 且权限 `0o600`，无论成败必在 `finally` 中删除；接口与报错严禁暴露本机绝对路径、原始 `stderr` 或堆栈。
- [x] **`[隐私]` 涉密纯离线硬隔离与权限诚实**：`--probe` 严禁请求系统权限或开启流；`offlineOnly=true` 时拒绝非离线引擎并强制 `HF_HUB_OFFLINE=1`、`TRANSFORMERS_OFFLINE=1`、`HF_HUB_DISABLE_TELEMETRY=1`（支持 macOS `/usr/bin/sandbox-exec` 断网沙箱）。
- [x] **`[后端]` 孤儿进程清零、音频零损坏与零空 `catch {}`**：采音侧车异常断开自动标会议 `paused` 并把未完转写置 `pending_review`；停止/暂停/守护关闭按 `SIGTERM → SIGKILL`（含 `ESRCH` 早退）清理子进程；ASR 失败绝不损坏已落盘原音。

## 6. 验收清单与分级证据
1. **阶段 7 QA 备注收口（`src/daemon.ts`、`src/service/growth.ts`、`tests/sse-daemon.test.ts`）**：
   - 损坏/截断 `host.lock` JSON 抛出纯中文 `HostError('HOST_LOCK_CORRUPT', ..., 409)`（无原始解析堆栈/路径），并补齐陈旧 PID 恢复与损坏锁文件自动化测试。
   - `reviewGrowth` 在 `decision === 'approve'` 命中敏感词并置 `sanitization_status='blocked'` 时发 `notify(db, { type: 'home.updated', projectId })` 并补测试。
2. **4 层语音策略（`src/audio/policy.ts`、`src/routes/audio.ts`）**：
   - 支持 `global` / `project` 作用域（`captureEnabled`、`liveAsrEnabled`、`offlineOnly`、`asrEngine: 'whisper' | 'qwen3_asr' | 'sensevoice'`），遵循收紧不可放宽铁律。
   - `GET /audio/policy` 与 `PUT /audio/policy`（仅回环）；清晰区分 `captureEnabled=false`（阻断采音）、`liveAsrEnabled=false`（照常落盘原音置 `pending` 不跑 ASR）、`offlineOnly=true`（拒非离线引擎并锁离线环境）。
3. **macOS 双轨预检与采音侧车（`src/audio/Probe.swift`、`src/audio/probe.ts`、`src/audio/capture.ts`）**：
   - 产品化只读 `Probe.swift` 与可注入二进制路径的 `probeAudio()` + `GET /audio/preflight`（无权限/无设备/缺二进制诚实回退，零路径与 `stderr` 泄漏）。
   - `CaptureManager` 管理可注入双轨侧车子进程（`shell: false`），接收 `mic`/`system` 分段音频并经 `saveSegment()` 做 SHA-256 校验落盘，异常断流置 `paused` 与 `pending_review`，停止/关机 `SIGTERM → SIGKILL` 零孤儿。
4. **本机离线 ASR 管线与会议转写编排（`src/audio/asr.ts`、`src/audio/mlx_asr.py`、`src/audio/transcribe.ts`、`src/routes/audio.ts`、`src/routes/meetings.ts`、`src/server.ts`、`scripts/live-asr-smoke.mjs`）**：
   - 产品化 `whisper-cli` 与 `MLX`（`qwen3_asr` / `sensevoice`）执行器（`shell: false`、可注入路径、离线环境变量、可选断网沙箱、有界 `stderr` 中文报错）。
   - `GET /audio/models` 返回只读就绪元数据（`ready | missing`、`sizeBytes`，零绝对路径）。
   - `transcribeSegment()` / `POST /meetings/:id/transcribe`：验 SHA-256、`os.tmpdir()` `0o600` 临时 WAV（`finally` 必删）、按策略跑离线 ASR、写入带 `segmentId/startMs/endMs` 的逐字稿（`mic` → `我`，`system` → `对方`）、更新 `transcription_state`（`done` / `failed`，不损坏原音）并广播 SSE `meeting.utterance`。
   - 提供显式 `DAILY_LIVE_ASR_SMOKE=1` 才运行的 `apps/host/scripts/live-asr-smoke.mjs`（不进 `npm test`）。
5. **四路径闭环测试（`tests/audio-asr.test.ts` + `tests/sse-daemon.test.ts`）**：
   - 预检解析与诚实回退；双轨模拟侧车落盘/SHA-256/断流/零孤儿回收；`whisper` 与 `qwen3_asr` 模拟子进程、`0o600` 临时 WAV 必删、策略收紧、`mic/system` 映射、`done/failed` 保全原音、SSE `meeting.utterance` 推送。
   - 补齐 `015` 3 条备注测试；原有 112 项测试保持全绿。
- [x] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [x] Tab 2（Claude）跨家族只读质检通过且零写入

## 7. 验证命令与实测结果
- 工作树提交：`37eff2df456a3d7856b470a88be846a4392fee30`（22 文件，全部位于 `apps/host/`，零外部 npm 依赖，最大单文件 `tests/audio-asr.test.ts` 274 行）
- 合并提交：`d70ce769d2d4bb7ec731f36327f99b22bee9c5c7`（`main`）
- `node scripts/check-governance.mjs` → `exit 0`（`Governance check PASSED`）
- `npm --prefix apps/host test` → `exit 0`（`135 pass / 0 fail / 0 skipped`，`23520.190583ms`）
- `swiftc -typecheck`（`Probe.swift` / `Capture.swift`）→ `exit 0`（含 1 条 macOS 27 deprecation warning）
- Tab 2（Claude）独立只读 5 维质检：`PASS WITH NOTES`（`ctx_18fcbbc739d3` / `msg_4d747505bdad`，零写入 `22` 项不变；无 `BLOCK` / `RETURN`）。
- 阶段 7（`015`）全部 3 条非阻塞备注已关闭。本轮结转至后续集成阶段的非阻塞备注：(1) 策略中止时把 `pending` 片段标成 `failed` 而非保留 `pending`；(2) `offlineOnly` 字段已存储但运行时未分枝（离线环境变量与沙箱始终强制开启，无绕过风险）；(3) 嵌套 `utterance` 校验失败在侧车启动后才返回 `503`；(4) `Capture.swift` 不主动申请系统权限（需由桌面壳在授权流引导）。未验收边界：真机麦克风、`ScreenCaptureKit` 实采、未部署预授权 `.build/probe` 与 `.build/capture`、真实 `whisper-cli / MLX` 推理与 `sandbox-exec` 实测、以及纯后端 worktree 无 UI 首启旅程。
