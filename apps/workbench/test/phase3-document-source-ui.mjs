import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { complete, initial, makeTask, runCommand } from "../model.mjs";
import { synchronizePrivacy } from "../privacy.mjs";
import { host } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";

const baseline = process.argv.includes("--baseline");
const binary = process.env.MIRADESK_TEST_EXE;
const electron = binary || process.env.DAILY_TEST_SOURCE_ELECTRON;
assert.ok(electron, "请设置 MIRADESK_TEST_EXE 或 DAILY_TEST_SOURCE_ELECTRON");
const cwd = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.DAILY_PHASE3_SOURCE_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const scanRoot = join(tmpdir(), "daily-phase3-empty-" + crypto.randomUUID());
process.env.DAILY_WORKBENCH_CLAUDE_SESSIONS_ROOT = join(scanRoot, "claude");
process.env.DAILY_WORKBENCH_CODEX_SESSIONS_ROOT = join(scanRoot, "codex");
const h = await host("doc-source", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
let app, page, guest;
const q = selector => page.locator(selector);
const reader = () => q("#readerDock");
const rail = id => q('#rail [data-id="' + id + '"]');
const choose = () => reader().getByLabel("切换文件");
const fileVersions = () => reader().getByLabel("查看同一文件的其他稿次");
const at = (scope, doc, index) => q(scope + ' [data-act="doc"][data-id="' + doc + '"][data-file-index="' + index + '"]').first();
const shot = async name => {
  if (shots && page && !page.isClosed()) await page.screenshot({ path: join(shots, name + ".png"), animations: "disabled" });
};
const rowA = { path: "甲组/科学的春天.md", text: "# 甲组独有正文\n\n观察时先记温度。" };
const rowB = { path: "乙组/科学的春天.md", text: "# 乙组固定旧稿\n\n" + Array.from({ length: 54 }, (_, i) =>
  "乙组原始记录第 " + (i + 1) + " 段。").join("\n\n") };
const rowB2 = { path: rowB.path, text: "# 乙组独立新稿\n\n新稿仅用于区分版本。" };

try {
  await h.stop();
  const data = initial();
  const a = data.spaces[0], channel = a.channels[0], bot = a.assistants[0];
  const b = runCommand(data, "space.create", { name: a.name });
  const root = runCommand(data, "message.post", { space: a.id, channel: channel.id, text: "《科学的春天》写作话题" });
  const reply = runCommand(data, "message.post", { space: a.id, channel: channel.id, text: "请核对两组旧稿", reply: root });
  const run = makeTask(a, channel, bot, "春天观察交付", [], channel.messages.find(row => row.id === reply));
  complete(a, run, "交付说明与正文不同", [rowA, rowB]);
  complete(a, run, "第二次交付说明", [rowB2, rowA]);
  const [old, next] = run.versions;
  const receipt = channel.messages.find(msg => msg.artifact === old).id;
  for (const space of data.spaces) synchronizePrivacy(space);
  writeFileSync(join(h.folder, "workspace.json"), JSON.stringify(data));
  await h.start();
  app = await _electron.launch({ cwd, executablePath: electron,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "profile")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(10000);
  await q("#draft").waitFor();
  await page.setViewportSize({ width: 1450, height: 900 });
  const file = () => q('#dfResults [data-act="files.open"][data-id="' + old + '"]');
  async function fromLibrary() {
    await rail("docs").click();
    await q("#dfLibraryQuery").fill("春天观察");
    await file().press("Enter");
    await choose().selectOption("1");
    await reader().getByRole("heading", { name: "乙组固定旧稿" }).waitFor();
  }
  const origin = () => q("#msg-" + root);
  await origin().hover();
  await origin().getByRole("button", { name: "在话题中回复" }).click();
  await q("#threadReply").fill("谨慎保留的未发批注草稿");
  await at(".threadpane", old, 1).click();
  await reader().getByRole("heading", { name: "乙组固定旧稿" }).waitFor();
  await shot("01-topic-reader-desktop");
  await reader().getByRole("button", { name: "关闭预览" }).click();
  await fromLibrary();
  await shot("02-library-reader-desktop");
  if (baseline) {
    await reader().locator(".reader-controls > summary").click();
    await reader().getByRole("button", { name: "打开来源会话" }).click();
    await q("#main").getByRole("heading", { name: "春天观察交付" }).waitFor();
    await shot("03-source-desktop");
  }
  async function visitSource(name) {
    await reader().getByRole("button", { name: "定位交付消息" }).click();
    const message = q("#thread-msg-" + receipt);
    await message.waitFor();
    await page.waitForFunction(id => document.activeElement?.id === "thread-msg-" + id, receipt);
    assert.equal(await q(".threadpane").getAttribute("data-root"), root);
    assert.equal(await q("#threadReply").inputValue(), "谨慎保留的未发批注草稿");
    await shot(name);
    await q("#inspect").getByRole("button", { name: "返回稿件" }).press("Enter");
    await reader().getByRole("heading", { name: "乙组固定旧稿" }).waitFor();
    assert.equal(await choose().inputValue(), "1");
    assert.equal(await fileVersions().inputValue(), old);
    assert.equal(await q("#dfLibraryQuery").inputValue(), "春天观察");
  }
  if (!baseline) {
    const reading = reader().locator(".reader-scroll");
    await reading.hover();
    await page.mouse.wheel(0, 600);
    await page.waitForFunction(() => document.querySelector("#readerDock .reader-scroll").scrollTop > 350);
    const start = await reading.evaluate(node => node.scrollTop);
    await visitSource("03-source-desktop");
    await page.waitForFunction(top => Math.abs(document.querySelector("#readerDock .reader-scroll").scrollTop - top) < 120, start);
    await fileVersions().selectOption(next);
    await reader().getByRole("heading", { name: "乙组独立新稿" }).waitFor();
    assert.equal(await choose().inputValue(), "0");
    await fileVersions().selectOption(old);
    await reader().getByRole("heading", { name: "乙组固定旧稿" }).waitFor();
    assert.equal(await choose().inputValue(), "1");
  }
  await page.setViewportSize({ width: 760, height: 850 });
  if (baseline) await fromLibrary();
  await shot("04-library-reader-narrow");
  if (baseline) {
    await reader().locator(".reader-controls > summary").click();
    await reader().getByRole("button", { name: "打开来源会话" }).click();
    await q("#main").getByRole("heading", { name: "春天观察交付" }).waitFor();
    await shot("05-source-narrow");
  } else {
    await visitSource("05-source-narrow");
    await shot("06-return-narrow");
    await reader().getByRole("button", { name: "关闭预览" }).press("Enter");
    await page.waitForFunction(id => document.activeElement?.dataset.id === id, old);
    assert.equal(await q("#dfLibraryQuery").inputValue(), "春天观察");
  }
  console.log(JSON.stringify({ baseline, packaged: Boolean(binary), source: receipt, otherSpace: b, versions: [old, next] }));
} catch (error) {
  await shot("failed").catch(() => {});
  throw error;
} finally {
  try {
    try { await guest?.close(); }
    finally { await app?.close(); }
  } finally {
    for (let attempt = 0; ; attempt++) {
      try { await h.close(); break; }
      catch (error) {
        if (attempt === 3 || !["EPERM", "EBUSY"].includes(error.code)) throw error;
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }
  }
}
