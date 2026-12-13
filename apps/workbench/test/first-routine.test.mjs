import assert from "node:assert/strict";
import test from "node:test";
import { modelUnavailable, providerNotices } from "../public/agent-turn.js";
import { firstModelState, turnRecovery } from "../public/first-routine.js";

test("首次私信区分本地模板、本机引擎和供应商模型，可见目录不冒充实测", () => {
  const bot = { engine: "claude" };
  const config = { bot, catalog: [], engines: {} };
  assert.match(firstModelState({ ...config, bot: { engine: "local" } }).detail, /无需模型/);
  assert.equal(firstModelState({ ...config, engines: { claude: false } }).alternative, true);
  assert.match(firstModelState({ ...config, engines: { claude: true } }).detail, /发送后可确认/);
  const selection = { providerId: "fixture", engine: "openai", modelId: "fixture-chat" };
  assert.equal(firstModelState({ ...config, selection }).choose, true);
  const catalog = [{ ...selection, providerName: "合成供应商", displayName: "合成模型", available: true }];
  assert.match(firstModelState({ ...config, selection, catalog }).detail, /发送后才知道/);
});

test("失败自救保留托管模型的冻结选择，重新选模只用于新的消息", () => {
  assert.equal(turnRecovery(modelUnavailable, false).action, "routine.repair");
  assert.equal(turnRecovery(modelUnavailable, true).action, "routine.choose");
  assert.equal(turnRecovery(providerNotices.rotated, true).action, "routine.choose");
  assert.equal(turnRecovery(providerNotices.auth, true).action, "routine.providers");
  assert.equal(turnRecovery(providerNotices.timeout, true), null);
});
