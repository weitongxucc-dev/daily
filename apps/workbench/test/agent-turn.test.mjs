import assert from "node:assert/strict";
import test from "node:test";
import { measuredRun, projectTaskEvents, publicEventText, turnActivity } from "../public/agent-turn.js";
import { initial } from "../model.mjs";
import { publicSpace } from "../access.mjs";

const event = (body, kind = "event", runEpoch) => ({ body, kind, runEpoch });
const start = (epoch) => event("宿主已开始执行 · codex", "event", epoch);
const finish = (version) => event("已交付第 " + version + " 稿，等待验收");

test("attach independently completed attempts to the right drafts, including old sessions", () => {
  const events = [start(), event("开始搜索", "engine"), finish(1), start(6), event("timeout SECRET", "error"),
    start(7), event("完成 · 搜索", "engine"), finish(2), event("已通过验收")];
  const { turns, history } = turnActivity({ events }, [
    { id: "v1" }, { id: "v2", runEpoch: 7 },
  ]);
  assert.deepEqual(turns.get("v1").map((e) => e.index), [0, 1, 2]);
  assert.deepEqual(turns.get("v2").map((e) => e.index), [5, 6, 7]);
  assert.deepEqual(history.map((e) => e.index), [3, 4, 8]);
});
test("restored drafts, mismatched epochs and interrupted runs never borrow a preceding attempt", () => {
  const events = [start(1), event("请确认", "question"), finish(1),
    start(2), event("从第 1 稿恢复，保留原版本"), finish(2), start(3), finish(3)];
  const { turns, history } = turnActivity({ events }, [{ id: "1" }, { id: "2" }, { id: "3", runEpoch: 4 }]);
  assert.equal(turns.size, 0);
  assert.equal(history.length, events.length);
});
test("metering uses only completed measurements for the recorded run", () => {
  const run = { epoch: 3, started: "2026-12-08T08:00:00Z", finished: "2026-12-08T08:00:09Z",
    status: "completed", counts: { input: 12, output: 0 } };
  assert.equal(measuredRun({ usage: [run] }, { runEpoch: 3 }), "配置模型 未记录 · 实际模型未上报 · 用时 9 秒 · 输入 12 / 输出 0 token");
  assert.equal(measuredRun({ usage: [run] }, {}), "");
  assert.equal(measuredRun({ usage: [{ ...run, status: "failed" }] }, { runEpoch: 3 }), "");
  assert.equal(measuredRun({ usage: [{ ...run, counts: null }] }, { runEpoch: 3, model: "旧配置" }), "配置模型 旧配置 · 实际模型未上报 · 用时 9 秒 · 用量未上报");
  const receipt = { ...run, requestedModel: "alias", reportedModel: "provider-v2" };
  assert.match(measuredRun({ usage: [receipt] }, { runEpoch: 3 }), /配置模型 alias · 实际模型 provider-v2/);
});
test("projection excludes raw errors, unknown streams and adapter payloads before sending to clients", () => {
  const events = [event("reasoning SECRET", "engine"), event("SECRET", "reasoning"),
    { ...event("完成 · 文件变更", "engine"), args: "SECRET" }, event("timeout stderr SECRET", "error"),
    event("需要补充截止日期", "user")];
  const output = projectTaskEvents({ events });
  assert.doesNotMatch(JSON.stringify(output), /SECRET|reasoning|stderr/);
  assert.equal(output.events.length, 3);
  assert.match(output.events[1].body, /超时/);
  assert.equal(output.events[2].body, "需要补充截止日期");
  assert.equal(publicEventText(output.events[1]), output.events[1].body);
  assert.deepEqual(projectTaskEvents(output), output);
  const space = initial().spaces[0];
  space.tasks.push({ id: "old-run", events });
  for (const id of ["owner", "member"]) {
    const view = publicSpace(space, { id });
    assert.doesNotMatch(JSON.stringify(view.tasks), /SECRET|reasoning|stderr/);
    assert.match(view.tasks.at(-1).events[1].body, /超时/);
  }
});
