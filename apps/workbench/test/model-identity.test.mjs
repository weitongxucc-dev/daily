import assert from "node:assert/strict";
import { test } from "node:test";
import { engineIdentity, identityMark, modelIdentity, providerIdentity, sourceIdentity } from "../public/model-identity.js";
import { projectModelCatalog } from "../model-selection.mjs";

test("brand marks come from an authoritative endpoint and known model family, never a provider alias", () => {
  assert.equal(engineIdentity("claude").mark, "claudecode");
  const p = { endpoint: "https://api.anthropic.com/v1", modelId: "claude-sonnet-4" };
  assert.equal(providerIdentity(p).mark, "anthropic");
  assert.equal(modelIdentity(p).mark, "claude");
  assert.equal(modelIdentity({ ...p, modelId: "example" }).mark, "");
  const local = { endpoint: "http://127.0.0.1:9876/v1", providerName: "DeepSeek", modelId: "deepseek-chat" };
  assert.deepEqual(modelIdentity(local), { host: "127.0.0.1:9876", mark: "" });
  assert.equal(modelIdentity({ ...local, endpoint: "https://api.deepseek.com.example.test/v1" }).mark, "");
  assert.equal(modelIdentity({ ...local, endpoint: "https://openrouter.ai/api/v1" }).mark, "");
  assert.equal(modelIdentity({ providerHost: "api.deepseek.com", providerHttps: true, modelId: "deepseek-chat" }).mark, "deepseek");
  assert.doesNotMatch(identityMark('x" onerror="alert(1)'), /<img|onerror/);
});

test("the public model catalog keeps only safe connection labels", () => {
  const [row] = projectModelCatalog([{ providerId: "stable", providerName: "工作区网关", engine: "openai",
    modelId: "m1", displayName: "示例", providerHost: "127.0.0.1:8443", providerAccess: "members", providerHttps: true,
    endpoint: "https://test.invalid/private-path", credential: "synthetic", effortCapability: "fixed", sources: ["provider"], available: true }]);
  assert.equal(row.providerHost, "127.0.0.1:8443");
  assert.equal(row.effortCapability, "fixed");
  assert.deepEqual(sourceIdentity(row), { scope: "空间共享", payer: "供应商计费", label: "工作区网关 · 空间共享" });
  assert.equal(Object.hasOwn(row, "endpoint"), false);
  assert.equal(Object.hasOwn(row, "credential"), false);
});
