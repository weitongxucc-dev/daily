import test from "node:test";
import assert from "node:assert/strict";
import { initial, runCommand } from "../model.mjs";
import { authorize } from "../access.mjs";
import { roles, teams } from "../public/market-catalog.js";
import { directoryRows } from "../public/market-connectors.js";

test("首个空间和另建的空间仅含日常助手，选装企业交付团只对当前空间生效", () => {
  const state = initial();
  const id = runCommand(state, "space.create", { name: "个人工作" });
  for (const space of state.spaces) {
    assert.deepEqual(space.assistants.map((a) => a.name), ["研究助手", "写作助手", "资料归档员"]);
    assert.deepEqual(space.channels.filter((c) => c.assistantId).map((c) => c.assistantId), space.assistants.map((a) => a.id));
    assert.deepEqual(space.loops, []);
  }
  const personal = structuredClone(state.spaces.find((s) => s.id === id));
  const space = state.spaces[0];
  const install = (kind, id) => runCommand(state, "assistant.installMarket", { space: space.id, kind, id, engine: "codex" });
  const lead = install("role", "fde-lead");
  const changes = { space: space.id, id: lead, name: "驻场顾问", role: "整理访谈", engine: "claude", fieldActions: [] };
  runCommand(state, "assistant.save", changes);
  const expected = structuredClone(space.assistants.find((a) => a.id === lead));
  assert.equal(install("team", "fde"), lead);
  assert.equal(install("team", "fde"), lead);
  assert.deepEqual(space.assistants.find((a) => a.id === lead), expected);
  assert.deepEqual(space.assistants.filter((a) => a.marketRole).map((a) => a.marketRole),
    teams.find((team) => team.id === "fde").roleIds);
  assert.equal(space.channels.filter((c) => c.assistantId).length, space.assistants.length);
  assert.deepEqual(state.spaces.find((s) => s.id === id), personal);
});

test("助手市场从一次宿主命令成团加入；重复、角色重叠及助手改名均不生成副本", () => {
  const state = initial(),
    space = state.spaces[0];
  assert.equal(roles.length, 23);
  assert.equal(teams.length, 9);
  for (const team of teams) assert.ok(team.roleIds.every(id => roles.some(role => role.id === id)), team.name);
  assert.equal(new Set(directoryRows.map(([id]) => id)).size, 185);
  const install = (kind, id) =>
    runCommand(state, "assistant.installMarket", {
      space: space.id,
      kind,
      id,
      engine: "codex",
    });
  const initialAgents = space.assistants.length;
  install("team", "global");
  install("team", "global");
  assert.equal(space.assistants.length, initialAgents + 4);
  const translator = space.assistants.find(
    (a) => a.marketRole === "translator",
  );
  translator.name = "英译助手";
  assert.equal(install("role", "translator"), translator.id);
  install("team", "growth");
  assert.equal(space.assistants.length, initialAgents + 5);
  assert.equal(
    space.channels.filter((r) => r.assistantId).length,
    space.assistants.length,
  );
  assert.throws(() => install("team", "missing"));
  assert.equal(space.assistants.length, initialAgents + 5);
  assert.throws(() =>
    authorize({ space: space.id, role: "member" }, "assistant.installMarket", {
      space: space.id,
    }),
  );
});
