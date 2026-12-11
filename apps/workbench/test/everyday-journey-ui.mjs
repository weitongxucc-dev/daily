import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { host, until } from "./network-fixture.mjs";
import { captureFailure, checkpoint } from "./journey-receipt.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const cwd = fileURLToPath(new URL("../", import.meta.url));
const h = await host("everyday", "127.0.0.1", join(dirname(binary), "resources/app/host.mjs"));
let app, page, stage = "从空白资料开始";
try {
  const initial = await h.snapshot();
  assert.equal(initial.tasks.length, 0);
  assert.equal(initial.items.length, 0);
  const assistant = initial.assistants.find(a => a.engine === "local");
  const room = initial.channels.find(c => c.assistantId === assistant.id);
  checkpoint(stage, { space: initial.id, items: 0, sessions: 0 });
  app = await _electron.launch({ executablePath: binary, cwd, args: ["--disable-gpu", "--user-data-dir=" + join(h.folder, "desktop")],
    env: { ...process.env, DAILY_WORKBENCH_PORT: new URL(h.base).port, DAILY_WORKBENCH_DATA: h.folder } });
  assert.equal(await app.evaluate(({ app }) => app.isPackaged), true);
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(12000);
  stage = "正式主窗与状态岛核对本机 IPC";
  const keys = await page.evaluate(() => window.dailyDesktopKeys.windowShortcut());
  assert.equal(keys.key, "Control+Alt+D");
  const visible = await page.evaluate(() => window.dailyIslandSettings.visible());
  assert.equal(typeof visible, "boolean");
  const islandWindow = await until(() => app.windows().find(w => w.url() === h.base + "/island.html"), Boolean);
  assert.equal(await islandWindow.evaluate(() => window.dailyIsland.visible()), visible);
  // A fresh profile has never opened a Notepad draft. The native review service
  // returns this domain error only after authorizing the main workbench caller.
  await assert.rejects(page.evaluate(space => window.miraDeskReview.preview(space, crypto.randomUUID()), initial.id),
    /请先用记事本打开这份资料/);
  checkpoint(stage, { islandEnabled: visible });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const main = page.locator("#main"), dialog = page.locator("#dialog");
  stage = "从私信派活";
  await page.locator('#rail [data-id="chat"]').click();
  await page.locator("#side").getByRole("button", { name: new RegExp(assistant.name) }).first().click();
  await main.getByRole("textbox", { name: "消息或任务要求" }).fill("请整理明天的现场待确认事项。");
  await main.getByRole("button", { name: "发送", exact: true }).click();
  let previous;
  for (const version of [1, 2]) {
    stage = "原私信阅读第 " + version + " 稿";
    await until(async () => (await h.snapshot()).tasks.find(t => t.channel === room.id)?.versions.length, n => n === version);
    const state = await h.snapshot();
    assert.equal(state.tasks.length, 1);
    const task = state.tasks[0];
    if (previous) assert.equal(task.origin, previous);
    previous = task.origin;
    const doc = state.docs.find(d => d.id === task.versions.at(-1));
    const reply = state.channels.find(c => c.id === room.id).messages.find(m => m.reply === task.origin && m.artifact === doc.id);
    assert.ok(reply);
    assert.equal(state.items.length, 0);
    const msg = main.locator("#msg-" + reply.id);
    await msg.locator('[data-act="doc"][data-id="' + doc.id + '"]').first().click();
    await dialog.locator(".docmeta").getByText("第 " + version + " 稿", { exact: false }).waitFor();
    assert.match(await dialog.locator("#documentPreview").innerText(), /现场待确认事项/);
    if (version === 2) {
      stage = "从第 2 稿下载 Markdown";
      const path = join(h.folder, "accepted-v2.md");
      await app.evaluate(({ session }, target) => {
        globalThis.journeyDownload = new Promise(resolve => {
          const timer = setTimeout(() => resolve({ status: "timeout" }), 10000);
          session.defaultSession.once("will-download", (_event, item) => {
            item.setSavePath(target);
            const url = item.getURL();
            item.once("done", (_event, status) => { clearTimeout(timer); resolve({ url, status }); });
          });
        });
      }, path);
      await dialog.getByRole("link", { name: "下载 Markdown" }).click();
      const download = await app.evaluate(() => globalThis.journeyDownload);
      assert.equal(download.status, "completed");
      assert.equal(new URL(download.url).pathname, "/files/" + doc.id);
      const exported = readFileSync(path, "utf8");
      assert.ok(exported.includes("补充记录尚待现场确认的部分"));
      checkpoint(stage, { doc: doc.id, version });
      stage = "原私信阅读第 2 稿";
    }
    if (process.env.DAILY_JOURNEY_REPORT) await page.screenshot({ path: join(process.env.DAILY_JOURNEY_REPORT, "reply-v" + version + ".png") });
    checkpoint(stage, { channel: room.id, origin: task.origin, session: task.id, reply: reply.id, doc: doc.id, version, items: 0 });
    await dialog.locator('[data-act="dismiss"]').first().click();
    if (version === 1) {
      stage = "在同一会话补充要求";
      await msg.getByRole("button", { name: "查看工作会话" }).click();
      await main.getByRole("textbox", { name: "补充要求" }).fill("补充记录尚待现场确认的部分。");
      await main.getByRole("button", { name: "提交补充", exact: true }).click();
      await main.getByRole("button", { name: "回原消息", exact: true }).click();
    }
  }
  assert.deepEqual(errors, []);
  console.log("PASS 私信派活、原话题阅读、补充后读第 2 稿，正式事项始终为零");
} catch (error) {
  await captureFailure(page, stage);
  throw error;
} finally {
  try { await app?.close(); } finally { await h.close(); }
}
