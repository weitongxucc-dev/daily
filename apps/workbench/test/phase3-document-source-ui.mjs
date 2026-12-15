import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { complete, initial, makeTask, runCommand } from "../model.mjs";
import { fileDeskCommand } from "../file-desk.mjs";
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
  const other = data.spaces.find(space => space.id === b);
  const oldFile = body => ({ id: crypto.randomUUID(), title: "同名旧稿.md", body, created: new Date().toISOString() });
  const publicA = oldFile("# 甲方遗留公开稿");
  const publicB = oldFile("# 乙方遗留公开稿");
  const privateA = oldFile("# 旧私信仅所有者可读");
  a.docs.push(publicA, privateA);
  other.docs.push(publicB);
  const dm = a.channels.find(row => row.assistantId === bot.id);
  dm.messages.push({ id: crypto.randomUUID(), at: new Date().toISOString(), author: "我", body: "迁移前的附件", docs: [privateA.id] });
  const owner = { id: "owner", name: "合成所有者", role: "owner" };
  const fixtureDir = space => {
    const workspace = fileDeskCommand(space, owner, "filedesk.workspace", { title: "同名课堂资料" });
    const doc = fileDeskCommand(space, owner, "filedesk.file", { workspace, path: "观察/课堂笔记.md",
      body: "# " + (space === a ? "甲方工作区文件" : "乙方工作区文件") });
    return { workspace, doc };
  };
  const workA = fixtureDir(a), workB = fixtureDir(other);
  const root = runCommand(data, "message.post", { space: a.id, channel: channel.id, text: "《科学的春天》写作话题" });
  const reply = runCommand(data, "message.post", { space: a.id, channel: channel.id, text: "请核对两组旧稿", reply: root });
  const run = makeTask(a, channel, bot, "春天观察交付", [], channel.messages.find(row => row.id === reply));
  complete(a, run, "交付说明与正文不同", [rowA, rowB]);
  complete(a, run, "第二次交付说明", [rowB2, rowA]);
  const [old, next] = run.versions;
  const receipt = channel.messages.find(msg => msg.artifact === old).id;
  assert.ok(data.spaces.every(space => !space.privacyVersion));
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
    assert.equal(await message.evaluate(node => getComputedStyle(node).outlineStyle), "solid");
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

    await page.setViewportSize({ width: 1450, height: 900 });
    const rootFile = id => q('#dfResults [data-act="files.open"][data-id="' + id + '"]');
    await q("#dfLibraryQuery").fill("同名旧稿");
    const initialState = await h.snapshot();
    assert.equal(initialState.privacyVersion, 1);
    assert.equal(initialState.docs.find(d => d.id === privateA.id).privateOwner, "owner");
    await rootFile(publicA.id).click();
    await reader().getByRole("heading", { name: "甲方遗留公开稿" }).waitFor();
    assert.equal(await reader().locator(".reader-version").innerText(), "v1");
    await reader().getByRole("button", { name: "关闭预览" }).click();

    let seen, resume;
    const requested = new Promise(resolve => { seen = resolve; });
    const release = new Promise(resolve => { resume = resolve; });
    const markOpened = req => req.method() === "POST" && req.url().endsWith("/api/command") &&
      req.postDataJSON()?.op === "filedesk.personal" && req.postDataJSON()?.params.id === publicA.id;
    const routeOpened = async route => {
      if (markOpened(route.request())) { seen(); await release; }
      await route.continue();
    };
    await page.route("**/api/command", routeOpened);
    const opened = page.waitForResponse(response => markOpened(response.request()));
    await rootFile(publicA.id).click();
    await requested;
    await rail("workspace").click();
    resume();
    assert.equal((await opened).status(), 200);
    await page.unroute("**/api/command", routeOpened);
    await reader().waitFor({ state: "hidden" });

    async function workspaceFile(w, heading, evidence) {
      await rail("workspace").click();
      await q('[data-act="files.work"][data-id="' + w.workspace + '"]').click();
      await q('[data-act="files.entry"][data-id="dir:观察"]').click();
      await q('[data-act="files.entry"][data-id="doc:' + w.doc + '"]').click();
      const detail = q('#dfPreview [data-act="files.open"]');
      await q("#dfPreview").getByText("空间目录 · 观察/课堂笔记.md · v1", { exact: true }).waitFor();
      await detail.press("Enter");
      await reader().getByRole("heading", { name: heading }).waitFor();
      await shot(evidence);
      await reader().getByRole("button", { name: "关闭预览" }).press("Enter");
      assert.equal(await detail.evaluate(node => node === document.activeElement), true);
    }
    async function switchTo(id) {
      await q('#rail [data-act="spaces"]').press("Enter");
      await q('.space-menu-results [data-space-id="' + id + '"]').click();
      await page.waitForFunction(space => localStorage.space === space, id);
    }
    await workspaceFile(workA, "甲方工作区文件", "07-workspace-file");
    await switchTo(b);
    await workspaceFile(workB, "乙方工作区文件", "08-same-name-other-space");
    assert.doesNotMatch(await q("body").innerText(), /甲方工作区文件|旧私信仅所有者可读/);
    await rail("docs").click();
    await q("#dfLibraryQuery").fill("同名旧稿");
    assert.equal(await rootFile(publicA.id).count(), 0);
    await rootFile(publicB.id).click();
    await reader().getByRole("heading", { name: "乙方遗留公开稿" }).waitFor();
    await reader().getByRole("button", { name: "关闭预览" }).click();
    await switchTo(a.id);
    await rail("workspace").click();
    await q('[data-act="files.entry"][data-id="doc:' + workA.doc + '"]').waitFor();

    const member = await h.command("member.save", { name: "合成配对身份", role: "member" });
    const invited = await fetch(h.base + "/api/pairing", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ space: a.id, member, label: "来源验收设备" }),
    });
    assert.equal(invited.status, 200);
    const { url, code } = await invited.json();
    const window = app.waitForEvent("window");
    await app.evaluate(({ BrowserWindow, session }, url) => {
      const profile = session.fromPartition("phase3-source-regression");
      profile.setCertificateVerifyProc((request, callback) => callback(request.hostname === "127.0.0.1" ? 0 : -3));
      const win = new BrowserWindow({ webPreferences: { session: profile }, width: 1380, height: 900 });
      void win.loadURL(url);
    }, url);
    guest = await window;
    await guest.getByLabel("本机显示的配对码").fill(code);
    await guest.getByRole("button", { name: "连接", exact: true }).click();
    await guest.locator("#draft").fill("旧角色草稿保密");
    const remoteSnapshot = await guest.evaluate(async ({ privateId, localId, otherSpace, otherId }) => {
      const file = (space, id) => fetch("/files/" + id + "?space=" + space).then(response => response.status);
      return {
        spaces: (await (await fetch("/api/state")).json()).spaces.map(space => space.id),
        privateFile: await file(localId, privateId),
        otherFile: await file(otherSpace, otherId),
      };
    }, { privateId: privateA.id, localId: a.id, otherSpace: b, otherId: publicB.id });
    assert.deepEqual(remoteSnapshot, { spaces: [a.id], privateFile: 404, otherFile: 404 });
    await guest.locator('#rail [data-id="docs"]').click();
    await guest.locator('#dfResults [data-act="files.open"][data-id="' + old + '"]').click();
    const guestReader = guest.locator("#readerDock");
    await guestReader.getByLabel("切换文件").selectOption("1");
    const unrelated = await h.command("message.post", { channel: channel.id, text: "另一个话题应继续未读" });
    const mailbox = async () => (await h.snapshot()).channels.find(row => row.id === channel.id).mailboxes?.["u:" + member]?.read || 0;
    const priorRead = await mailbox();
    const roomState = (await h.snapshot()).channels.find(row => row.id === channel.id);
    assert.ok(priorRead <= roomState.messages.findIndex(row => row.id === unrelated));
    await guestReader.getByRole("button", { name: "定位交付消息" }).click();
    await guest.getByRole("button", { name: "返回稿件" }).waitFor();
    // The workbench's normal visible-read delay is 350 ms.
    await new Promise(resolve => setTimeout(resolve, 600));
    assert.equal(await mailbox(), priorRead);
    await h.command("member.save", { id: member, name: "合成配对身份", role: "viewer" });
    await guest.getByRole("button", { name: "返回稿件" }).waitFor({ state: "detached" });
    assert.doesNotMatch(await guest.locator("body").innerText(), /甲方遗留公开稿|旧角色草稿保密|旧私信仅所有者可读/);
    assert.doesNotMatch(await guest.evaluate(() => JSON.stringify(localStorage)), /旧角色草稿保密/);
    if (shots) await guest.screenshot({ path: join(shots, "09-downgrade-clears-return.png"), animations: "disabled" });

    await fromLibrary();
    await h.command("message.withdraw", { channel: channel.id, id: root });
    await reader().getByRole("button", { name: "定位交付消息" }).click();
    await q("#toast").getByText("来源消息已撤回、删除或不可访问。", { exact: true }).waitFor();
    await reader().getByRole("heading", { name: "乙组固定旧稿" }).waitFor();
    await shot("10-source-unavailable");
    assert.equal(((await h.snapshot()).items || []).length, 0);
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
