import test from "node:test";
import assert from "node:assert/strict";
import { engineEvents } from "../engine-events.mjs";

test("Codex 分块 JSONL 可见进度与用量，忽略命令内容和推理文本", () => {
  const log = [],
    events = engineEvents("codex", (s) => log.push(s));
  const data = [
    { type: "turn.started" },
    {
      type: "item.started",
      item: { type: "command_execution", command: "private input" },
    },
    {
      type: "item.completed",
      item: { type: "reasoning", text: "private reasoning" },
    },
    { type: "turn.completed", usage: { input_tokens: 32, output_tokens: 4 } },
  ]
    .map((e) => JSON.stringify(e))
    .join("\n");
  for (let n = 0; n < data.length; n += 9) events.push(data.slice(n, n + 9));
  events.finish();
  assert.deepEqual(log, [
    "Codex 开始本轮",
    "开始本地命令",
    "Codex 完成本轮 · 输入 32、输出 4 token",
  ]);
});
test("Claude 跳过无效或过长的记录，从独立 result 取完整交付并识别失败", () => {
  const log = [],
    events = engineEvents("claude", (s) => log.push(s));
  events.push("x".repeat(2_000_001));
  events.push("\n{}\nnull\n");
  events.push(
    '{"type":"system","subtype":"init"}\n{"type":"assistant","message":{"content":[{"type":"text","text":"raw"}]}}\n',
  );
  events.push(
    '{"type":"result","subtype":"success","result":"确认稿","usage":{"input_tokens":1,"output_tokens":2}}',
  );
  assert.equal(events.finish(), "确认稿");
  assert.equal(log.length, 3);
  const fail = engineEvents("claude", () => {});
  fail.push(
    '{"type":"result","subtype":"error_during_execution","is_error":true}',
  );
  assert.throws(() => fail.finish(), /未完成/);
});

test("Claude 增量只取当前助手的公开正文，不投送推理、工具或子助手内容",()=>{
  const chunks=[];
  const parser=engineEvents("claude",()=>{},()=>{},value=>chunks.push(value));
  for(const [type,text,parent_tool_use_id] of [
    ["thinking_delta","hidden"],["input_json_delta","input"],["text_delta","sub","tool"],
    ["text_delta","春"],["text_delta","天"]
  ]) {
    const line=JSON.stringify({type:"stream_event",parent_tool_use_id,
      event:{type:"content_block_delta",delta:{type,text}}});
    parser.push(line.slice(0,20));
    parser.push(line.slice(20)+"\n");
  }
  assert.deepEqual(chunks,["春","天"]);
});

test("Claude 只记录已授权工具的请求和完成回执，按工具 ID 去重", () => {
  const toolName = "mcp__daily_graph__fixture";
  const calls = [];
  const engine = engineEvents("claude", () => {}, () => {}, () => {}, call => calls.push(call), new Set([toolName]));
  const request = { type: "assistant", message: { content: [
    { type: "tool_use", name: toolName, id: "call-1", input: { sensitive: "fixture arguments" } },
    { type: "tool_use", name: "unregistered", id: "call-ignored", input: {} },
  ] } };
  const result = { type: "user", message: { content: [
    { type: "tool_result", tool_use_id: "call-1", content: "fixture raw output" },
    { type: "tool_result", tool_use_id: "call-ignored", content: "do not project" },
  ] } };
  for (const row of [request, request, result, result]) engine.push(JSON.stringify(row) + "\n");
  assert.deepEqual(calls, [
    { id: "call-1", name: toolName, phase: "started" },
    { id: "call-1", name: toolName, phase: "completed" },
  ]);
});

test("Claude 响应仅按本轮可见的唯一 message.id 计数，整轮用量仍只使用 result", () => {
  const readings = [];
  const parser = engineEvents("claude", () => {}, row => readings.push(row));
  const start = id => ({ type: "stream_event", event: { type: "message_start", message: { id } } });
  const assistant = (id, type) => ({ type: "assistant", message: { id, content: [{ type, text: "fixture hidden" }] } });
  for (const row of [
    start("private-fixture-a"),
    assistant("private-fixture-a", "tool_use"),
    assistant("private-fixture-a", "tool_use"),
    { ...assistant("private-fixture-subagent", "text"), parent_tool_use_id: "tool" },
    { ...start("private-fixture-subagent"), parent_tool_use_id: "tool" },
    { ...assistant("private-fixture-error", "text"), isApiErrorMessage: true },
    assistant(undefined, "text"),
    start("private-fixture-b"),
    assistant("private-fixture-b", "text"),
    { type: "result", subtype: "success", result: "完成", usage: { input_tokens: 31, output_tokens: 87 } },
  ]) parser.push(JSON.stringify(row) + "\n");
  parser.finish();
  assert.deepEqual(readings, [{ responseCount: 1 }, { responseCount: 2 }, { input: 31, output: 87 }]);

  const legacy = [];
  const old = engineEvents("claude", () => {}, row => legacy.push(row));
  old.push(JSON.stringify(assistant(undefined, "text")) + "\n");
  old.finish();
  assert.deepEqual(legacy, []);
});
