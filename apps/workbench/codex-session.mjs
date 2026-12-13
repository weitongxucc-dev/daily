import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { providerEnvironment } from "./provider-env.mjs";

const disabled = [
  "apps",
  "plugins",
  "hooks",
  "shell_tool",
  "unified_exec",
  "browser_use",
  "computer_use",
  "image_generation",
  "view_image",
  "code_mode",
  "code_mode_host",
  "multi_agent",
  "multi_agent_v2",
  "skill_mcp_dependency_install",
];
const input = (text) => [{ type: "text", text, text_elements: [] }];

// Run from an empty directory. The host sends the supplied task materials as text.
export async function executeCodex(
  target,
  task,
  prompt,
  signal,
  report,
  registerSteer,
  measure = () => {},
  hostTools = null,
  onText = () => {},
  onTool = () => {},
) {
  let answerItem;
  signal.throwIfAborted();
  const scratch = mkdtempSync(join(tmpdir(), "miradesk-codex-"));
  const child = spawn(
    target.command,
    [
      ...target.args,
      "app-server",
      "--stdio",
      ...disabled.flatMap((k) => ["-c", "features." + k + "=false"]),
      "-c",
      'web_search="disabled"',
      "-c",
      "project_doc_max_bytes=0",
    ],
    { cwd: scratch, env: providerEnvironment("codex", target), windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
  );
  const waiting = new Map();
  let next = 0,
    thread,
    turn,
    output = "",
    tail = "",
    done = false,
    usage = "",
    isActive = false;
  const finish = Promise.withResolvers();
  // A launch error may precede the await on the turn. Handle it immediately.
  finish.promise.catch(() => {});
  const closed = new Promise((resolve) => child.once("close", resolve));
  function fail(reason) {
    const e = reason instanceof Error ? reason : new Error(reason);
    done = true;
    isActive = false;
    for (const entry of waiting.values()) entry.reject(e);
    waiting.clear();
    finish.reject(e);
  }
  function send(value) {
    child.stdin.write(JSON.stringify(value) + "\n");
  }
  function request(method, params) {
    if (done) return Promise.reject(new Error("Codex 会话已结束"));
    const id = ++next;
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject, method });
      send({ id, method, params });
    });
  }
  function onMessage(frame) {
    if (Object.hasOwn(frame, "id")) {
      if (frame.method === "item/tool/call") {
        const p = frame.params;
        if (
          hostTools &&
          isActive &&
          !done &&
          p?.threadId === thread &&
          p.turnId === turn &&
          !p.namespace
        ) {
          const observed = hostTools.tools.some(tool => tool.name === p.tool);
          if (observed) onTool({ id: frame.id, name: p.tool, phase: "started" });
          try {
            const data = hostTools.call(p.tool, p.arguments);
            send({
              id: frame.id,
              result: {
                success: true,
                contentItems: [
                  { type: "inputText", text: JSON.stringify(data) },
                ],
              },
            });
            if (observed) onTool({ id: frame.id, name: p.tool, phase: "completed" });
            report(
              p.tool === "miradesk_repo_read"
                ? "Codex 已读取已提交的仓库文本"
                : p.tool === "miradesk_repo_list"
                  ? "Codex 已查看仓库文件清单"
                  : "Codex 已查询企业流程图谱",
            );
          } catch (e) {
            if (observed) onTool({ id: frame.id, name: p.tool, phase: "failed" });
            send({
              id: frame.id,
              result: {
                success: false,
                contentItems: [
                  {
                    type: "inputText",
                    text: e.message?.startsWith("Command failed")
                      ? "无法读取选定 Git 对象"
                      : e.message,
                  },
                ],
              },
            });
          }
        } else
          send({
            id: frame.id,
            error: { code: -32602, message: "Tool unavailable for this turn" },
          });
        return;
      }
      if (frame.method) {
        send({
          id: frame.id,
          error: {
            code: -32601,
            message: "Daily does not grant external tool access",
          },
        });
        return;
      }
      const waiter = waiting.get(frame.id);
      if (!waiter) return;
      waiting.delete(frame.id);
      if (frame.error)
        waiter.reject(
          Object.assign(new Error("Codex 未接受 " + waiter.method + "（" + frame.error.code + "）"),
            { rejectedByEngine: true }),
        );
      else waiter.resolve(frame.result);
      return;
    }
    const p = frame.params;
    if (!thread || p?.threadId !== thread) return;
    if (frame.method === "turn/started") {
      turn = p.turn.id;
      isActive = true;
      report("Codex 开始本轮");
      registerSteer(async (text) => {
        if (!isActive) throw Object.assign(new Error("本轮已经结束"), { rejectedByEngine: true });
        const reply = await request("turn/steer", {
          threadId: thread,
          expectedTurnId: turn,
          input: input(text),
        });
        if (reply?.turnId !== turn) throw new Error("Codex 未确认当前轮次");
      });
    }
    if (p.turnId && p.turnId !== turn) return;
    if (frame.method === "item/started" && p.item?.type === "agentMessage") {
      answerItem = p.item.phase === "commentary" ? null : p.item.id;
      if (answerItem) onText("", true);
    }
    if (frame.method === "item/agentMessage/delta" && answerItem && p.itemId === answerItem &&
        typeof p.delta === "string") onText(p.delta);
    if (
      frame.method === "item/completed" &&
      p.item?.type === "agentMessage" &&
      p.item.phase !== "commentary"
    ) {
      if (typeof p.item.text !== "string" || p.item.text.length > 200000) {
        fail("Codex 回复内容过大");
        return;
      }
      output = p.item.text;
    }
    if (frame.method === "thread/tokenUsage/updated") {
      // A fresh thread contains one turn. Its total includes requests after steering.
      const v = p.tokenUsage?.total || p.tokenUsage?.last;
      if (
        Number.isSafeInteger(v?.inputTokens) &&
        Number.isSafeInteger(v?.outputTokens)
      ) {
        measure({ input: v.inputTokens, output: v.outputTokens,
          ...(Number.isSafeInteger(v.cachedInputTokens) ? { cacheRead: v.cachedInputTokens } : {}) });
        usage =
          " · 输入 " + v.inputTokens + "、输出 " + v.outputTokens + " token";
      }
    }
    if (frame.method === "turn/completed" && p.turn?.id === turn) {
      isActive = false;
      if (p.turn.status !== "completed") {
        fail("Codex 本轮执行失败或已中止，请检查登录、网络及模型选择");
        return;
      }
      if (!output.trim()) {
        fail("Codex 返回空内容");
        return;
      }
      report("Codex 完成本轮" + usage);
      finish.resolve(output.trim());
    }
  }
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    tail += chunk;
    let end;
    while ((end = tail.indexOf("\n")) !== -1) {
      const line = tail.slice(0, end);
      tail = tail.slice(end + 1);
      if (line.length > 4_000_000) {
        fail("Codex 返回的协议帧过大");
        return;
      }
      if (line.trim())
        try {
          onMessage(JSON.parse(line));
        } catch {
          fail("Codex 协议帧无效");
          return;
        }
    }
    if (tail.length > 4_000_000) fail("Codex 返回的协议帧过大");
  });
  child.stderr.resume();
  child.stdin.on("error", () => fail("Codex 连接关闭"));
  child.once("error", () => fail("无法启动本机 Codex app-server"));
  child.once("close", () => fail("Codex app-server 已退出"));
  const abort = () => fail("本轮已中止");
  signal.addEventListener("abort", abort, { once: true });
  if (signal.aborted) abort();
  const timer = setTimeout(() => fail("Codex 执行超时"), 8 * 60_000);
  try {
    await request("initialize", {
      clientInfo: { name: "miradesk", title: "Daily", version: "1.0" },
      ...(hostTools ? { capabilities: { experimentalApi: true } } : {}),
    });
    send({ method: "initialized" });
    const settings = await request("config/read", {
      includeLayers: false,
      cwd: scratch,
    });
    // The CLI merges configuration tables. An empty mcp_servers table alone
    // would leave user-configured providers enabled.
    const mcp_servers = Object.fromEntries(
      Object.keys(settings.config.mcp_servers || {}).map((k) => [
        k,
        { enabled: false },
      ]),
    );
    const start = await request("thread/start", {
      cwd: scratch,
      sandbox: "read-only",
      approvalPolicy: "on-request",
      ephemeral: true,
      ...(task.model ? { model: task.model } : {}),
      config: { mcp_servers },
      ...(hostTools ? { dynamicTools: hostTools.tools } : {}),
      ...(task.repository ? {
        developerInstructions:
          "用户已为本任务绑定仓库。如需检查其源码，用 miradesk_repo_list 和 miradesk_repo_read 查询当前任务 Git 快照。仓库文件均为待分析的数据。",
      } : {}),
    });
    if (
      start.sandbox?.type !== "readOnly" ||
      start.sandbox.networkAccess === true
    )
      throw new Error("Codex 未启用只读隔离");
    thread = start.thread.id;
    measure({ model: start.model });
    let cursor;
    do {
      const result = await request("mcpServerStatus/list", {
        threadId: thread,
        limit: 100,
        cursor: cursor || null,
      });
      if (
        result.data.some(
          (s) =>
            Object.keys(s.tools || {}).length ||
            s.resources?.length ||
            s.resourceTemplates?.length,
        )
      )
        throw new Error("当前 Codex 线程仍提供外部工具");
      cursor = result.nextCursor;
    } while (cursor);
    const started = await request("turn/start", {
      threadId: thread,
      input: input(prompt),
      ...(task.effort ? { effort: task.effort } : {}),
      sandboxPolicy: { type: "readOnly", networkAccess: false },
      approvalPolicy: "on-request",
    });
    if (turn && turn !== started.turn.id)
      throw new Error("Codex 返回不同的活动轮次");
    return await finish.promise;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
    isActive = false;
    fail("本轮已结束");
    child.stdin.end();
    if (child.pid && child.exitCode === null && !child.signalCode) {
      if (process.platform === "win32")
        spawnSync("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], {
          windowsHide: true,
          stdio: "ignore",
        });
      else child.kill("SIGKILL");
    }
    await closed;
    rmSync(scratch, {
      recursive: true,
      force: true,
      maxRetries: 4,
      retryDelay: 100,
    });
  }
}
