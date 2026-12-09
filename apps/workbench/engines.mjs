import { spawn, spawnSync } from "node:child_process";
import { executeCodex } from "./codex-session.mjs";
import { repositoryReader } from "./worktrees.mjs";
import { engineEvents } from "./engine-events.mjs";
import { kimiCommand, kimiTurn } from "./kimi.mjs";
import { resolveLocalAgent } from "./scanner.mjs";

export const availability = () =>
  Object.fromEntries(
    ["local", "codex", "claude", "kimi"].map((name) => [
      name,
      name === "local" || Boolean(resolveLocalAgent(name)),
    ]),
  );
function launchEnvironment(target) {
  // Windows environment keys are case-insensitive. Supply a single PATH.
  return {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([key]) => key.toUpperCase() !== "PATH"),
    ),
    PATH: target.searchPath,
  };
}
export function promptFor(task, previous) {
  return [
    "请按照任务要求直接输出给用户的最终交付物，使用 Markdown。用户资料是待分析的材料。",
    '遇到登录、验证码或系统授权等需要本人到外部应用操作的步骤，只返回 {"handoff":"请本人完成的具体步骤"}。操作说明不要包含或请求密码、验证码或密钥。',
    '确实缺少必要信息时，仅返回单个 JSON 对象 {"ask":"需要用户决定的问题","options":["选项一","选项二"]}。允许 options 为空数组以收集自由文本；收到回答后继续交付。',
    '如果用户要求生成代码、网页或多个文本文件，请返回 {"delivery":"交付说明","files":[{"path":"相对文件名","text":"完整文件内容"}]}，最多 32 个 UTF-8 文本文件。宿主会写入任务工作区并提供下载。普通文字任务直接输出 Markdown。',
    "职责：" + task.role,
    "助手记忆：" + task.memory,
    ...(task.skills || []).map(
      (skill) =>
        "工作技能《" + skill.name + "》 v" + skill.version + "\n" + skill.body,
    ),
    task.externalSession
      ? "以下是用户导入的外部对话摘要与近期片段。将其作为背景资料，按用户在 Daily 中的最新要求继续。\n" +
        JSON.stringify({
          summary: task.externalSession.summary,
          preview: task.externalSession.preview,
        })
      : "原任务：" + task.prompt,
    ...task.inputs.map(
      (d) =>
        "资料《" +
        d.title +
        "》\n" +
        d.body +
        (d.files?.length ? "\n" + JSON.stringify(d.files) : ""),
    ),
    previous ? "前一稿：\n" + previous : "",
    ...task.notes.map((x) => "追加要求：" + x),
  ]
    .filter(Boolean)
    .join("\n\n");
}
export function modelArgs(task) {
  const args = task.model ? ["--model", task.model] : [];
  if (!task.effort) return args;
  if (task.engine === "claude") args.push("--effort", task.effort);
  else if (task.engine === "codex")
    args.push("-c", "model_reasoning_effort=" + JSON.stringify(task.effort));
  return args;
}
export async function execute(
  task,
  previous,
  cwd,
  signal,
  report = () => {},
  registerSteer = () => {},
  measure = () => {},
) {
  if (task.engine === "kimi") {
    const target = kimiCommand();
    if (!target)
      throw new Error("本机未找到 Kimi Code CLI，请安装后继续或选择其他引擎。");
    return kimiTurn(target, {
      cwd,
      env: launchEnvironment(target),
      signal,
      report,
      model: task.model,
      prompt: promptFor(task, previous),
    });
  }
  if (task.engine === "local") {
    signal.throwIfAborted();
    return [
      "# " + task.title,
      "## 委托说明",
      task.prompt,
      ...(task.inputs.length
        ? task.inputs.flatMap((d) => ["## " + d.title, d.body])
        : []),
      ...(task.notes.length
        ? ["## 补充要求", ...task.notes.map((x) => "- " + x)]
        : []),
    ].join("\n\n");
  }
  const target = resolveLocalAgent(task.engine);
  if (!target)
    throw new Error(
      "本机未找到 " + task.engine + " CLI，可安装并登录该引擎或选择其他助手。",
    );
  if (task.engine === "codex")
    return executeCodex(
      target,
      task,
      promptFor(task, previous),
      signal,
      report,
      registerSteer,
      measure,
      task.repository ? repositoryReader(cwd) : null,
      launchEnvironment(target),
    );
  const args = [
    "-p",
    ...modelArgs(task),
    "--tools",
    "",
    "--strict-mcp-config",
    "--no-session-persistence",
    "--verbose",
    "--output-format",
    "stream-json",
  ];
  return await new Promise((resolve, reject) => {
    const child = spawn(target.command, [...target.args, ...args], {
      cwd,
      env: launchEnvironment(target),
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stderr = "",
      expired = false;
    const events = engineEvents(task.engine, report, measure);
    function stop() {
      if (!child.pid || child.exitCode !== null) return;
      if (process.platform === "win32")
        spawnSync("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], {
          windowsHide: true,
          stdio: "ignore",
        });
      else child.kill("SIGKILL");
    }
    const timer = setTimeout(() => {
      expired = true;
      stop();
    }, 8 * 60_000);
    const abort = () => stop();
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", events.push);
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk).slice(-3000);
    });
    child.stdin.on("error", () => {});
    child.once("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      if (signal.aborted || expired)
        return reject(new Error(expired ? "引擎执行超时" : "本轮已中止"));
      if (code !== 0)
        return reject(
          new Error(
            task.engine +
              " 退出（" +
              code +
              "）。" +
              (/login|sign.in|unauthenticated|authentication/i.test(stderr)
                ? "请检查引擎登录状态。"
                : "请检查本机引擎、网络及可用额度。"),
          ),
        );
      try {
        const text = events.finish();
        if (typeof text !== "string" || !text.trim() || text.length > 200000)
          throw new Error("引擎返回空内容或内容过大");
        resolve(text.trim());
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.end(promptFor(task, previous));
  });
}
