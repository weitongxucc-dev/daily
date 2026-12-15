// Local protocol fixture for the #101 Workbench tests. Never packaged.
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout } from "node:timers/promises";
import { createLicense, signInvite } from "../license.mjs";

const directory = process.env.DAILY_WORKBENCH_DATA;
if (!directory || !process.argv[2]) throw Error("Model picker fixture requires isolated data and a packaged host");
const hostUrl = pathToFileURL(resolve(process.argv[2]));
const { startHost } = await import(hostUrl.href);
const { ProviderError } = await import(new URL("./model-providers.mjs", hostUrl));
const issuer = join(directory, "test-issuer.pem");
if (!existsSync(issuer)) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  createLicense({ folder: directory, publicKey }).activate(signInvite({
    codeId: randomUUID(), plan: "regression", tier: "personal",
    durationDays: 365, issuedAt: new Date().toISOString(),
  }, privateKey));
  writeFileSync(issuer, publicKey.export({ type: "spki", format: "pem" }));
}
const config = () => JSON.parse(readFileSync(join(directory, "catalog-fixture.json"), "utf8"));
const catalog = (space, actor) => actor.role === "viewer" || config().spaceId !== space.id ? [] :
  config().rows.map(row => ({ ...row, available: !config().disabled?.includes(row.providerId),
    unavailableReason: config().disabled?.includes(row.providerId) ? "测试供应商已停用" : undefined }));
function validate(space, actorId, ref) {
  const role = actorId === "owner" ? "owner" : space.members?.find(row => row.id === actorId)?.role;
  const row = role && catalog(space, { role }).find(item =>
    item.providerId === ref.providerId && item.engine === ref.engine && item.modelId === ref.modelId);
  if (!row?.available || (ref.effort && !row.efforts.includes(ref.effort)) ||
      (ref.source && !row.sources.includes(ref.source)))
    throw Object.assign(Error(row?.unavailableReason || "模型或费用来源无权使用。"), { httpStatus: 403 });
}
async function execute({ task, selection, signal, measure, onText }) {
  appendFileSync(join(directory, "model-calls.jsonl"), JSON.stringify({
    assistant: task.assistant, task: task.id, origin: task.origin, ...(task.teamStep && { step: task.teamStep }),
    epoch: task.epoch, ...selection,
  }) + "\n");
  while (config().hold && task.prompt.startsWith("请写一封")) await setTimeout(25, undefined, { signal });
  signal.throwIfAborted();
  if (config().quota?.includes(selection.providerId)) throw new ProviderError("quota");
  if (config().fail?.includes(selection.providerId)) throw Error("测试请求未完成。");
  measure({ model: selection.modelId, input: 8, output: 4, fromResponse: true });
  if (config().activityPhase && task.prompt === "请校对合成阶段样本") {
    while (config().activityPhase < 2) await setTimeout(25, undefined, { signal });
    onText("候选记录");
    while (config().activityPhase < 3) await setTimeout(25, undefined, { signal });
    onText("只供本轮校对。");
    while (config().activityPhase < 4) await setTimeout(25, undefined, { signal });
    return "候选记录只供本轮校对。";
  }
  if (config().streamPhase && task.teamStep) {
    const [first, second] = task.teamStep === "summary"
      ? ["# 科学的春天\n\n科学始于留心，春天从窗边的嫩叶开始。", "\n\n一起把猜想写成可以复查的记录。"]
      : selection.providerId === "example-a"
        ? ["# 科学的春天\n\n写作助手看见了窗边的嫩叶。", "\n\n接着记录了一周的变化。"]
        : ["# 观察复核\n\n研究助手核对了原始记录。", "\n\n再区分观察事实与猜想。"];
    onText(first);
    while (config().streamPhase < 2) await setTimeout(35, undefined, { signal });
    onText(second);
    while (config().streamPhase < 3) await setTimeout(35, undefined, { signal });
    signal.throwIfAborted();
    return task.teamStep === "summary"
      ? JSON.stringify({ delivery: "作文和复核已汇总。", files: [{ path: "科学的春天.md", text: first + second }] })
      : first + second;
  }
  return "已完成受控测试，本轮模型为 " + selection.modelId + "。";
}
await startHost({ publicKey: readFileSync(issuer), models: { catalog, validate, execute } });
