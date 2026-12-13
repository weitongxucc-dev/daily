import assert from "node:assert/strict";
import { appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

export const first = "嫩芽长高了。晴天写下观察。";
export const second = "三株苗都增长了三厘米。";
export const privateLine = "这条意见只留给我自己。";
export const late = "等待回信的旧句。";
export const edits = [
  { before: "嫩芽长高了。", after: "嫩芽从泥土里探出了头。" },
  { before: "晴天写下观察。", after: "下午记下观察。" },
];

export const missingNote = "受控失败：助手没有返回批注";

async function reply(folder, engine, prompt, relay, requestedModel) {
  const input = JSON.parse(prompt.split("\n").at(-1));
  appendFileSync(join(folder, "prompt.jsonl"), JSON.stringify({ engine, input }) + "\n");
  if (input.parts) {
    assert.deepEqual(Object.keys(input), ["note", "parts"]);
    assert.ok(input.parts.length && input.parts.every(part =>
      Number.isSafeInteger(part.nodeIndex) && typeof part.text === "string"));
    if (!relay) {
      const { nodeIndex, text } = input.parts[0];
      return { content: JSON.stringify({ status: "changed", reason: "核对后建议调整圈内文字",
        changes: [{ nodeIndex, before: text, after: "新观察 & 结论" }] }) };
    }
  } else assert.deepEqual(Object.keys(input), ["note", "quote"]);
  if (input.note === missingNote) return { content: "" };
  if (relay) {
    const response = await fetch(relay, { method: "POST", signal: AbortSignal.timeout(75000),
      headers: { "content-type": "application/json" }, body: JSON.stringify({ engine, prompt, requestedModel }) });
    return response.ok ? response.json() : { content: "" };
  }
  if (input.quote === late) {
    for (let step = 0; step < 200 && !existsSync(join(folder, "release-late")); step++) await delay(50);
    assert.ok(existsSync(join(folder, "release-late")));
    return { content: JSON.stringify({ status: "changed", reason: "旧版反馈", changes: [{ before: late, after: "过期修改。" }] }) };
  }
  if (input.note.includes("格式失败"))
    return { content: JSON.stringify({ status: "changed", reason: "越界建议", changes: [{ before: privateLine, after: "不允许。" }] }) };
  const result = engine === "claude"
    ? { status: "changed", reason: "让科学观察更具体。", changes: edits }
    : { status: "needs_confirmation", reason: "缺少逐日测量记录，暂无法确认增长数值。", changes: [] };
  assert.equal(input.quote, engine === "claude" ? first : second);
  assert.equal(input.note, engine === "claude" ? "改得更具体" : "核对数据依据");
  return { content: JSON.stringify(result) };
}

export async function run(engine, folder, relay) {
  if (process.argv.includes("--version")) return console.log("1.0.0 regression-fixture");
  if (engine === "claude") {
    assert.deepEqual(process.argv.slice(process.argv.indexOf("--tools"), process.argv.indexOf("--tools") + 2), ["--tools", ""]);
    assert.ok(process.argv.includes("--strict-mcp-config"));
    assert.ok(!process.argv.includes("--mcp-config"));
    let prompt = "";
    for await (const chunk of process.stdin.setEncoding("utf8")) prompt += chunk;
    const modelIndex = process.argv.indexOf("--model");
    const requestedModel = modelIndex < 0 ? undefined : process.argv[modelIndex + 1];
    const { content, reportedModel, inputTokens, outputTokens } = await reply(folder, engine, prompt, relay, requestedModel);
    if (reportedModel) console.log(JSON.stringify({ type: "assistant", message: { model: reportedModel, content: [{ type: "text", text: content }] } }));
    console.log(JSON.stringify({ type: "result", subtype: "success", result: content,
      ...(inputTokens != null && outputTokens != null && { usage: { input_tokens: inputTokens, output_tokens: outputTokens } }) }));
    return;
  }
  const send = (value) => console.log(JSON.stringify(value));
  let requestedModel;
  for await (const line of createInterface({ input: process.stdin })) {
    const { id, method, params } = JSON.parse(line);
    if (method === "initialized") continue;
    if (method === "initialize") send({ id, result: {} });
    else if (method === "config/read") send({ id, result: { config: { mcp_servers: { ignored: {} } } } });
    else if (method === "thread/start") {
      requestedModel = params.model;
      assert.ok(!params.dynamicTools);
      assert.equal(params.sandbox, "read-only");
      assert.deepEqual(params.config.mcp_servers, { ignored: { enabled: false } });
      send({ id, result: { thread: { id: "thread" }, sandbox: { type: "readOnly", networkAccess: false }, ...(!relay && { model: "fixture" }) } });
    } else if (method === "mcpServerStatus/list") send({ id, result: { data: [], nextCursor: null } });
    else if (method === "turn/start") {
      const turn = { id: "turn", status: "completed" };
      const threadId = "thread";
      send({ id, result: { turn } });
      send({ method: "turn/started", params: { threadId, turn } });
      assert.equal(params.input.length, 1);
      const { content, inputTokens, outputTokens } = await reply(folder, engine, params.input[0].text, relay, requestedModel);
      if (inputTokens != null && outputTokens != null) send({ method: "thread/tokenUsage/updated", params: { threadId,
        tokenUsage: { total: { inputTokens, outputTokens } } } });
      send({ method: "item/completed", params: { threadId, item: { type: "agentMessage", text: content } } });
      send({ method: "turn/completed", params: { threadId, turn: { ...turn, status: content ? "completed" : "failed" } } });
    } else throw Error("意外命令 " + method);
  }
}
