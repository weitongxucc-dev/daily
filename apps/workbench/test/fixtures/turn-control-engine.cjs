#!/usr/bin/env node
const { appendFileSync, existsSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const { createInterface } = require("node:readline");

module.exports = function run(engine, fixture) {
  const file = name => join(fixture, name);
  const report = (entry, value) => appendFileSync(file(entry), value + "\n");
  const count = name => existsSync(file(name)) ? readFileSync(file(name), "utf8").trim().split("\n").length : 0;
  const write = value => console.log(JSON.stringify(value));
  function after(name, run) {
    const poll = setInterval(() => {
      if (!existsSync(file(name))) return;
      clearInterval(poll);
      run();
    }, 35);
    return poll;
  }
  if (engine === "claude") {
    let text = "";
    process.stdin.setEncoding("utf8").on("data", chunk => { text += chunk; }).on("end", () => {
      report("claude-starts", text.includes("排队补充") ? "with-followup" : "initial");
      const attempt = count("claude-starts");
      after("release-claude-" + attempt, () => write({ type: "result", subtype: "success",
        result: "# 复核观察\n\n" + (text.includes("排队补充") ? "已加入后续要求。" : "第一轮结论。") }));
    }).resume();
    return;
  }
  const threadId = "fixture-thread", turn = { id: "fixture-turn", status: "completed" };
  const reply = (id, result) => write({ id, result });
  const notify = (method, params) => write({ method, params: { threadId, ...params } });
  const reader = createInterface({ input: process.stdin });
  reader.once("close", () => process.exit(0));
  reader.on("line", line => {
    const { id, method, params } = JSON.parse(line);
    switch (method) {
      case "initialize": reply(id, {}); break;
      case "config/read": reply(id, { config: { mcp_servers: {} } }); break;
      case "thread/start": reply(id, { thread: { id: threadId }, sandbox: { type: "readOnly" }, model: "fixture-codex" }); break;
      case "mcpServerStatus/list": reply(id, { data: [] }); break;
      case "turn/start": {
        const text = params.input[0].text;
        report("codex-starts", text.includes("未确认引导") ? "replayed" : "initial");
        const attempt = count("codex-starts");
        reply(id, { turn });
        notify("turn/started", { turn });
        after("release-codex-" + attempt, () => {
          notify("item/completed", { turnId: turn.id, item: { type: "agentMessage", text: "# 科学的春天\n\n固定稿。" } });
          notify("turn/completed", { turn });
        });
        break;
      }
      case "turn/steer": {
        const text = params.input[0].text;
        report("codex-steers", text);
        if (text.includes("未确认引导")) return;
        after("ack-steer", () => reply(id, { turnId: turn.id }));
      }
    }
  });
};
