import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { host, until } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";
import { previewFixture } from "./running-preview-fixture.mjs";

const root = resolve(fileURLToPath(new URL("../", import.meta.url)));
const binary = process.env.MIRADESK_TEST_EXE && resolve(process.env.MIRADESK_TEST_EXE);
const executablePath = binary || process.env.DAILY_TEST_SOURCE_ELECTRON;
const shots = process.env.DAILY_RUNNING_PREVIEW_SHOTS;
const local = join(root, ".local");
mkdirSync(local, { recursive: true });
if (shots) mkdirSync(shots, { recursive: true });
const scratch = mkdtempSync(join(local, "running-preview-ui-"));
const button = (page, name) => page.getByRole("button", { name, exact: true });
const recordName = version => "查看运行 " + version;
let h, app, main, fixture, replacement, moved, stage = "启动隔离环境", outsideHits = 0;
const outside = http.createServer((_req, res) => { outsideHits++; res.end("不应到达"); });
const shot = (page, name) => shots && page ? page.screenshot({ path: join(shots, name + ".png"), animations: "disabled" }) : Promise.resolve();

try {
  outside.listen(0, "127.0.0.1");
  await once(outside, "listening");
  fixture = await previewFixture({ outside: "http://127.0.0.1:" + outside.address().port });
  h = await host("running-preview", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
  const workspace = await h.snapshot();
  const channel = workspace.channels.find(room => !room.assistantId && !room.team).id;
  const thread = await h.command("message.post", { channel, text: "科学的春天 · 源会话" });
  const anotherThread = await h.command("message.post", { channel, text: "另一条隔离话题" });
  const otherSpace = await h.command("space.create", { name: "另一隔离空间" });
  const viewer = await h.command("member.save", { role: "viewer", name: "隔离客户访客" });
  const paired = await h.paired(viewer);
  app = await _electron.launch({ executablePath, cwd: root, args: [...(binary ? [] : [root]),
    "--user-data-dir=" + join(scratch, "profile"), "--disable-gpu"],
  env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  main = await workbenchWindow(app, h.base);
  main.setDefaultTimeout(15000);
  const win = await app.browserWindow(main);
  await win.evaluate(value => { value.setSize(1440, 900); value.show(); });
  await main.locator('#rail [data-id="chat"]').click();
  await main.locator('#side [data-id="' + channel + '"]').first().click();
  const openThread = id => main.locator('#msg-' + id + ' [data-act="thread"]').first().click();
  const dialog = main.locator("#dialog");
  const status = id => button(dialog, recordName(id)).click();
  const list = () => button(main, "运行服务预览").click();
  const register = async port => {
    await dialog.getByLabel("本机服务端口").fill(String(port));
    await button(dialog, "登记并授权预览").click();
    await dialog.getByText("运行中 · 本机可访问", { exact: true }).waitFor();
  };
  const openService = async () => {
    const opened = app.context().waitForEvent("page");
    await button(dialog, "在独立窗口打开").click();
    const page = await opened;
    page.setDefaultTimeout(15000);
    await page.getByRole("heading", { name: "科学的春天 · 课堂观察测试" }).waitFor();
    return page;
  };
  const observations = async () => (await h.snapshot()).channels.find(room => room.id === channel).messages.filter(row => row.runningObservation);
  const command = async (action, params) => {
    const response = await fetch(h.base + "/api/command", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ op: "runningPreview." + action, requestId: crypto.randomUUID(),
        params: { space: workspace.id, channel, thread, ...params } }) });
    return { status: response.status, ...(await response.json()) };
  };

  stage = "登记宿主授权运行服务";
  await openThread(thread);
  await main.locator("#threadReply").fill("隔离草稿保留在原话题");
  await list();
  await dialog.getByLabel("本机服务端口").fill(new URL(h.base).port);
  await button(dialog, "登记并授权预览").click();
  await dialog.getByText(/请输入已开放预览的本机端口/).waitFor();
  await register(fixture.port);
  const [{ id: run }] = (await command("list")).id;
  await shot(main, "01-registered-run");
  await dialog.getByText("端口和运行编号", { exact: true }).click();
  await dialog.getByText("端口 " + fixture.port + " · 运行编号 " + fixture.runId, { exact: true }).waitFor();
  assert.equal((await command("status", { id: run, thread: anotherThread })).status, 400);
  await assert.rejects(paired.command("runningPreview.list", { channel, thread }), /403|宿主电脑/);

  stage = "右栏在切换话题时关闭，保留原话题草稿";
  await button(dialog, "在右栏打开").click();
  const dock = main.locator("#runPreviewDock");
  await dock.waitFor();
  await dock.getByText("本机运行页 · 版本 v1 · 运行中", { exact: true }).waitFor();
  assert.doesNotMatch(await dock.locator("header").innerText(), /127\.0\.0\.1|\bport\b/);
  const visiblePages = () => win.evaluate(w => w.contentView.children.filter(view => view.webContents && view.getVisible()).length);
  await until(visiblePages, n => n === 1);
  await shot(main, "01-running-dock");
  await openThread(anotherThread);
  await dock.waitFor({state:"detached"});
  await until(visiblePages, n => n === 0);
  await list();
  await dialog.getByLabel("本机服务端口").waitFor();
  assert.equal(await button(dialog, recordName("v1")).count(), 0);
  await button(dialog, "关闭").click();
  await dialog.waitFor({state:"hidden"});
  await openThread(thread);
  assert.equal(await main.locator("#threadReply").inputValue(), "隔离草稿保留在原话题");
  await list();
  await status("v1");
  stage = "真实运行页面筛选、同源表单及跨端口阻止";
  let preview = await openService();
  await preview.getByLabel("观察组").selectOption("甲组");
  await preview.getByText("甲组观察", { exact: true }).waitFor();
  const denied = await preview.getByRole("link", { name: "打开未授权端口" }).evaluate(async element => {
    try { await fetch(element.href); return false; } catch { return true; }
  });
  assert.equal(denied, true);
  assert.equal(new URL(preview.url()).port, String(fixture.port));
  assert.deepEqual(await preview.evaluate(() => [typeof window.dailyDesktopKeys, typeof require]), ["undefined", "undefined"]);
  await preview.getByLabel("测试观察").fill("甲组记录已复核");
  await button(preview, "提交测试观察").click();
  await preview.getByText("已保存测试记录 1 条").waitFor();
  assert.equal(fixture.submissions(), 1);
  assert.equal(outsideHits, 0);
  await shot(preview, "02-live-form-submitted");

  stage = "确认回传前保持零观察，截图后带回同一原话题";
  await main.bringToFront();
  await list();
  await status("v1");
  const fillObservation = async () => {
    await button(dialog, "带回会话").click();
    await dialog.getByLabel("预期").fill("切换甲组筛选，测试表单只提交一次。");
    await dialog.getByLabel("实测").fill("显示甲组观察，页面确认已保存测试记录 1 条。");
    await button(dialog, "核对回传内容").click();
    await button(dialog, "附上当前预览截图").click();
    await dialog.getByText("本次将附上运行预览截图").waitFor();
    assert.equal((await observations()).length, 0);
  };
  await fillObservation();
  await shot(main, "03-confirm-before-sending");
  await button(dialog, "取消").click();
  assert.equal((await observations()).length, 0);
  await list();
  await status("v1");
  await fillObservation();
  await button(dialog, "确认发送到原话题").click();
  const [message] = await until(observations, rows => rows.length === 1);
  assert.equal(message.reply, thread);
  assert.equal(message.runningObservation.runId, run);
  assert.equal(message.runningObservation.serviceRun, fixture.runId);
  assert.equal(message.runningObservation.version, "v1");
  assert.equal(message.runningObservation.address, "http://127.0.0.1:" + fixture.port + "/preview");
  assert.deepEqual(message.docs, [message.runningObservation.screenshot]);
  assert.equal((await h.snapshot()).docs.find(row => row.id === message.docs[0]).blob.mime, "image/png");
  assert.equal(await main.locator("#threadReply").inputValue(), "隔离草稿保留在原话题");
  await main.locator("#thread-msg-" + message.id).waitFor();
  const peerSnapshot = await paired.snapshot();
  assert.equal(peerSnapshot.actorRole, "viewer");
  assert.equal(Object.hasOwn(peerSnapshot, "runningPreviews"), false);
  const peer = peerSnapshot.spaces.find(row => row.id === workspace.id);
  assert.ok(peer.channels.find(row => row.id === channel).messages.some(row => row.id === message.id));
  await shot(main, "04-observation-on-original-topic");

  stage = "关闭服务、复用旧端口、换到新端口";
  await fixture.close();
  await until(() => preview.isClosed(), Boolean);
  await list();
  await status("v1");
  await dialog.getByText("服务已关闭或端口不可达", { exact: true }).waitFor();
  await shot(main, "05-service-offline");
  replacement = await previewFixture({ port: fixture.port, version: "wrong-run" });
  await button(dialog, "查看本话题的运行记录").click();
  await status("v1");
  await dialog.getByText("运行版本或入口已变化，请重新登记", { exact: true }).waitFor();
  assert.equal(await button(dialog, "在独立窗口打开").count(), 0);
  moved = await previewFixture({ version: "v2" });
  await button(dialog, "查看本话题的运行记录").click();
  await register(moved.port);
  preview = await openService();
  assert.equal(new URL(preview.url()).port, String(moved.port));
  await main.bringToFront();
  await list();
  await status("v2");
  await button(dialog, "停止预览授权").click();
  await dialog.getByText("预览授权已停止", { exact: true }).waitFor();
  await until(() => preview.isClosed(), Boolean);
  assert.equal((await fetch("http://127.0.0.1:" + moved.port + "/preview")).status, 200);

  stage = "进入其他工作区便立即关闭当前本机预览";
  await button(dialog, "查看本话题的运行记录").click();
  await register(moved.port);
  preview = await openService();
  await main.bringToFront();
  await button(main, "切换工作空间").click();
  const menu = main.getByRole("dialog", { name: "工作空间", exact: true });
  await menu.locator('[data-space-id="' + otherSpace + '"]').last().click();
  await until(() => preview.isClosed(), Boolean);
  assert.equal((await observations()).length, 1);
  assert.equal(outsideHits, 0);
  console.log(JSON.stringify({ packaged: Boolean(binary), workspace: workspace.id, thread, run,
    serviceRun: fixture.runId, observation: message.id, screenshot: message.docs[0],
    submissions: fixture.submissions(), blockedRequestsReceived: outsideHits, observations: 1, shots: shots || null }));
} catch (error) {
  await shot(main, "failed").catch(() => {});
  throw Error(stage, { cause: error });
} finally {
  try { await app?.close(); } finally {
    try { await h?.close(); } finally {
      await Promise.all([fixture?.close(), replacement?.close(), moved?.close()]);
      outside.closeAllConnections();
      if (outside.listening) await new Promise(resolveClose => outside.close(resolveClose));
      rmSync(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
    }
  }
}
