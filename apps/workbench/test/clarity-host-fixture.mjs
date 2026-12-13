import { generateKeyPairSync, randomUUID } from "node:crypto";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout } from "node:timers/promises";
import { createLicense, signInvite } from "../license.mjs";

const directory = process.env.DAILY_WORKBENCH_DATA;
if (!directory || !process.argv[2]) throw Error("需要隔离档案和指定宿主");
const issuer = join(directory, "test-issuer.pem");
if (!existsSync(issuer)) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  createLicense({ folder: directory, publicKey }).activate(signInvite({
    codeId: randomUUID(), plan: "regression", tier: "personal", durationDays: 365,
    issuedAt: new Date().toISOString(),
  }, privateKey));
  writeFileSync(issuer, publicKey.export({ type: "spki", format: "pem" }));
}
const row = { providerId: "clarity-fixture", providerName: "合成响应", engine: "test", modelId: "clarify",
  displayName: "测试回执", efforts: [], sources: [], available: true };
const info = name => join(directory, name);
const part = (text, onText) => { onText(text); return text; };
async function execute({ task, onText, signal }) {
  if (task.prompt.includes("为什么")) return part("豆芽有向光性。", onText);
  if (task.prompt.includes("落盘")) return JSON.stringify({
    delivery: "有一份实际文件。",
    files: [{ path: "观察/科学的春天.md", text: "# 科学的春天\n\n新叶向光。" },
      ...(task.prompt.includes("双文件") ? [{ path: "沟通/科学的春天.md", text: "# 科学的春天\n\n同名第二份正文。" }] : [])],
  });
  if (task.prompt.includes("缺材料") && !task.notes.length) {
    // Simulates the older non-enveloped provider response reported in #105.
    return part("可以帮你写。请先提供观察材料，我拿到原文后再开始写。", onText);
  }
  if (task.prompt.includes("增量")) {
    const first = part("第一段已经出现。\n\n", onText);
    while (!existsSync(info("second"))) await setTimeout(35, undefined, { signal });
    const second = part("第二段随真实增量追加。\n\n", onText);
    while (!existsSync(info("finish"))) await setTimeout(35, undefined, { signal });
    return first + second + part("第三段为本轮收尾。", onText);
  }
  return part("清晨，第一片叶子朝光亮的窗边展开。观察写满了书页。", onText);
}
const { startHost } = await import(pathToFileURL(resolve(process.argv[2])).href);
await startHost({ publicKey: readFileSync(issuer), models: { catalog: () => [row],
  validate: (_space, _actor, ref) => ref.providerId === row.providerId && ref.modelId === row.modelId,
  execute } });
