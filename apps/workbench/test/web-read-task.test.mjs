import assert from "node:assert/strict";
import { test } from "node:test";
import reader from "../web-read-task.cjs";

const tabIds = ["observations-a", "observations-b"];
const threadId = "spring-classroom-topic";
const fixture = ({ read, validate } = {}) => {
  let now = Date.parse("2026-12-13T01:00:00Z"), expire;
  const calls = [], states = [];
  const task = reader.createWebReadTask({
    select: ids => ids.map(id => ({ id, title: id, url: `https://classroom.test/${id}` })),
    validate: validate || (() => {}),
    async collect(row) {
      calls.push(row.id);
      return read ? read(row.id) : { text: "Visible observations from " + row.id };
    },
    changed: () => states.push(task.snapshot()),
    clock: () => now,
    schedule: callback => { expire = callback; return {}; },
  });
  const { id } = task.command({ action: "offer", threadId, tabIds });
  return { task, calls, states, command: action => task.command({ action, id }),
    advance: () => { now += 60_001; expire(); } };
};

test("freezes two sources on approval and delivers once to the original thread", async () => {
  const { command, calls, states } = fixture();
  assert.equal(command("status").state, "offered");
  await assert.rejects(command("run"), /先批准/);
  assert.deepEqual(calls, []);
  command("approve");
  assert.deepEqual(calls, []);
  const result = await command("run");
  assert.equal(result.threadId, threadId);
  assert.deepEqual(calls, tabIds);
  assert.deepEqual(result.sources, tabIds.map(id => ({ kind: "selection", title: id,
    url: `https://classroom.test/${id}`, text: "Visible observations from " + id,
    capturedAt: "2026-12-13T01:00:00.000Z" })));
  assert.deepEqual(states.map(row => row.state), ["offered", "approved", "running", "completed"]);
  assert.doesNotMatch(JSON.stringify(states), /Visible observations/);
  assert.throws(() => command("run"), /已结束/);
});

for (const action of ["stop", "revoke", "handoff", "navigation", "expiry"]) {
  test(`${action} discards an in-flight result and skips the remaining page`, async () => {
    let release;
    const { task, command, calls, advance } = fixture({ read: () => new Promise(resolve => { release = resolve; }) });
    command("approve");
    const pending = assert.rejects(command("run"), /已中断/);
    if (action === "navigation") task.invalidate();
    else if (action === "expiry") advance();
    else command(action);
    release({ text: "discard me" });
    await pending;
    assert.deepEqual(calls, [tabIds[0]]);
    assert.throws(() => command("run"), /已结束/);
  });
}

test("pause requires explicit resume and starts a fresh complete read", async () => {
  let release, first = true;
  const { command, calls } = fixture({ read() {
    if (!first) return { text: "Visible text" };
    first = false;
    return new Promise(resolve => { release = resolve; });
  } });
  command("approve");
  const pending = assert.rejects(command("run"), /已中断/);
  assert.equal(command("pause").state, "paused");
  await assert.rejects(command("run"), /先批准/);
  release({ text: "ignore paused result" });
  await pending;
  command("resume");
  assert.deepEqual((await command("run")).sources.map(source => source.text), ["Visible text", "Visible text"]);
  assert.deepEqual(calls, [tabIds[0], ...tabIds]);
});

for (const [name, outcome, expectedState, message] of [
  ["login", { handoff: true }, "handoff", /检测到登录/],
  ["private content", { private: true }, "failed", /可能含凭据/],
  ["limit", { limit: true }, "failed", /超过读取上限/],
  ["unreadable page", { text: "" }, "failed", /没有可读取/],
]) {
  test(`${name} on the second page delivers no partial result`, async () => {
    const { command, states } = fixture({ read: id => id === tabIds[0] ? { text: "discard me" } : outcome });
    command("approve");
    await assert.rejects(command("run"), message);
    assert.equal(command("status").state, expectedState);
    assert.doesNotMatch(JSON.stringify(states), /discard me/);
  });
}
