// Local protocol fixture for the #101 Workbench tests. Never packaged.
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout } from "node:timers/promises";
import { createLicense, signInvite } from "../license.mjs";

const directory = process.env.DAILY_WORKBENCH_DATA;
if (!directory || !process.argv[2]) throw Error("Model picker fixture requires isolated data and a packaged host");
const { startHost } = await import(pathToFileURL(resolve(process.argv[2])).href);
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
async function execute({ task, selection, signal, measure }) {
  appendFileSync(join(directory, "model-calls.jsonl"), JSON.stringify({
    assistant: task.assistant, task: task.id, origin: task.origin, ...(task.teamStep && { step: task.teamStep }),
    epoch: task.epoch, ...selection,
  }) + "\n");
  while (config().hold && task.prompt.startsWith("请写一封")) await setTimeout(25, undefined, { signal });
  signal.throwIfAborted();
  if (config().fail?.includes(selection.providerId)) throw Error("测试请求未完成。");
  measure({ model: selection.modelId, input: 8, output: 4, fromResponse: true });
  return "已完成受控测试，本轮模型为 " + selection.modelId + "。";
}
await startHost({ publicKey: readFileSync(issuer), models: { catalog, validate, execute } });
