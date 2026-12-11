import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";
import { budgetUsed, DiagnosticBudgetStop, reserveDiagnostic, reviewConfig, runDiagnostic } from "../diagnostic-provider.mjs";

const config = { provider: "llamacpp", model: "review-model", temperature: 0, maxTokens: 10 };
const newTask = () => ({ status: "running", epoch: 1, diagnostic: reviewConfig(config),
  inputs: [{ title: "访谈.wav", body: "00:03 已确认" }], prompt: "核对记录", notes: [] });

test("审查配置和额度冻结，宿主恢复后保留未确认的推理预留", () => {
  for (const patch of [{ temperature: "" }, { temperature: -1 }, { temperature: 2.01 },
    { maxTokens: 0 }, { maxTokens: 1.2 }, { model: "" }, { provider: "unknown" }])
    assert.throws(() => reviewConfig({ ...config, ...patch }));
  const task = newTask();
  assert.notEqual(task.diagnostic, config);
  assert.equal(reserveDiagnostic(task, 1, 4), 6);
  assert.throws(() => reserveDiagnostic(task, 1, 4));
  const recovered = JSON.parse(JSON.stringify(task));
  recovered.epoch++;
  assert.equal(budgetUsed(recovered), 10);
  assert.throws(() => reserveDiagnostic(recovered, 2, 4), DiagnosticBudgetStop);
  recovered.diagnosticRuns[0].output = 1;
  assert.equal(reserveDiagnostic(recovered, 2, 4), 1);
});

test("诊断请求采用冻结的模型和温度，按服务端用量结算，预算停止不交稿", async (t) => {
  const ids = [3, 7, 9, 5], calls = [];
  let output = 2, stop = "eos", actualModel = config.model, citations = ["E1:1"];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    calls.push({ path: req.url, body });
    const replies = {
      "/v1/models": { data: [{ id: config.model }] }, "/apply-template": { prompt: "rendered" },
      "/tokenize": { tokens: ids }, "/completion": { model: actualModel, tokens_evaluated: ids.length,
        tokens_predicted: output, generation_settings: { temperature: 0 }, stop_type: stop,
        content: JSON.stringify({ diagnosis: "已确认", verdict: "有证据支持", followUp: "请复核日期", citations }) },
    };
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(replies[req.url]));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const old = process.env.DAILY_DIAGNOSIS_URL;
  process.env.DAILY_DIAGNOSIS_URL = "http://127.0.0.1:" + server.address().port;
  t.after(() => { if (old === undefined) delete process.env.DAILY_DIAGNOSIS_URL; else process.env.DAILY_DIAGNOSIS_URL = old; });
  function run(task) {
    return runDiagnostic(task, "", new AbortController().signal,
      (input) => reserveDiagnostic(task, task.epoch, input),
      (reading) => Object.assign(task.diagnosticRuns.at(-1), reading));
  }
  const task = newTask();
  assert.match(await run(task), /引文 · 访谈.wav · 第 1 行 · 00:03 已确认/);
  const request = calls.at(-1).body;
  assert.deepEqual(request.prompt, ids);
  assert.equal(request.model, config.model);
  assert.equal(request.temperature, 0);
  assert.equal(request.n_predict, 6);
  assert.equal(budgetUsed(task), 6);
  task.epoch++;
  calls.length = 0;
  await assert.rejects(run(task), DiagnosticBudgetStop);
  assert.ok(!calls.some((r) => r.path === "/completion"));
  stop = "limit";
  output = 6;
  const capped = newTask();
  await assert.rejects(run(capped), DiagnosticBudgetStop);
  assert.equal(budgetUsed(capped), 10);
  stop = "eos";
  output = 1;
  citations = ["E2:1"];
  await assert.rejects(run(newTask()), /原文行/);
  actualModel = "other";
  const mismatch = newTask();
  await assert.rejects(run(mismatch), /不符/);
  assert.equal(budgetUsed(mismatch), 10);
  assert.equal(mismatch.diagnosticRuns[0].output, undefined);
  const unavailable = newTask();
  unavailable.diagnostic.model = "unavailable";
  calls.length = 0;
  await assert.rejects(run(unavailable), /未加载所选模型/);
  assert.deepEqual(calls.map((r) => r.path), ["/v1/models"]);
  assert.equal(budgetUsed(unavailable), 0);
  actualModel = config.model;
  citations = ["E1:1"];
  const workbook = newTask();
  workbook.inputs = [{ title: "台账.xlsx", original: { kind: "sheet", entries: [
    { sheet: "登记", cell: "F5", quote: "11:55" }, { sheet: "登记", cell: "G5", quote: "12:18" },
    { sheet: "登记", cell: "G6", quote: "12:35" }
  ] } }];
  const draft = await run(workbook);
  const prompt = calls.find((r) => r.path === "/apply-template").body.messages.at(-1).content;
  assert.match(prompt, /登记!G5 .* − F5 .* = 23 分钟/);
  assert.doesNotMatch(prompt, /17 分钟/);
  assert.match(draft, /引文 · 台账.xlsx · 登记!5 · F5=11:55 \| G5=12:18/);
  assert.doesNotMatch(draft, /23 分钟/); // derived values are not source quotes
});
