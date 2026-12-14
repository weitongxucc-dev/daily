import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { openMessageSource, workbenchWindow } from "./main-window.mjs";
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
  assert.deepEqual(initial.loops, []);
  assert.deepEqual(initial.assistants.map(a => a.name), ["研究助手", "写作助手", "资料归档员"]);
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
  const shot = async name => {
    if (process.env.DAILY_JOURNEY_REPORT)
      await page.screenshot({ path: join(process.env.DAILY_JOURNEY_REPORT, name + ".png"), animations: "disabled" });
  };
  stage = "从私信派活";
  await page.locator('#rail [data-id="chat"]').click();
  await main.getByRole("button", { name: "按职责找助手" }).waitFor();
  await shot("daily-start");
  await page.locator("#side").getByRole("button", { name: new RegExp(assistant.name) }).first().click();
  await main.getByRole("textbox", { name: "消息或任务要求" }).fill("请整理周五读书会笔记。小林带书，阿文准备茶点。");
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
    assert.deepEqual(state.loops, []);
    const msg = main.locator("#msg-" + reply.id);
    await msg.getByRole("button", {name:"更多", exact:true}).click();
    await page.locator("#messageMenu").getByRole("button", {name:"打开正文", exact:true}).click();
    await page.locator("#readerDock").locator(".reader-version").getByText("第 " + version + " 稿", { exact: true }).waitFor();
    assert.match(await page.locator("#readerDock").locator("#documentPreview").innerText(), /周五读书会笔记/);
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
      await page.locator("#readerDock").getByRole("link", { name: "下载 Markdown" }).click();
      const download = await app.evaluate(() => globalThis.journeyDownload);
      assert.equal(download.status, "completed");
      assert.equal(new URL(download.url).pathname, "/files/" + doc.id);
      const exported = readFileSync(path, "utf8");
      assert.ok(exported.includes("补充集合时间为下午两点"));
      checkpoint(stage, { doc: doc.id, version });
      stage = "原私信阅读第 2 稿";
    }
    await shot("reply-v" + version);
    checkpoint(stage, { channel: room.id, origin: task.origin, session: task.id, reply: reply.id, doc: doc.id, version, items: 0 });
    await page.locator("#readerDock").locator('[data-act="reader.close"]').first().click();
    if (version === 1) {
      stage = "在同一会话补充要求";
      await openMessageSource(page, msg);
      await main.getByRole("textbox", { name: "补充要求" }).fill("补充集合时间为下午两点。");
      await main.getByRole("button", { name: "提交补充", exact: true }).click();
      await main.getByRole("button", { name: "回原消息", exact: true }).click();
    }
  }
  stage = "按需添加 FDE 企业交付小队";
  await page.locator('#rail [data-id="members"]').click();
  await page.getByRole("searchbox", { name: "搜索助手、团队", exact: true }).fill("FDE");
  const offers = page.locator("#mkOffers");
  await offers.getByText("FDE 企业交付小队", { exact: true }).waitFor();
  for (const role of ["诊断参谋（总控）", "取证与数据助手", "研发交付助手", "审查与验收助手"])
    await offers.getByText(role, { exact: true }).waitFor();
  await page.getByRole("tab", { name: /单个助手/ }).click();
  await offers.getByText("审查与验收助手", { exact: true }).waitFor();
  assert.equal(await offers.locator(".mk-role-card").count(), 4);
  await page.getByRole("tab", { name: /助手团/ }).click();
  await offers.getByText("FDE 企业交付小队", { exact: true }).waitFor();
  await shot("optional-fde");
  await offers.getByRole("button", { name: "添加", exact: true }).click();
  await dialog.getByLabel("助手引擎").selectOption("local");
  await dialog.getByRole("button", { name: "添加到空间", exact: true }).click();
  await offers.getByText("已添加", { exact: true }).waitFor();
  await shot("fde-added");
  const added = await h.snapshot();
  const roles = added.assistants.filter(a => a.marketRole);
  assert.deepEqual(roles.map(a => a.marketRole).sort(), ["fde-delivery", "fde-evidence", "fde-lead", "fde-review"]);
  assert.ok(roles.every(a => a.engine === "local"));
  await h.command("assistant.installMarket", { kind: "team", id: "fde", engine: "codex" });
  assert.deepEqual((await h.snapshot()).assistants, added.assistants);
  checkpoint(stage, { roles: roles.length, sessions: added.tasks.length });

  stage = "自定义助手和原私信在宿主重启后保留";
  const custom = await h.command("assistant.save", { name: "读书会秘书", role: "收集书单", engine: "codex",
    fieldActions: ["collect"], expectedRevision: 0, confirmFieldActions: ["collect"] });
  const before = await h.snapshot();
  await app.close();
  app = null;
  await h.stop();
  await h.start();
  const restored = await h.snapshot();
  assert.equal(restored.id, initial.id);
  assert.deepEqual(restored.assistants, before.assistants);
  assert.deepEqual(restored.assistants.find(a => a.id === custom).fieldActions, ["collect"]);
  assert.deepEqual(restored.channels.find(c => c.id === room.id).messages,
    before.channels.find(c => c.id === room.id).messages);
  assert.equal(restored.tasks.length, 1);
  assert.equal(restored.tasks[0].origin, previous);
  assert.equal(restored.tasks[0].versions.length, 2);
  assert.equal(restored.items.length, 0);
  assert.deepEqual(restored.loops, []);
  checkpoint(stage, { assistants: restored.assistants.length, origin: previous, items: 0, loops: 0 });
  assert.deepEqual(errors, []);
  console.log("PASS 私信派活、读书会笔记原话题追问、读第 2 稿、选装 FDE 与重启恢复，正式事项和问题闭环始终为零");
} catch (error) {
  await captureFailure(page, stage);
  throw error;
} finally {
  try { await app?.close(); } finally { await h.close(); }
}
