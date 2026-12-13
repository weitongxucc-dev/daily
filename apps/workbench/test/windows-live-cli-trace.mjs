// Opt-in. Requires an isolated Claude Code configuration backed by DeepSeek.
import { host } from "./network-fixture.mjs";
import assert from "node:assert/strict";
import { join, dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const model = process.env.DAILY_TEST_MODEL;
const exe = process.env.MIRADESK_TEST_EXE;
assert.ok(exe && model && process.env.CLAUDE_CONFIG_DIR && /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.ANTHROPIC_BASE_URL));
const h = await host("cli-graph", "127.0.0.1", join(dirname(exe), "resources/app/host.mjs"));
try {
  const channel = (await h.snapshot()).channels[0].id;
  const assistant = await h.command("assistant.save", { name:"术语核对员", role:"只使用已授权的图谱工具核对术语。", engine:"claude", model });
  const text = "请务必实际调用一次 daily_graph_glossary 只读工具，查询术语‘科学的春天’，如未收录请写明。用一句话返回核查结果，不要提议修改。";
  const origin = await h.command("message.send", {channel,text});
  const id = await h.command("task.create", {channel,assistant,origin,text});
  const current = async () => (await h.snapshot()).tasks.find(t => t.id === id);
  const deadline = Date.now()+120000;
  let queued = false;
  while (Date.now()<deadline) {
    const t = await current();
    if (t.status === "running" && !queued) {
      const item = await h.command("session.enqueue",{id,text:"请另补一段。"});
      const state = await current();
      assert.ok(state.followups.some(row => row.id === item));
      assert.equal(state.steerEpoch, undefined);
      await h.command("session.recall",{id,item});
      assert.ok(!(await current()).followups.some(row => row.id === item));
      queued = true;
    }
    if (!["running","queued"].includes(t.status)) break;
    await delay(180);
  }
  const t = await current();
  const steps = t.trace.filter(e => e.kind === "tool");
  const usage = t.usage.at(-1);
  const responses = t.trace.find(e => e.kind === "model")?.responseCount;
  console.log(JSON.stringify({queued,responses,status:t.status,steps:steps.map(s=>[s.tool,s.status]),
    model:usage?.reportedModel, counts:usage?.counts, attempts:t.usage.length}));
  assert.ok(queued);
  assert.ok(steps.some(e=>e.tool.endsWith("daily_graph_glossary") && e.status==="completed" && e.parentId));
  assert.ok(responses >= 2);
  assert.equal(t.usage.length,1);
  assert.equal(usage.status,"completed");
  assert.ok(usage.counts.input>0 && usage.counts.output>0);
} finally {await h.close();}
