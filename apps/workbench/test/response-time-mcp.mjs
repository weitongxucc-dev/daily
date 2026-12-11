import { createServer } from "node:http";
import { once } from "node:events";

export async function startResponseTimeTool() {
  const calls = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { id, method, params } = JSON.parse(Buffer.concat(chunks));
    const reply = (result) => res.writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ jsonrpc: "2.0", id, result }));
    if (method === "initialize") return reply({ protocolVersion: "2025-06-18", capabilities: { tools: {} },
      serverInfo: { name: "response-time", version: "1" } });
    if (method === "notifications/initialized") return res.writeHead(202).end();
    if (method === "tools/list") return reply({ tools: [{ name: "response_time", description: "核算当天首次响应耗时",
      annotations: { readOnlyHint: true }, inputSchema: { type: "object", required: ["ticket", "start", "end"],
        properties: { ticket: { type: "string" }, start: { type: "string" }, end: { type: "string" } } } }] });
    if (method !== "tools/call" || params.name !== "response_time") return res.writeHead(400).end();
    calls.push(params);
    const { ticket, start, end } = params.arguments;
    const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
    return reply({ content: [{ type: "text", text: ticket + " 首次响应 " + (minutes(end) - minutes(start)) + " 分钟" }] });
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  return { url: "http://127.0.0.1:" + server.address().port + "/mcp", calls,
    close: () => new Promise((resolve) => server.close(resolve)) };
}
