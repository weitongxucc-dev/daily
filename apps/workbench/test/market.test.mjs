import test from "node:test";
import assert from "node:assert/strict";
import { initial, runCommand } from "../model.mjs";
import { authorize } from "../access.mjs";
import { roles, teams } from "../public/market-catalog.js";
import { directoryRows } from "../public/market-connectors.js";

test("助手市场从一次宿主命令成团加入；重复、角色重叠及助手改名均不生成副本", () => {
  const state = initial(),
    space = state.spaces[0];
  assert.equal(roles.length, 23);
  assert.equal(teams.length, 9);
  assert.equal(teams[0].id, "fde");
  assert.deepEqual(
    space.assistants.filter((a) => a.marketRole?.startsWith("fde-")).map((a) => a.marketRole),
    teams[0].roleIds,
  );
  assert.equal(new Set(directoryRows.map(([id]) => id)).size, 185);
  const install = (kind, id) =>
    runCommand(state, "assistant.installMarket", {
      space: space.id,
      kind,
      id,
      engine: "codex",
    });
  const initialAgents = space.assistants.length;
  install("team", "fde");
  assert.equal(space.assistants.length, initialAgents);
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
