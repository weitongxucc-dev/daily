export function mcpUrl(value) {
  const url = new URL(value);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    !["https:", "http:"].includes(url.protocol) ||
    (!loopback && url.protocol !== "https:") ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error(
      "请输入 HTTPS MCP 地址，回环服务也可使用 HTTP。地址中不能含凭据或查询参数。",
    );
  return url.href;
}
const version = "2025-06-18";
function allowed(tool) {
  return (
    typeof tool?.name === "string" &&
    tool.annotations?.readOnlyHint === true &&
    tool.annotations?.destructiveHint !== true
  );
}
async function readFrame(res, id) {
  const type = res.headers.get("content-type") || "",
    sse = type.startsWith("text/event-stream");
  if (!sse && !type.includes("application/json"))
    throw Error("MCP 响应类型无效");
  const reader = res.body.getReader(),
    decoder = new TextDecoder();
  let buffer = "",
    received = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (value) {
        received += value.length;
        if (received > 2_000_000) throw Error("MCP 返回过大");
        buffer += decoder.decode(value, { stream: true });
      }
      if (sse) {
        let m;
        while ((m = /\r?\n\r?\n/.exec(buffer))) {
          const block = buffer.slice(0, m.index);
          buffer = buffer.slice(m.index + m[0].length);
          const data = block
            .split(/\r?\n/)
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5).trimStart())
            .join("\n");
          if (!data) continue;
          const frame = JSON.parse(data);
          if (frame.id === id && frame.jsonrpc === "2.0") return frame;
        }
      }
      if (done) {
        buffer += decoder.decode();
        break;
      }
    }
    if (!sse) {
      const frame = JSON.parse(buffer);
      if (frame.id === id && frame.jsonrpc === "2.0") return frame;
    }
    throw Error("MCP 响应缺少请求编号");
  } finally {
    await reader.cancel().catch(() => {});
  }
}
export async function useConnector(connector, action, p = {}, options = {}) {
  const timeout = AbortSignal.timeout(20000);
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout,
    headers = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    };
  let seq = 0;
  async function rpc(method, params = {}, notification = false) {
    options.check?.();
    const id = ++seq;
    const res = await fetch(connector.url, {
      method: "POST",
      headers,
      redirect: "error",
      signal,
      body: JSON.stringify({
        jsonrpc: "2.0",
        method,
        params,
        ...(notification ? {} : { id }),
      }),
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw Error("MCP 服务返回 HTTP " + res.status);
    }
    if (method === "initialize" && res.headers.has("mcp-session-id"))
      headers["Mcp-Session-Id"] = res.headers.get("mcp-session-id");
    if (notification) {
      await res.body?.cancel();
      return;
    }
    const frame = await readFrame(res, id);
    if (frame.error)
      throw Error("MCP 请求失败：" + String(frame.error.message).slice(0, 200));
    return frame.result;
  }
  try {
    const hi = await rpc("initialize", {
      protocolVersion: version,
      clientInfo: { name: "Daily", version: "0.3.0" },
      capabilities: {},
    });
    if (
      !["2025-06-18", "2025-03-26", "2025-11-25"].includes(
        hi.protocolVersion,
      ) ||
      !hi.capabilities?.tools
    )
      throw Error("服务未协商可用的工具协议");
    headers["MCP-Protocol-Version"] = hi.protocolVersion;
    await rpc("notifications/initialized", {}, true);
    const tools = [];
    let cursor;
    const cursors = new Set();
    do {
      const list = await rpc("tools/list", cursor ? { cursor } : {});
      tools.push(
        ...list.tools
          .filter(allowed)
          .map((t) => ({
            name: t.name,
            description: String(t.description || "").slice(0, 1000),
            inputSchema: t.inputSchema,
          })),
      );
      cursor = list.nextCursor;
      if (cursor && (cursors.has(cursor) || cursors.size >= 12))
        throw Error("工具目录分页超限");
      cursors.add(cursor);
    } while (cursor);
    if (action === "list") return tools;
    if (
      action !== "call" ||
      !tools.some((t) => t.name === p.tool) ||
      !p.args ||
      typeof p.args !== "object" ||
      Array.isArray(p.args)
    )
      throw Error("请选择目录内标注为只读的工具并填写 JSON 参数");
    const result = await rpc("tools/call", { name: p.tool, arguments: p.args });
    if (result.isError) throw Error("远端工具报告执行失败");
    return (result.content || [])
      .filter((c) => c.type === "text")
      .map((c) => c.text)
      .join("\n")
      .slice(0, 100000);
  } finally {
    if (headers["Mcp-Session-Id"])
      await fetch(connector.url, {
        method: "DELETE",
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(1800),
      })
        .then((r) => r.body?.cancel())
        .catch(() => {});
  }
}
