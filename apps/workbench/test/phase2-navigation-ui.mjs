import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { complete, makeTask } from "../model.mjs";
import { synchronizePrivacy } from "../privacy.mjs";
import { host } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";

const baseline = process.argv.includes("--baseline");
const binary = process.env.MIRADESK_TEST_EXE;
const electron = binary || process.env.DAILY_TEST_SOURCE_ELECTRON;
assert.ok(electron, "请设置 MIRADESK_TEST_EXE 或 DAILY_TEST_SOURCE_ELECTRON");
const cwd = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.DAILY_NAVIGATION_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
// Workbench preloads the discovery list. Point both scanners at an empty test location.
const scanRoot = join(tmpdir(), "daily-nav-scans-" + crypto.randomUUID());
process.env.DAILY_WORKBENCH_CLAUDE_SESSIONS_ROOT = join(scanRoot, "claude");
process.env.DAILY_WORKBENCH_CODEX_SESSIONS_ROOT = join(scanRoot, "codex");
const h = await host("navigation", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
let app, page, guest;
const q = selector => page.locator(selector);
const rail = id => q('#rail [data-id="' + id + '"]');
const switcher = () => q('#rail [data-act="spaces"]');
const visibleAction = op => q('[data-act="' + op + '"]:visible').first();
const byName = name => page.getByRole("button", { name, exact: true });
const reader = () => q("#readerDock");
const scroll = () => reader().locator(".reader-scroll");
const all = async () => (await (await fetch(h.base + "/api/state")).json()).spaces;
async function switchTo(id) {
  await switcher().press("Enter");
  await q('.space-menu-results [data-space-id="' + id + '"]').click();
  await page.waitForFunction(id => localStorage.space === id, id);
}
function stateCommand(space, op, params) {
  return h.command(op, { ...params, space });
}
function repo(scope, text) {
  const path = join(h.folder, scope, "同名工作目录");
  mkdirSync(path, { recursive: true });
  const git = (...args) => execFileSync("git", ["-C", path, "-c", "user.name=Daily QA",
    "-c", "user.email=fixture@local.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null",
    ...args], { windowsHide: true, encoding: "utf8" }).trim();
  git("init", "--quiet");
  const file = join(path, "记录.md");
  writeFileSync(file, text);
  git("add", ".");
  git("commit", "--quiet", "-m", "Fixture snapshot");
  writeFileSync(file, text + " 未提交");
  return { path, commit: git("rev-parse", "HEAD") };
}
async function bindRepo(repository, failFirst = false) {
  await rail("workspace").click();
  await visibleAction("repository").click();
  const path = page.getByLabel("Git 仓库绝对路径");
  if (failFirst) {
    await path.fill(join(h.folder, "缺失目录"));
    await byName("绑定快照").click();
    await q("#modalForm [role=alert]").waitFor();
    await shot("07-invalid-path");
  }
  await path.fill(repository.path);
  await byName("绑定快照").click();
  await q("#dialog").waitFor({ state: "hidden" });
  await byName("同名工作目录").click();
  await byName("记录.md").click();
  assert.match(await q(".df-workspace").innerText(), new RegExp("已绑定提交 " + repository.commit.slice(0, 9)));
  assert.doesNotMatch(await q("#dfPreview").innerText(), /未提交/);
}
const shot = async name => {
  if (shots) await page.screenshot({ path: join(shots, name + ".png"), animations: "disabled" });
};
async function theme(name) {
  await q('[data-act="desk.theme"]:visible').first().click();
  await q('#dialog [data-act="desk.color"][data-id="' + name + '"]').click();
  assert.equal(await q("html").getAttribute("data-theme"), name);
}
async function launch() {
  app = await _electron.launch({
    cwd, executablePath: electron,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "profile")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port },
  });
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(10000);
  await switcher().waitFor();
}

try {
  const alpha = await h.snapshot();
  const beta = await h.command("space.create", { name: alpha.name });
  await launch();
  await page.setViewportSize({ width: 1450, height: 900 });
  await theme("light");
  await shot("01-general-desktop-light");
  if (baseline) {
    await rail("loops").waitFor();
    await rail("graph").waitFor();
  } else {
    assert.deepEqual((await q("#rail .railitem").evaluateAll(items => items.map(row => row.dataset.id))).slice(0, 3),
      ["chat", "members", "docs"]);
    assert.equal(await rail("loops").count(), 0);
    assert.equal(await rail("graph").count(), 0);
  }
  await switcher().press("Enter");
  await q(".space-menu").waitFor();
  await q(".space-menu input").fill(alpha.name);
  assert.equal(await q(".space-menu-results button").count(), 2);
  await shot("02-space-picker-desktop");
  if (!baseline) {
    const labels = await q(".space-menu-results button").allTextContents();
    for (const id of [alpha.id, beta]) assert.ok(labels.some(text => text.includes(id.slice(0, 8))));
    await q(".space-menu input").press("Enter");
    assert.equal(await q(".space-menu-results button").first().evaluate(node => node === document.activeElement), true);
    assert.equal(await page.evaluate(() => localStorage.space), alpha.id);
    await page.keyboard.press("ArrowDown");
    assert.equal(await q(".space-menu-results button").last().evaluate(node => node === document.activeElement), true);
  }
  await page.keyboard.press("Escape");
  await q(".space-menu").waitFor({ state: "detached" });
  assert.equal(await switcher().evaluate(node => node === document.activeElement), true);
  await theme("dark");
  await page.setViewportSize({ width: 760, height: 840 });
  await shot("03-general-narrow-dark");
  await switcher().press("Enter");
  await q(".space-menu input").fill(alpha.name);
  const menu = await q(".space-menu").boundingBox();
  assert.ok(menu && menu.x >= 0 && menu.x + menu.width <= 760);
  await shot("04-space-picker-narrow");
  await q(".space-menu input").press("Escape");
  if (!baseline) {
    const box = await q("#rail").boundingBox();
    assert.ok(box && box.width < 150);
    await page.setViewportSize({ width: 1450, height: 900 });
    await theme("light");
    await visibleAction("desk.more").click();
    await byName("显示现场工具").click();
    await rail("loops").waitFor();
    await rail("graph").waitFor();
    await visibleAction("desk.more").click();
    await byName("隐藏现场工具").click();
    assert.equal(await rail("loops").count(), 0);

    const repoA = repo("甲", "甲方固定提交内容");
    const repoB = repo("乙", "乙方固定提交内容");
    const member = await stateCommand(alpha.id, "member.save", { name: "回归用成员", role: "member" });
    const root = await stateCommand(alpha.id, "message.post", {
      channel: alpha.channels[0].id, text: "甲方独立话题",
    });
    const workspace = await stateCommand(alpha.id, "filedesk.workspace", { title: "观察资料" });
    const doc = await stateCommand(alpha.id, "filedesk.file", { workspace, path: "回归正文.md", body:
      "# 甲方正文\n\n" + Array.from({ length: 70 }, (_, i) => "第 " + (i + 1) + " 段甲方独有的正文。").join("\n\n") });
    await stateCommand(alpha.id, "message.post", { channel: alpha.channels[0].id, text: "带正文的回复", reply: root, docs: [doc] });
    await stateCommand(beta, "loop.create", { title: "专业空间既有闭环" });

    await app.close();
    app = undefined;
    await h.stop();
    const database = join(h.folder, "workspace.json");
    const data = JSON.parse(readFileSync(database, "utf8"));
    const seeded = data.spaces.find(space => space.id === alpha.id);
    const task = makeTask(seeded, seeded.channels[0], seeded.assistants[0], "验收显式转事项");
    complete(seeded, task, "样本文稿", [{ path: "转事项样本.md", text: "固定稿次样本" }]);
    const untracked = makeTask(seeded, seeded.channels[0], seeded.assistants[0], "访客查看的未转换会话");
    complete(seeded, untracked, "访客可见的独立文稿");
    synchronizePrivacy(seeded);
    writeFileSync(database, JSON.stringify(data));
    await h.start({ reusePort: true });
    await launch();
    await page.setViewportSize({ width: 1450, height: 900 });

    await bindRepo(repoA, true);
    await q("#dfPreview").getByText("甲方固定提交内容", { exact: true }).waitFor();
    await shot("08-repaired-bound-commit");
    await rail("chat").click();
    const rootMessage = q("#msg-" + root);
    await rootMessage.hover();
    await rootMessage.getByRole("button", { name: "在话题中回复" }).click();
    await q("#threadReply").fill("只留在甲方的草稿");
    await q('.threadpane [data-act="doc"][data-id="' + doc + '"]').click();
    await reader().getByText("第 35 段甲方独有的正文。", { exact: true }).waitFor();
    await scroll().hover();
    await page.mouse.wheel(0, 720);
    await page.waitForFunction(() => document.querySelector("#readerDock .reader-scroll").scrollTop > 350);
    const readingTop = await scroll().evaluate(node => node.scrollTop);
    await shot("09-alpha-topic-before-switch");

    await switchTo(beta);
    assert.doesNotMatch(await q("body").innerText(), /甲方独有|甲方独立话题|甲方的草稿/);
    await reader().waitFor({ state: "hidden" });
    await visibleAction("desk.more").click();
    await byName("全局搜索").click();
    await q("#query").fill("甲方独立话题");
    await q("#results").getByText("没有匹配记录").waitFor();
    await q('#dialog [data-act="dismiss"]').first().click();
    await rail("loops").click();
    await page.getByText("专业空间既有闭环", { exact: true }).first().waitFor();
    await q('[data-act="fde.stage"][data-id="collect"]').click();
    await q('[data-act="fde.stage"][data-id="collect"][aria-current="step"]').waitFor();
    await page.reload();
    await page.getByText("专业空间既有闭环", { exact: true }).first().waitFor();
    await q('[data-act="fde.stage"][data-id="collect"][aria-current="step"]').waitFor();
    await rail("graph").waitFor();
    await shot("05-professional-deep-link");
    await bindRepo(repoB);
    await q("#dfPreview").getByText("乙方固定提交内容", { exact: true }).waitFor();
    await shot("10-beta-same-name-repo");

    await switchTo(alpha.id);
    assert.equal(await q("#threadReply").inputValue(), "只留在甲方的草稿");
    await reader().getByText("第 35 段甲方独有的正文。", { exact: true }).waitFor();
    await page.waitForFunction(top => Math.abs(document.querySelector("#readerDock .reader-scroll").scrollTop - top) < 130, readingTop);
    await shot("11-alpha-restored");
    await app.close();
    app = undefined;
    await h.stop();
    await h.start({ reusePort: true });
    await launch();
    assert.equal(await q("#threadReply").inputValue(), "只留在甲方的草稿");
    await reader().getByText("第 35 段甲方独有的正文。", { exact: true }).waitFor();
    await page.waitForFunction(top => Math.abs(document.querySelector("#readerDock .reader-scroll").scrollTop - top) < 130, readingTop);
    await shot("12-process-restart-restored");
    await rail("workspace").click();
    await q(".df-workspace").getByText("已绑定提交 " + repoA.commit.slice(0, 9), { exact: true }).waitFor();
    await byName("记录.md").click();
    await q("#dfPreview").getByText("甲方固定提交内容", { exact: true }).waitFor();
    await shot("16-repo-restored-after-restart");

    assert.equal(((await h.snapshot()).items || []).length, 0);
    await rail("tasks").click();
    await page.getByText("验收显式转事项", { exact: true }).first().click();
    const track = q('[data-act="plan.fromTask"][data-id="' + task.id + '"]:visible').first();
    await track.click();
    await q("#dialog").getByText("来源 工作频道 · 第 1 稿", { exact: true }).waitFor();
    await shot("13-confirm-conversion");
    await byName("创建事项").click();
    await q("#dialog").getByText("转为事项时的第 1 稿", { exact: true }).waitFor();
    const items = (await h.snapshot()).items;
    assert.equal(items.length, 1);
    assert.equal(items[0].sourceSession.doc, task.versions[0]);
    const itemId = await h.command("item.trackTask", { task: task.id, doc: task.versions[0] });
    assert.equal(itemId, items[0].id);
    assert.equal((await h.snapshot()).items.length, 1);
    await q('#dialog [data-act="dismiss"]').first().click();
    await q('#rail [data-act="settings"]').click();
    await visibleAction("ops.devices").click();
    await q("#dialog").getByText(/文件与会话继续保存在宿主/).waitFor();
    await shot("14-device-scope");
    await q('#dialog [data-act="dismiss"]').first().click();

    const pair = await fetch(h.base + "/api/pairing", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ space: alpha.id, member, label: "合成回归设备" }),
    });
    assert.equal(pair.status, 200);
    const invitation = await pair.json();
    const opened = app.waitForEvent("window");
    await app.evaluate(({ BrowserWindow, session }, url) => {
      const profile = session.fromPartition("nav-scope-regression");
      profile.setCertificateVerifyProc((request, callback) => callback(request.hostname === "127.0.0.1" ? 0 : -3));
      const win = new BrowserWindow({ webPreferences: { session: profile } });
      void win.loadURL(url);
    }, invitation.url);
    guest = await opened;
    await guest.getByLabel("本机显示的配对码").fill(invitation.code);
    await guest.getByRole("button", { name: "连接", exact: true }).click();
    await guest.locator("#draft").fill("降权前尚未发送的草稿");
    await guest.locator('#rail [data-act="spaces"]').press("Enter");
    await guest.getByText(/设备已获本空间授权/).waitFor();
    assert.equal(await guest.locator(".space-menu [data-space-id]").count(), 1);
    await stateCommand(alpha.id, "member.save", { id: member, name: "回归用成员", role: "viewer" });
    await guest.locator(".space-menu").waitFor({ state: "detached" });
    assert.doesNotMatch(await guest.locator("body").innerText(), /乙方固定提交内容|降权前尚未发送的草稿/);
    await guest.locator('#rail [data-id="tasks"]').click();
    await guest.getByText("访客查看的未转换会话", { exact: true }).first().click();
    await guest.locator("#main").getByText("访客查看的未转换会话", { exact: true }).first().waitFor();
    assert.equal(await guest.locator('[data-act="plan.fromTask"]:visible').count(), 0);
    assert.equal(((await all()).find(space => space.id === beta).items || []).length, 0);
    if (shots) await guest.screenshot({ path: join(shots, "15-downgraded-device.png"), animations: "disabled" });
  }
  console.log(JSON.stringify({ baseline, packaged: Boolean(binary), spaces: [alpha.id, beta] }));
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
