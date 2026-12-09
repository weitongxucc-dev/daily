import defaults from "./local-defaults.cjs";
import { spawn, spawnSync } from "node:child_process";
import { statSync } from "node:fs";
import { join, delimiter, basename, isAbsolute } from "node:path";

function file(path) {
  return statSync(path, { throwIfNoEntry: false })?.isFile();
}
export function kimiCommand(env = process.env) {
  const fromScript = (entry) => ({
    command: process.execPath,
    args: [entry, "acp"],
  });
  const explicit = defaults.readEnv("KIMI_BIN", env);
  if (explicit) {
    if (!isAbsolute(explicit) || !file(explicit)) return null;
    if (/\.m?js$/i.test(explicit)) return fromScript(explicit);
    if (process.platform === "win32" && !/\.exe$/i.test(explicit)) return null;
    return { command: explicit, args: ["acp"] };
  }
  for (const raw of (env.PATH || "").split(delimiter)) {
    const dir = raw.replace(/^"|"$/g, "");
    if (!isAbsolute(dir)) continue;
    const binary = join(
      dir,
      process.platform === "win32" ? "kimi.exe" : "kimi",
    );
    if (file(binary)) return { command: binary, args: ["acp"] };
    if (process.platform === "win32") {
      const modules =
        basename(dir) === ".bin" ? join(dir, "..") : join(dir, "node_modules");
      const entry = join(
        modules,
        "@moonshot-ai",
        "kimi-code",
        "dist",
        "main.mjs",
      );
      if (file(entry)) return fromScript(entry);
    }
  }
  if (process.platform === "win32" && env.LOCALAPPDATA) {
    const managed = join(
      env.LOCALAPPDATA,
      "MiraDesk",
      "engines",
      "kimi-2.9.1",
      "node_modules",
      "@moonshot-ai",
      "kimi-code",
      "dist",
      "main.mjs",
    );
    if (file(managed)) return fromScript(managed);
  }
  return null;
}

// Drive one ACP turn. The client implements no filesystem or terminal operation.
// Claim the delegated surfaces so Kimi cannot fall back to its local shell.
export function kimiTurn(
  target,
  { cwd, prompt, model, signal, report = () => {}, env = process.env },
) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(target.command, target.args, {
      cwd,
      env,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let sessionId,
      stage,
      requestId = 0,
      buffer = "",
      output = "",
      done = false,
      seenChunk = false;
    const timer = setTimeout(
      () => finish(new Error("Kimi 执行超时")),
      8 * 60_000,
    );
    function send(data) {
      if (!child.stdin.destroyed)
        child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...data }) + "\n");
    }
    function request(method, params) {
      stage = method;
      send({ id: ++requestId, method, params });
    }
    function abort() {
      if (sessionId) send({ method: "session/cancel", params: { sessionId } });
      finish(new Error("本轮已中止"));
    }
    function finish(error) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      child.stdin.end();
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        if (process.platform === "win32") {
          spawnSync("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], {
            windowsHide: true,
            stdio: "ignore",
          });
        } else child.kill("SIGKILL");
      }
      if (error) reject(error);
      else resolve(output.trim());
    }
    function promptTurn() {
      request("session/prompt", {
        sessionId,
        prompt: [{ type: "text", text: prompt }],
      });
    }
    function setModel() {
      if (model) request("session/set_model", { sessionId, modelId: model });
      else promptTurn();
    }
    function accept(frame) {
      if (frame?.jsonrpc !== "2.0") throw new Error("Kimi ACP 帧无效");
      if (frame.method) {
        if (
          frame.method === "session/request_permission" &&
          frame.id !== undefined
        ) {
          send({ id: frame.id, result: { outcome: { outcome: "cancelled" } } });
          report("Kimi 工具权限请求已拒绝");
          return;
        }
        if (frame.id !== undefined) {
          send({
            id: frame.id,
            error: { code: -32601, message: "Client operation unavailable" },
          });
          return;
        }
        if (
          frame.method !== "session/update" ||
          frame.params?.sessionId !== sessionId ||
          stage !== "session/prompt"
        )
          return;
        const update = frame.params.update;
        if (
          update?.sessionUpdate === "agent_message_chunk" &&
          update.content?.type === "text" &&
          typeof update.content.text === "string"
        ) {
          output += update.content.text;
          if (output.length > 200000)
            throw new Error("Kimi 交付超过 200,000 字");
          if (!seenChunk) {
            seenChunk = true;
            report("Kimi 开始生成回复");
          }
        }
        return;
      }
      if (frame.id !== requestId) return;
      if (frame.error) {
        if (frame.error.code === -32000)
          throw new Error(
            "Kimi 需要登录或配置可用模型。请在本机 Kimi CLI 完成配置后继续。",
          );
        if (stage === "session/set_model")
          throw new Error(
            "Kimi 未接受所选模型，请核对本机 Kimi 配置中的模型别名。",
          );
        throw new Error(
          "Kimi ACP " +
            stage +
            " 失败（" +
            Number(frame.error.code) +
            "），请检查引擎设置和可用额度。",
        );
      }
      const result = frame.result;
      switch (stage) {
        case "initialize":
          if (result?.protocolVersion !== 1)
            throw new Error("Kimi ACP 协议版本不兼容");
          report("Kimi ACP 已连接");
          request("session/new", { cwd, mcpServers: [] });
          break;
        case "session/new": {
          if (typeof result?.sessionId !== "string" || !result.sessionId)
            throw new Error("Kimi 未返回会话编号");
          sessionId = result.sessionId;
          report("Kimi 已建立会话");
          const modes = result.modes;
          if (modes?.currentModeId === "default") setModel();
          else if (modes?.availableModes?.some((m) => m.id === "default"))
            request("session/set_mode", { sessionId, modeId: "default" });
          else
            throw new Error(
              "当前 Kimi CLI 未提供手动审批模式，请升级 Kimi Code CLI。",
            );
          break;
        }
        case "session/set_mode":
          setModel();
          break;
        case "session/set_model":
          promptTurn();
          break;
        case "session/prompt":
          if (result?.stopReason !== "end_turn" || !output.trim())
            throw new Error("Kimi 未返回完整交付，请查看本轮进度后重试。");
          report("Kimi 完成本轮");
          finish();
          break;
      }
    }
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      if (done) return;
      try {
        buffer += chunk;
        let end;
        while (!done && (end = buffer.indexOf("\n")) !== -1) {
          if (end > 2_000_000) throw new Error("Kimi ACP 帧过大");
          const line = buffer.slice(0, end).trim();
          buffer = buffer.slice(end + 1);
          if (line) accept(JSON.parse(line));
        }
        if (buffer.length > 2_000_000) throw new Error("Kimi ACP 帧过大");
      } catch (e) {
        finish(
          e instanceof SyntaxError ? new Error("Kimi ACP 响应格式无效") : e,
        );
      }
    });
    child.stderr.resume();
    child.stdin.on("error", () => {
      if (!done) finish(new Error("Kimi ACP 通道已关闭"));
    });
    child.once("error", () => finish(new Error("无法启动本机 Kimi Code CLI")));
    child.once("close", () => {
      if (!done)
        finish(
          new Error("Kimi 在完成本轮前退出，请检查本机 CLI 是否支持 acp。"),
        );
    });
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) {
      abort();
      return;
    }
    request("initialize", {
      protocolVersion: 1,
      clientInfo: { name: "Daily", version: "1" },
      clientCapabilities: {
        fs: { readTextFile: true, writeTextFile: true },
        terminal: true,
      },
    });
  });
}
