import { readFileSync } from "node:fs";
import { callGraphTool, graphTools } from "./enterprise-graph.mjs";
import { createInterface } from "node:readline";
import { toolCatalog } from "./public/tool-catalog.js";

const tool = toolCatalog.find((t) => t.id === process.argv[2]);
const graph = process.argv[2] === "enterprise-graph"
  ? JSON.parse(readFileSync(process.argv[3], "utf8"))
  : null;
if (!tool && !graph) throw Error("未知内置工具");
function compute(text) {
  const lines = text.split(/\r?\n/);
  if (tool.method === "measure_text")
    return {
      lines: lines.length,
      paragraphs: text.trim() ? text.trim().split(/\n\s*\n/).length : 0,
      characters: [...text].length,
      han: (text.match(/\p{Script=Han}/gu) || []).length,
    };
  if (tool.method === "summarize_tsv") {
    const [header, ...rows] = lines.filter((l) => l.trim());
    return {
      columns: (header || "").split("\t").slice(0, 60),
      rowCount: rows.length,
      sample: rows.slice(0, 5).map((l) =>
        l
          .split("\t")
          .slice(0, 60)
          .map((c) => c.slice(0, 300)),
      ),
    };
  }
  const headings = [];
  let fence = "";
  lines.forEach((l, i) => {
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(l);
    if (f) {
      if (!fence) fence = f[1];
      else if (f[1][0] === fence[0] && f[1].length >= fence.length) fence = "";
      return;
    }
    const h = /^ {0,3}(#{1,6})\s+(.+)/.exec(l);
    if (!fence && h && headings.length < 200)
      headings.push({
        line: i + 1,
        level: h[1].length,
        title: h[2].slice(0, 240),
      });
  });
  return { headings };
}
let initialized = false,
  ready = false;
function rpc(method, params) {
  if (method === "initialize") {
    initialized = true;
    return {
      protocolVersion: "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: tool?.id || "daily-enterprise-graph", version: "1.0.0" },
    };
  }
  if (method === "notifications/initialized") {
    ready = initialized;
    return;
  }
  if (method === "ping") return {};
  if (!ready) throw Error("尚未完成 MCP 握手");
  if (graph && method === "tools/list") return { tools: graphTools };
  if (graph && method === "tools/call")
    return {
      content: [{
        type: "text",
        text: JSON.stringify(callGraphTool(graph, params?.name, params?.arguments)),
      }],
    };
  if (method === "tools/list")
    return {
      tools: [
        {
          name: tool.method,
          description: tool.description,
          inputSchema: {
            type: "object",
            properties: { text: { type: "string" } },
            required: ["text"],
            additionalProperties: false,
          },
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
      ],
    };
  if (method === "tools/call") {
    if (
      params?.name !== tool.method ||
      typeof params.arguments?.text !== "string" ||
      params.arguments.text.length > 100000
    )
      throw Error("需要 100000 字以内的文本");
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(compute(params.arguments.text), null, 2),
        },
      ],
    };
  }
  throw Error("不支持的 MCP 方法");
}
for await (const line of createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
})) {
  let msg;
  try {
    msg = JSON.parse(line);
    if (msg.jsonrpc !== "2.0") throw Error("无效协议");
    const result = rpc(msg.method, msg.params);
    if (msg.id != null)
      console.log(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
  } catch (e) {
    if (msg?.id != null)
      console.log(
        JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          error: { code: -32602, message: e.message },
        }),
      );
  }
}
