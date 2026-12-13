import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { toolCatalog } from "./public/tool-catalog.js";
import { recordProfileChange } from "./public/assistant-profile.js";

export function manageTool(space, op, p) {
  if (op === "tool.installPack" && p.pack === "documents") {
    const installed = (space.toolbox ??= {});
    for (const tool of toolCatalog) installed[tool.id] ??= { assistants: [] };
    return p.pack;
  }
  const tool = toolCatalog.find((t) => t.id === p.tool);
  if (!tool) throw Error("工具不在目录内");
  const installed = (space.toolbox ??= {});
  if (op === "tool.install") {
    installed[tool.id] ??= { assistants: [] };
    return tool.id;
  }
  const entry = installed[tool.id];
  if (!entry) throw Error("先安装此工具");
  if (op === "tool.remove") {
    for (const a of space.assistants.filter((a) => entry.assistants.includes(a.id)))
      recordProfileChange(a, ["解绑资料工具 · " + tool.name], p);
    delete installed[tool.id];
  }
  else if (op === "tool.assign") {
    const a = space.assistants.find((a) => a.id === p.assistant);
    if (!a || typeof p.enabled !== "boolean")
      throw Error("助手或启用状态无效");
    if (entry.assistants.includes(a.id) === p.enabled) return tool.id;
    recordProfileChange(a, [(p.enabled ? "绑定" : "解绑") + "资料工具 · " + tool.name], p);
    entry.assistants = entry.assistants.filter((id) => id !== p.assistant);
    if (p.enabled) entry.assistants.push(p.assistant);
  } else throw Error("未知工具操作");
  return tool.id;
}
export function taskTools(space, assistantId) {
  return toolCatalog
    .filter((t) => space.toolbox?.[t.id]?.assistants.includes(assistantId))
    .map((t) => t.id);
}
export async function invokeTool(id, text, signal) {
  const tool = toolCatalog.find((t) => t.id === id);
  if (!tool || typeof text !== "string" || text.length > 100000)
    throw Error("工具或输入长度无效");
  signal?.throwIfAborted();
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL("./mcp-worker.mjs", import.meta.url)), id],
    {
      stdio: ["pipe", "pipe", "ignore"],
      windowsHide: true,
      // This bundled worker only reads its JSON-RPC input and uses Node built-ins.
      env: { ELECTRON_RUN_AS_NODE: "1" },
    },
  );
  const lines = createInterface({ input: child.stdout }),
    stream = lines[Symbol.asyncIterator]();
  const stop = () => child.kill();
  signal?.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(stop, 6000);
  child.on("error", () => lines.close());
  child.stdin.on("error", () => {});
  let seq = 0;
  function send(payload) {
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...payload }) + "\n");
  }
  async function request(method, params = {}) {
    const id = ++seq;
    send({ id, method, params });
    const row = await stream.next();
    if (row.done) throw Error("工具服务已退出");
    const data = JSON.parse(row.value);
    if (data.id !== id || data.error)
      throw Error(data.error?.message || "工具响应编号不一致");
    return data.result;
  }
  try {
    const hello = await request("initialize", {
      protocolVersion: "2025-06-18",
      clientInfo: { name: "Daily", version: "0.3.0" },
      capabilities: {},
    });
    if (hello.protocolVersion !== "2025-06-18")
      throw Error("不兼容的 MCP 版本");
    send({ method: "notifications/initialized" });
    const list = await request("tools/list");
    if (!list.tools.some((t) => t.name === tool.method))
      throw Error("工具未注册");
    const result = await request("tools/call", {
      name: tool.method,
      arguments: { text },
    });
    signal?.throwIfAborted();
    if (result.isError || result.content?.[0]?.type !== "text")
      throw Error("工具未产生文本结果");
    return result.content[0].text;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
    lines.close();
    child.stdin.end();
    stop();
  }
}
export async function augmentTask(task, signal, runTool = (_, invoke) => invoke()) {
  if (!task.tools?.length || !task.inputs.length) return;
  const text = task.inputs
    .map((d) => d.body)
    .join("\n\n")
    .slice(0, 100000);
  for (const id of task.tools) {
    const tool = toolCatalog.find((t) => t.id === id);
    if (!tool) throw Error("任务引用了不可用的工具");
    const body = await runTool(tool, () => invokeTool(id, text, signal));
    task.inputs.push({ title: tool.name + " · MCP", body });
  }
}
export function toolResultSummary(tool, text) {
  let value;
  try { value = JSON.parse(text); }
  catch { return; }
  if (tool === "markdown-outline" && Array.isArray(value?.headings)) return "返回 " + value.headings.length + " 个标题";
  if (tool === "text-metrics" && Number.isSafeInteger(value?.lines)) return "统计 " + value.lines + " 行文本";
  if (tool === "table-preview" && Number.isSafeInteger(value?.rowCount)) return "返回 " + value.rowCount + " 行的表格摘要";
}
