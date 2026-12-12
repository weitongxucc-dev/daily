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

async function reply(folder, engine, prompt) {
  const input = JSON.parse(prompt.split("\n").at(-1));
  appendFileSync(join(folder, "prompt.jsonl"), JSON.stringify({ engine, input }) + "\n");
  assert.deepEqual(Object.keys(input), ["note", "quote"]);
  if (input.quote === late) {
    for (let step = 0; step < 200 && !existsSync(join(folder, "release-late")); step++) await delay(50);
    assert.ok(existsSync(join(folder, "release-late")));
    return JSON.stringify({ status: "changed", reason: "旧版反馈", changes: [{ before: late, after: "过期修改。" }] });
  }
  if (input.note.includes("格式失败"))
    return JSON.stringify({ status: "changed", reason: "越界建议", changes: [{ before: privateLine, after: "不允许。" }] });
  const result = engine === "claude"
    ? { status: "changed", reason: "让科学观察更具体。", changes: edits }
    : { status: "needs_confirmation", reason: "缺少逐日测量记录，暂无法确认增长数值。", changes: [] };
  assert.equal(input.quote, engine === "claude" ? first : second);
  assert.equal(input.note, engine === "claude" ? "改得更具体" : "核对数据依据");
  return JSON.stringify(result);
}

export async function run(engine, folder) {
  if (process.argv.includes("--version")) return console.log("1.0.0 regression-fixture");
  if (engine === "claude") {
    assert.deepEqual(process.argv.slice(process.argv.indexOf("--tools"), process.argv.indexOf("--tools") + 2), ["--tools", ""]);
    assert.ok(process.argv.includes("--strict-mcp-config"));
    assert.ok(!process.argv.includes("--mcp-config"));
    let prompt = "";
    for await (const chunk of process.stdin.setEncoding("utf8")) prompt += chunk;
    console.log(JSON.stringify({ type: "result", subtype: "success", result: await reply(folder, engine, prompt) }));
    return;
  }
  const send = (value) => console.log(JSON.stringify(value));
  for await (const line of createInterface({ input: process.stdin })) {
    const { id, method, params } = JSON.parse(line);
    if (method === "initialized") continue;
    if (method === "initialize") send({ id, result: {} });
    else if (method === "config/read") send({ id, result: { config: { mcp_servers: { ignored: {} } } } });
    else if (method === "thread/start") {
      assert.ok(!params.dynamicTools);
      assert.equal(params.sandbox, "read-only");
      assert.deepEqual(params.config.mcp_servers, { ignored: { enabled: false } });
      send({ id, result: { thread: { id: "thread" }, sandbox: { type: "readOnly", networkAccess: false }, model: "fixture" } });
    } else if (method === "mcpServerStatus/list") send({ id, result: { data: [], nextCursor: null } });
    else if (method === "turn/start") {
      const turn = { id: "turn", status: "completed" };
      const threadId = "thread";
      send({ id, result: { turn } });
      send({ method: "turn/started", params: { threadId, turn } });
      assert.equal(params.input.length, 1);
      const text = await reply(folder, engine, params.input[0].text);
      send({ method: "item/completed", params: { threadId, item: { type: "agentMessage", text } } });
      send({ method: "turn/completed", params: { threadId, turn } });
    } else throw Error("意外命令 " + method);
  }
}
