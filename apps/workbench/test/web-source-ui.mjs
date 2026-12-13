// The Windows source renderer and real isolated host. Capture/reopen use the frozen desktop events.
import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { host, until } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE && resolve(process.env.MIRADESK_TEST_EXE);
const packagedHost = binary && join(dirname(binary), "resources", "app", "host.mjs");
if (binary) assert.ok(existsSync(binary) && existsSync(packagedHost), "请选择带包内宿主的 Windows 便携包");
const h = await host("web-source", "127.0.0.1", packagedHost);
const shots = process.env.DAILY_WEB_SOURCE_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const capture = { kind: "selection", title: "科学的春天 · 窗边观察", url: "https://school.example/report#sprouts",
  text: "嫩芽朝窗边生长。\n这句只作网页引文。", capturedAt: "2026-12-13T01:02:03.000Z" };
const link = { kind: "link", title: "课堂观察来源", url: "https://school.example/notes", text: "", capturedAt: capture.capturedAt };
let app, page, stage = "准备隔离工作台";
try {
  const space = await h.snapshot();
  const dm = space.channels.find(room => room.assistantId && room.privateOwner === "owner");
  const ids = space.assistants.filter(bot => bot.engine !== "local").map(bot => bot.id);
  const member = await h.command("member.save", { name: "合成阅读成员", role: "member" });
  const group = await h.command("team.create", { name: "春天取材组", assistants: ids, lead: ids[0], members: [member] });
  const root = await h.command("message.send", { channel: group, text: "科学的春天原话题" });
  const other = await h.command("space.create", { name: "隔离的第二空间" });
  const peer = await h.paired(member);
  const cwd = fileURLToPath(new URL("../", import.meta.url));
  app = await _electron.launch({ cwd, executablePath: binary || undefined,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "profile")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  if (binary) assert.equal(resolve(await app.evaluate(() => process.execPath)).toLowerCase(), binary.toLowerCase());
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 1470, height: 940 });
  const button = (where, label) => where.getByRole("button", { name: label, exact: true });
  const review = page.locator("[data-web-review]");
  const draft = page.locator("#draft"), thread = page.locator("#threadReply");
  const openRoom = id => page.locator('#side [data-id="' + id + '"]').first().click();
  async function switchSpace(id) {
    await page.locator('#rail [data-act="spaces"]').click();
    const menu = page.getByRole("dialog", { name: "工作空间", exact: true });
    await menu.locator('.space-menu-results [data-space-id="' + id + '"]').last().click();
    await menu.waitFor({ state: "hidden" });
  }
  const emit = detail => page.evaluate(value => window.dispatchEvent(new CustomEvent("daily:web-source", { detail: value })), detail);
  const shot = async name => { if (shots) await page.screenshot({ path: join(shots, name + ".png") }); };
  const roomMessages = (state, id) => state.channels.find(channel => channel.id === id).messages;
  const preserved = "\n  我的原始草稿  \n";
  await openRoom(dm.id);

  stage = "核对位置、取消和草稿原字";
  await draft.fill(preserved);
  await emit(capture);
  await review.waitFor();
  assert.equal(await page.locator("#composer > [data-web-review]").count(), 1);
  assert.equal(await page.locator("dialog:modal").count(), 0);
  await review.getByText("作为引用资料，仅保存到对话。", { exact: true }).waitFor();
  await draft.fill(preserved + "核对时仍可编辑");
  await shot("review-near-composer");
  await button(review, "取消").click();
  assert.equal(await draft.inputValue(), preserved + "核对时仍可编辑");
  assert.equal(await page.locator(".web-source-chips").count(), 0);
  assert.equal(roomMessages(await h.snapshot(), dm.id).length, dm.messages.length);
  await draft.fill(preserved);
  await emit({ ...capture, url: "http://school.example/report" });
  await page.getByText("网页取材无效，请回原页重试。", { exact: true }).waitFor();
  for (const capturedAt of [capture.capturedAt, "2026-12-13T01:03:03.000Z"]) {
    await emit({ ...capture, capturedAt });
    await button(review, "加入草稿").click();
  }
  assert.equal(await page.locator("#composer .web-source-chips button").count(), 1);
  await page.reload();
  await page.locator("#composer .web-source-chips").waitFor();
  assert.equal(await draft.inputValue(), preserved);

  stage = "发送故障、重试和本地来源回查";
  const commandPath = "**/api/command";
  const failSend = route => route.request().postDataJSON()?.op === "message.post" ?
    route.fulfill({ status: 409, json: { error: "合成发送失败" } }) : route.continue();
  await page.route(commandPath, failSend);
  await button(page.locator("#composer"), "发送").click();
  await page.getByText("合成发送失败", { exact: true }).waitFor();
  assert.equal(await draft.inputValue(), preserved);
  assert.equal(await page.locator("#composer .web-source-chips button").count(), 1);
  assert.equal(roomMessages(await h.snapshot(), dm.id).length, dm.messages.length);
  await page.unroute(commandPath, failSend);
  await button(page.locator("#composer"), "发送").click();
  const sent = await until(h.snapshot, state => roomMessages(state, dm.id).some(message => message.webSources?.length));
  const direct = roomMessages(sent, dm.id).find(message => message.webSources?.length);
  assert.equal(direct.body, preserved);
  assert.equal(direct.webSources.length, 1);
  assert.equal(sent.tasks.length, 0);
  const snapshot = page.locator("#msg-" + direct.id + " .web-source-snapshot");
  await snapshot.locator("summary").click();
  await snapshot.getByText(capture.text, { exact: true }).waitFor();
  await page.evaluate(() => window.addEventListener("daily:web-reopen", event => {
    document.documentElement.dataset.reopenedWebTest = event.detail.url;
  }));
  await button(snapshot, "回到原网页").click();
  await page.waitForFunction(url => document.documentElement.dataset.reopenedWebTest === url, capture.url);
  await shot("fixed-source-snapshot");

  stage = "网页侧收起话题后仍恢复同一回复草稿";
  await openRoom(group);
  const origin = page.locator("#msg-" + root);
  await button(origin, "在话题中回复").click();
  await thread.fill(preserved);
  await button(page.locator("#inspect"), "关闭话题").click();
  await thread.waitFor({ state: "detached" });
  await emit({ ...link, threadId: "invalid-topic" });
  assert.equal(await review.count(), 0);
  await emit({ ...link, threadId: root });
  await review.getByText("春天取材组 · 话题 · 科学的春天原话题", { exact: true }).waitFor();
  await button(review, "取消").click();
  await thread.waitFor();
  assert.equal(await thread.inputValue(), preserved);
  await button(page.locator("#inspect"), "关闭话题").click();
  await emit({ ...link, threadId: root });
  await button(review, "加入草稿").click();
  await page.locator("#threadForm .web-source-chips").waitFor();
  assert.equal(await thread.inputValue(), preserved);
  assert.equal(await page.locator("#composer .web-source-chips").count(), 0);
  await switchSpace(other);
  assert.equal(await page.locator(".web-source-chips").count(), 0);
  await switchSpace(space.id);
  await openRoom(group);
  await button(origin, "在话题中回复").click();
  await page.locator("#threadForm .web-source-chips").waitFor();
  assert.equal(await thread.inputValue(), preserved);
  await shot("source-in-original-topic");
  await button(page.locator("#threadForm"), "回复").click();
  const stored = await until(h.snapshot, state => roomMessages(state, group).some(message => message.webSources?.length));
  const replied = roomMessages(stored, group).find(message => message.webSources?.length);
  assert.equal(replied.reply, root);
  assert.equal(replied.body, preserved);
  assert.equal(replied.webSources[0].text, "");

  stage = "切空间、撤权与重启";
  await emit({ ...capture, threadId: root });
  await review.waitFor();
  await switchSpace(other);
  await review.waitFor({ state: "detached" });
  assert.equal(await page.locator(".web-source-snapshot,.web-source-chips").count(), 0);

  const firstRead = (await peer.snapshot()).spaces[0];
  assert.equal(roomMessages(firstRead, group).find(message => message.id === replied.id).webSources[0].url, link.url);
  assert.equal(firstRead.channels.some(channel => channel.id === dm.id), false);
  const currentTeam = (await h.snapshot()).channels.find(channel => channel.id === group).team;
  await h.command("team.update", { id: group, name: "春天取材组", assistants: ids, lead: ids[0], members: [],
    expectedRevision: currentTeam.revision });
  assert.equal((await peer.snapshot()).spaces[0].channels.some(channel => channel.id === group), false);
  assert.deepEqual(errors, []);
  await app.close();
  app = undefined;
  await h.stop();
  await h.start();
  const persisted = await h.snapshot();
  assert.deepEqual(roomMessages(persisted, dm.id).find(message => message.id === direct.id).webSources, direct.webSources);
  assert.deepEqual(roomMessages(persisted, group).find(message => message.id === replied.id).webSources, replied.webSources);
  assert.equal(persisted.tasks.length, 0);
  assert.equal((persisted.items || []).length, 0);
  await h.command("message.withdraw", { channel: dm.id, id: direct.id });
  const withdrawn = roomMessages(await h.snapshot(), dm.id).find(message => message.id === direct.id);
  assert.equal(withdrawn.webSources, undefined);
  console.log((binary ? "Windows Daily.exe 与包内宿主" : "Windows 源码 Electron") +
    " 通过网页引用的草稿、话题锁、失败重试、跨空间、撤权和宿主重启验证。");
} catch (error) {
  if (shots && page && !page.isClosed()) await page.screenshot({ path: join(shots, "failure.png") }).catch(() => {});
  throw Error(stage, { cause: error });
} finally {
  try { await app?.close(); } finally { await h.close(); }
}
