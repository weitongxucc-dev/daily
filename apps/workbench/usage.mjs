const engines = new Set(["codex", "claude", "kimi", "llamacpp"]);
const metered = engine => engines.has(engine) || engine === "openai";
const currencies = new Set(["CNY", "USD"]);
const token = (n) => Number.isSafeInteger(n) && n >= 0;
function price(value) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 1000000
  )
    throw new Error("每百万 token 费率应在 0 到 1000000 之间");
  return value;
}
export function configureRate(space, p) {
  if (
    !engines.has(p.engine) ||
    typeof p.model !== "string" ||
    p.model.length > 120
  )
    throw new Error("引擎或模型无效");
  const model = p.model.trim(),
    other = (space.usageRates || []).filter(
      (r) => r.engine !== p.engine || r.model !== model,
    );
  if (!p.remove) {
    if (!currencies.has(p.currency)) throw new Error("币种无效");
    other.push({
      engine: p.engine,
      model,
      currency: p.currency,
      input: price(p.input),
      output: price(p.output),
    });
  }
  space.usageRates = other;
  return space.id;
}
function pickRate(rates, engine, model) {
  return (
    rates.find((r) => r.engine === engine && r.model === model) ||
    rates.find((r) => r.engine === engine && !r.model) ||
    null
  );
}
export function startMeasurement(task, rates, at = new Date().toISOString()) {
  const engine = task.modelBinding?.engine || task.engine;
  const model = task.modelSelection?.modelId || task.model || "";
  if (!metered(engine)) return;
  (task.usage ??= []).push({
    epoch: task.epoch,
    started: at,
    finished: null,
    status: "running",
    engine,
    model,
    requestedModel: model,
    counts: null,
    rate: structuredClone(pickRate(rates, engine, model)),
  });
}
export function updateMeasurement(task, epoch, reading, rates) {
  const row = task.usage?.find((r) => r.epoch === epoch);
  if (!row || row.status !== "running") return;
  if (
    typeof reading.model === "string" &&
    reading.model &&
    reading.model.length <= 120
  ) {
    row.model = reading.model;
    if (reading.fromResponse === true) row.reportedModel = reading.model;
    row.rate = structuredClone(pickRate(rates, row.engine, row.model));
  }
  if (token(reading.input) && token(reading.output)) {
    row.counts = { input: reading.input, output: reading.output };
    for (const key of ["cacheRead", "cacheWrite"]) {
      if (token(reading[key]) && reading[key] <= reading.input) row.counts[key] = reading[key];
    }
  }
}
export function endMeasurement(task, epoch, status) {
  const row = task.usage?.find((r) => r.epoch === epoch);
  if (row?.status === "running") {
    row.status = status;
    row.finished = new Date().toISOString();
  }
}
export function recoverMeasurements(task) {
  if (!metered(task.engine)) return;
  if (!task.usage) {
    task.usage = [];
    for (const event of task.events || []) {
      if (event.kind !== "engine") continue;
      const match =
        /^(Codex|Claude) 完成本轮 · 输入 (\d+)、输出 (\d+) token$/.exec(
          event.body,
        );
      if (!match || !token(Number(match[2])) || !token(Number(match[3])))
        continue;
      task.usage.push({
        epoch: "history-" + event.id,
        started: event.at,
        finished: event.at,
        status: "completed",
        engine: match[1].toLowerCase(),
        model: "",
        counts: { input: Number(match[2]), output: Number(match[3]) },
        rate: null,
      });
    }
  }
  for (const row of task.usage)
    if (row.status === "running")
      endMeasurement(task, row.epoch, "interrupted");
}
