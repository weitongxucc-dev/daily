import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { edits, first, privateLine, second } from "./annotation-provider-fixture.mjs";

export const model = "deepseek-flash";
export const pathA = "甲组/课前/科学的春天.md";
export const pathB = "乙组/课堂/科学的春天.md";
export const writeTag = "写作步骤 W-春观察";
export const researchTag = "研究步骤 R-春观察";
export const summaryText = "交付说明：两个小组的春天观察稿。";
export const original = "# 科学的春天\n\n" + [first, second, privateLine, "> 观察比猜测可靠。",
  "| 季节 | 观察 |\n| :--- | ---: |\n| 春天 | 嫩叶 |"].join("\n\n");
export const other = "# 科学的春天\n\n甲组独有的课前原文。";
export const writeNote = "这是虚构作文的文字润色，作者已明确给定下列两句新文案，不作事实核查。分别提议把「嫩芽长高了。」改为「嫩芽从泥土里探出了头。」、把「晴天写下观察。」改为「下午记下观察。」。需要两项独立的修改。";
export const researchNote = "核对数据依据。没有提供逐日测量记录，请返回 needs_confirmation，说明缺少的依据，保留原句。";
export const withheld = "未授权的第三条意见，不能进入请求。";
export const delivery = { delivery: summaryText, primaryFile: pathB,
  files: [{ path: pathA, text: other }, { path: pathB, text: original }] };

function reply(prompt) {
  if (prompt.startsWith("你只负责这一条文档批注。")) {
    const { note, quote } = JSON.parse(prompt.split("\n").at(-1));
    if (prompt.includes(withheld)) return;
    if (note === writeNote && quote === first)
      return ["write-annotation", JSON.stringify({ status: "changed", reason: "增强观察描写。", changes: edits })];
    if (note === researchNote && quote === second)
      return ["research-annotation", JSON.stringify({ status: "needs_confirmation", reason: "缺少逐日测量记录。", changes: [] })];
    return;
  }
  if (prompt.includes("原任务：" + writeTag))
    return ["write", "写作助手已组织春天观察的成稿。嫩芽长高了，晴天记录下观察细节，文章强调记录。"];
  if (prompt.includes("原任务：" + researchTag))
    return ["research", "研究助手已核对春天观察。当前没有逐日测量记录，增长数值仍待核实。建议继续保留原始观察。"];
  if (prompt.includes("原任务：按各份交稿汇总") && prompt.includes(pathB))
    return ["summary", JSON.stringify(delivery)];
}

export async function openDocumentSseFixture(extraReply) {
  const calls = [];
  const server = createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/v1/chat/completions" ||
        req.headers.authorization !== "Bearer document-sse-fixture-only") {
      res.writeHead(403).end();
      return;
    }
    let text = "";
    try {
      for await (const chunk of req) {
        text += chunk;
        if (text.length > 100000) return res.writeHead(413).end();
      }
      const body = JSON.parse(text);
      const match = typeof body.messages?.[0]?.content === "string" && (reply(body.messages[0].content) || extraReply?.(body.messages[0].content));
      const receipt = { phase: match?.[0] || "unexpected", model: body.model, streamed: body.stream === true };
      calls.push(receipt);
      if (!match || body.model !== model || (["write", "research"].includes(match[0]) && body.stream !== true))
        return res.writeHead(422).end();
      if (!receipt.streamed) {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ model, choices: [{ message: { content: match[1] } }],
          usage: { prompt_tokens: 91, completion_tokens: 31 } }));
      }
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache" });
      const frame = (delta, finish_reason = null) => ({ id: "synthetic", model,
        choices: [{ index: 0, delta, finish_reason }] });
      const emit = (value) => res.write("data: " + JSON.stringify(value) + "\n\n");
      const content = match[1], step = Math.ceil(content.length / 4);
      emit(frame({ role: "assistant" }));
      for (let start = 0; start < content.length && !res.destroyed; start += step) {
        emit(frame({ content: content.slice(start, start + step) }));
        await delay(550);
      }
      if (!res.destroyed) {
        emit(frame({}, "stop"));
        emit({ id: "synthetic", model, choices: [], usage: { prompt_tokens: 91, completion_tokens: 31 } });
        res.end("data: [DONE]\n\n");
      }
    } catch {
      if (!res.headersSent) res.writeHead(400);
      res.end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { endpoint: "http://127.0.0.1:" + server.address().port + "/v1", calls,
    close: () => new Promise((resolve) => server.close(resolve)) };
}
