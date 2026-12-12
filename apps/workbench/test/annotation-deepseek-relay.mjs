import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { annotationPrompt } from "../annotations.mjs";

const endpoint = "https://api.deepseek.com/chat/completions";
const allowedModels = new Set(["deepseek-flash", "deepseek-v4-pro"]);
const tokenCount = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null;

// The desktop talks to this run-specific loopback route through its engine adapters.
// It can send each exact, synthetic request at most once. Only this process holds the key.
export async function annotationDeepSeekRelay({ key, assignments, request = fetch }) {
  assert.ok(typeof key === "string" && key.trim(), "真实模式需先注入 DAILY_LIVE_DEEPSEEK_KEY");
  const approved = new Map();
  for (const assignment of assignments) {
    assert.ok(allowedModels.has(assignment.model), "仅可用 deepseek-flash 或 deepseek-v4-pro");
    const identity = assignment.engine + "\n" + annotationPrompt(assignment.input);
    assert.ok(!approved.has(identity));
    approved.set(identity, assignment);
  }
  const route = "/" + randomUUID();
  const receipts = [];
  const send = (res, status, body) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };
  const server = createServer(async (req, res) => {
    if (req.url !== route || req.method !== "POST") return send(res, 404, {});
    let packet;
    try {
      let body = "";
      for await (const chunk of req.setEncoding("utf8")) {
        body += chunk;
        if (body.length > 16000) return send(res, 413, {});
      }
      packet = JSON.parse(body);
    } catch { return send(res, 400, {}); }
    const identity = packet?.engine + "\n" + packet?.prompt;
    const assignment = approved.get(identity);
    if (!assignment || packet.requestedModel !== assignment.model) return send(res, 403, {});
    approved.delete(identity);
    const { engine, model } = assignment;
    const receipt = { engine, requestModel: model, reportedModel: null, inputTokens: null, outputTokens: null, http: null };
    receipts.push(receipt);
    try {
      const upstream = await request(endpoint, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(65000),
        headers: { authorization: "Bearer " + key, "content-type": "application/json" },
        body: JSON.stringify({
          model, max_tokens: 1400, thinking: { type: "disabled" },
          response_format: { type: "json_object" },
          messages: [{ role: "user", content: annotationPrompt(assignment.input) }],
        }),
      });
      receipt.http = upstream.status;
      if (!upstream.ok) {
        await upstream.body?.cancel();
        return send(res, 502, {});
      }
      const { model: reported, usage, choices } = await upstream.json();
      const content = choices?.[0]?.message?.content;
      if (typeof reported === "string" && /^deepseek[\w.-]{0,70}$/i.test(reported) && !reported.includes(key))
        receipt.reportedModel = reported;
      receipt.inputTokens = tokenCount(usage?.prompt_tokens);
      receipt.outputTokens = tokenCount(usage?.completion_tokens);
      if (typeof content !== "string" || !content.trim() || content.length > 12000 || content.includes(key))
        return send(res, 502, {});
      send(res, 200, { content, ...receipt });
    } catch {
      // Error bodies, network diagnostics, authorization headers and prompts stay out of receipts.
      send(res, 502, {});
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    url: "http://127.0.0.1:" + server.address().port + route,
    receipts,
    async close() { await new Promise((resolve) => server.close(resolve)); },
  };
}
