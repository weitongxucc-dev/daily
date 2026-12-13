import assert from "node:assert/strict";
import test from "node:test";
import { annotationPrompt } from "../annotations.mjs";
import { annotationDeepSeekRelay } from "./annotation-deepseek-relay.mjs";

const fixture = { engine: "claude", model: "deepseek-flash", input: { note: "合成批注", quote: "合成引文。" } };
const fakeKey = "synthetic-test-key";
const prompt = annotationPrompt(fixture.input);
const send = (relay, extra = {}) => fetch(relay.url, { method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ engine: fixture.engine, prompt, requestedModel: fixture.model, ...extra }) });

test("回环转发只接受原样合成授权和冻结模型，每条只调用一次", async () => {
  let count = 0;
  const relay = await annotationDeepSeekRelay({ key: fakeKey, assignments: [fixture], async request(url, config) {
    count++;
    assert.equal(url, "https://api.deepseek.com/chat/completions");
    assert.equal(config.redirect, "error");
    assert.equal(config.headers.authorization, "Bearer " + fakeKey);
    assert.deepEqual(JSON.parse(config.body).messages, [{ role: "user", content: prompt }]);
    return Response.json({ model: "deepseek-flash", usage: { prompt_tokens: 37, completion_tokens: 6 },
      choices: [{ message: { content: '{"status":"unchanged"}' } }] });
  } });
  try {
    assert.equal((await send(relay, { prompt: prompt + "\n非授权第三条" })).status, 403);
    assert.equal((await send(relay, { requestedModel: "deepseek-v4-pro" })).status, 403);
    assert.equal((await send(relay, { engine: "codex" })).status, 403);
    assert.equal(count, 0);
    assert.equal((await send(relay)).status, 200);
    assert.equal((await send(relay)).status, 403);
    assert.equal(count, 1);
    assert.deepEqual(relay.receipts, [{ engine: "claude", requestModel: "deepseek-flash",
      reportedModel: "deepseek-flash", inputTokens: 37, outputTokens: 6, http: 200 }]);
  } finally { await relay.close(); }
});

test("拒绝真实模式无凭据，且上游失败只留下 HTTP 状态", async () => {
  await assert.rejects(annotationDeepSeekRelay({ key: "", assignments: [fixture] }), /DAILY_LIVE_DEEPSEEK_KEY/);
  const relay = await annotationDeepSeekRelay({ key: fakeKey, assignments: [fixture],
    request: async () => new Response("供应商的诊断回显 " + fakeKey, { status: 429 }) });
  try {
    const error = await send(relay);
    assert.equal(error.status, 502);
    assert.deepEqual(await error.json(), {});
    assert.deepEqual(relay.receipts, [{ engine: "claude", requestModel: "deepseek-flash",
      reportedModel: null, inputTokens: null, outputTokens: null, http: 429 }]);
  } finally { await relay.close(); }
});
