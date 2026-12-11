import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import defaults from "./local-defaults.cjs";

const exec = promisify(execFile);
const runner = fileURLToPath(new URL("./local-asr.py", import.meta.url));

export async function transcribeLocally(folder, sha) {
  const model = defaults.readEnv("ASR_MODEL");
  if (!model || !isAbsolute(model) || !["model.bin", "config.json", "tokenizer.json"].every((name) => existsSync(join(model, name))))
    throw Error("请在宿主配置 DAILY_WORKBENCH_ASR_MODEL，指向完整的 Faster Whisper 本地模型目录");
  if (!/^[a-f0-9]{64}$/.test(sha)) throw Error("录音原件不可用");
  const python = defaults.readEnv("ASR_PYTHON") || (process.platform === "win32" ? "python" : "python3");
  const language = defaults.readEnv("ASR_LANGUAGE") || "auto";
  let result;
  try {
    result = await exec(python, ["-I", "-X", "utf8", runner, model, join(folder, "blobs", sha), language], {
      timeout: 5 * 60 * 1000,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
    });
  } catch (error) {
    if (error.code === "ENOENT" || error.code === 2) throw Error("请为宿主 Python 安装 faster-whisper");
    if (error.code === 3) throw Error("录音超过一小时，请分段后转写");
    if (error.code === 4) throw Error("录音没有可转写的音频");
    if (error.killed) throw Error("本地转写超时或输出过长，请分段后重试");
    throw Error("本地转写失败，请检查录音、模型和 ASR 语言配置");
  }
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw Error("本地转写返回了无效结果");
  }
}
