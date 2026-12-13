#!/usr/bin/env node
// The same Claude stream protocol as the installed CLI. Only the synthetic fixture uses these model names.
const model = process.argv[process.argv.indexOf("--model") + 1];
const emit = event => console.log(JSON.stringify(event));
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => { input += chunk; });
process.stdin.on("end", () => {
  emit({ type: "system", subtype: "init", model });
  if (model === "fixture-unavailable") {
    emit({ type: "result", is_error: true, subtype: "error_during_execution",
      result: "model_not_found daily-private-error-marker" });
    process.exitCode = 1;
    return;
  }
  if (model === "fixture-stalled") {
    setTimeout(() => process.exit(1), 60000);
    return;
  }
  if (model !== "fixture-alias") throw Error("Unexpected fixture model");
  const anchors = [...input.matchAll(/(【出处\d+\.\d+】) (00:03|记录!B2|记录!C2) = /g)].map(match => match[1]);
  if (anchors.length !== 3) throw Error("Missing fixture materials");
  const result = "访谈回忆与单据有出入。W-17 首次响应 12 分钟，低于 30 分钟。单个记录不足以判断整体。" + anchors.join("");
  const streamStart = id => emit({ type: "stream_event", event: { type: "message_start", message: { id } } });
  streamStart("private-response-fixture-one");
  emit({ type: "assistant", message: { id: "private-response-fixture-one",
    content: [{ type: "tool_use", name: "fixture-tool" }] } });
  streamStart("private-response-fixture-two");
  emit({ type: "assistant", message: { id: "private-response-fixture-two",
    model: "fixture-served", content: [{ type: "text", text: result }] } });
  emit({ type: "result", subtype: "success", result, usage: { input_tokens: 451, output_tokens: 36 } });
});
