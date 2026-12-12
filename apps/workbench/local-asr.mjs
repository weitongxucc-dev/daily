import { execFile } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { basename, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import defaults from "./local-defaults.cjs";

const exec = promisify(execFile);
const runner = fileURLToPath(new URL("./local-asr.py", import.meta.url));
const settingsPath = folder => join(folder, "local-asr.json");
const systemPython = process.platform === "win32" ? "python" : "python3";
const fallback = () => ({
  model: defaults.readEnv("ASR_MODEL") || "",
  python: defaults.readEnv("ASR_PYTHON") || systemPython,
  language: defaults.readEnv("ASR_LANGUAGE") || "auto",
});

function readSettings(folder) {
  try {
    const settings = JSON.parse(readFileSync(settingsPath(folder), "utf8"));
    if (![settings.model, settings.python, settings.language].every(v => typeof v === "string")) throw Error();
    return settings;
  } catch (error) {
    if (error.code === "ENOENT") return fallback();
    throw Error("转写设置已损坏，请从桌面重新选择本地模型");
  }
}

async function run(settings, file, signal) {
  const { model, python, language } = settings;
  if (!model || !isAbsolute(model) || !["model.bin", "config.json", "tokenizer.json"].every((name) => existsSync(join(model, name))))
    throw Error("请选择完整的 Faster Whisper 本地模型目录，需包含 model.bin、config.json 和 tokenizer.json");
  const env = { HF_HUB_OFFLINE: "1", HF_HUB_DISABLE_TELEMETRY: "1" };
  for (const key of ["PATH", "SystemRoot", "WINDIR", "USERPROFILE", "HOME", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP", "TMPDIR", "LANG"])
    if (process.env[key] !== undefined) env[key] = process.env[key];
  try {
    const result = await exec(python, ["-I", "-X", "utf8", runner, model, file, language], {
      timeout: 5 * 60 * 1000,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
      signal,
      env,
    });
    return JSON.parse(result.stdout);
  } catch (error) {
    if (signal?.aborted) throw Error("已取消本地转写，原录音未变更");
    if (error.code === "ENOENT" || error.code === 2) throw Error("未找到可用的 Python 或 Faster Whisper 依赖，请选择已安装相关依赖的 Python 解释器");
    if (error.code === 3) throw Error("录音超过一小时，请分段后转写");
    if (error.code === 4) throw Error("录音没有可转写的音频");
    if (error.killed) throw Error("本地转写超时或输出过长，请分段后重试");
    throw Error("本地转写失败，请检查录音、模型和语言设置");
  }
}

export async function transcribeLocally(folder, sha, signal) {
  if (!/^[a-f0-9]{64}$/.test(sha)) throw Error("录音原件不可用");
  return run(readSettings(folder), join(folder, "blobs", sha), signal);
}

// Only the native picker can supply paths. No renderer or HTTP command accepts
// an executable path, and the local settings never enter space snapshots.
export function desktopTranscription(folder, pick) {
  let draft, checking;
  const labels = () => ({ model: basename(draft.model), python: basename(draft.python), language: draft.language });
  return async function configure(action, value) {
    if (action === "cancel") {
      checking?.abort();
      return {};
    }
    if (action === "read") {
      try { draft = readSettings(folder); }
      catch { draft = fallback(); }
      return labels();
    }
    if (!draft) throw Error("请重新打开转写设置");
    if (action === "model" || action === "python") {
      const path = await pick(action);
      if (!path) return labels();
      if (!isAbsolute(path) || /^[/\\]{2}/.test(path)) throw Error("请选择本机目录或文件");
      if (action === "python" && !/^python(?:3(?:\.\d+)?)?(?:\.exe)?$/i.test(basename(path)))
        throw Error("请选择可信的 Python 解释器");
      draft = { ...draft, [action]: path };
      return labels();
    }
    if (action !== "save" || !["zh", "auto", "en"].includes(value)) throw Error("转写设置无效");
    const original = draft;
    const settings = { ...draft, language: value };
    if (checking) throw Error("正在检查模型，请稍候");
    const controller = new AbortController();
    checking = controller;
    try {
      const check = await run(settings, "--check", controller.signal);
      if (controller.signal.aborted || check.ready !== true || draft !== original) throw Error("设置已变化，请重新检查");
    } finally { checking = null; }
    const dest = settingsPath(folder), temp = dest + "." + randomUUID() + ".tmp";
    writeFileSync(temp, JSON.stringify(settings), { mode: 0o600 });
    renameSync(temp, dest);
    draft = settings;
    return labels();
  };
}
