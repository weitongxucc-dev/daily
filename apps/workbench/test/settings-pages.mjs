import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { host as networkHost } from "./network-fixture.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const binary = process.env.MIRADESK_TEST_EXE;
const hostPath = binary ? join(dirname(binary), "resources/app/host.mjs") : join(root, "host.mjs");
const temp = join(root, ".local");
mkdirSync(temp, { recursive: true });
const data = mkdtempSync(join(temp, "settings-ui-"));
const shots = process.env.MIRADESK_TEST_SCREENSHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const snapshot = (page, name) => shots && page.locator("#dialog").screenshot({ path: join(shots, name + ".png") });
const openssl = existsSync("C:/Program Files/Git/usr/bin/openssl.exe") ? "C:/Program Files/Git/usr/bin/openssl.exe" : "openssl";
const errors = [];
let host, peer, app, browser;
try {
  const cert = join(data, "cert.pem"), key = join(data, "key.pem");
  execFileSync(openssl, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=127.0.0.1",
    "-addext", "subjectAltName=IP:127.0.0.1", "-keyout", key, "-out", cert], { stdio: "ignore", windowsHide: true });
  const socket = net.createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const env = { ...process.env, DAILY_WORKBENCH_DATA: data, DAILY_WORKBENCH_PORT: "0", DAILY_WORKBENCH_LAN_IP: "127.0.0.1",
    DAILY_WORKBENCH_LAN_PORT: String(port), DAILY_WORKBENCH_TLS_CERT: cert, DAILY_WORKBENCH_TLS_KEY: key };
  delete env.ELECTRON_RUN_AS_NODE;
  host = spawn(binary || process.execPath, [join(root, "test/host-fixture.mjs"), "--regression-license", hostPath], {
    env: { ...env, ELECTRON_RUN_AS_NODE: "1" }, windowsHide: true, stdio: ["ignore", "pipe", "inherit"],
  });
  const base = await new Promise((ok, fail) => {
    const timer = setTimeout(() => fail(Error("宿主启动超时")), 20000);
    host.stdout.on("data", bytes => {
      const url = String(bytes).match(/Daily (http:\/\/127\.0\.0\.1:\d+)/);
      if (url) { clearTimeout(timer); ok(url[1]); }
    });
    host.once("exit", () => { clearTimeout(timer); fail(Error("宿主已退出")); });
  });
  const state = async () => (await fetch(base + "/api/state")).json();
  app = await _electron.launch({ cwd: root, executablePath: binary || undefined,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(data, "desktop")],
    env: { ...env, DAILY_WORKBENCH_PORT: new URL(base).port } });
  const owner = await workbenchWindow(app, base);
  browser = await chromium.launch({ channel: "chrome" });
  function observe(page) {
    page.setDefaultTimeout(12000);
    page.on("pageerror", err => errors.push(err.message));
  }
  observe(owner);
  const open = page => page.getByRole("button", { name: "工作空间设置", exact: true }).click();
  const query = page => page.locator("#settingsQuery");
  const results = page => page.locator("[data-setting-result]");
  async function enter(page, term, selector) {
    await query(page).fill(term);
    await query(page).press("Enter");
    await page.locator(selector + ":focus").waitFor();
  }
  async function back(page, term, keyboard = true) {
    if (keyboard) await page.keyboard.press("Escape");
    else await page.getByRole("button", { name: "返回设置搜索" }).click();
    await page.getByRole("heading", { name: "工作空间设置" }).waitFor();
    assert.equal(await query(page).inputValue(), term);
  }
  async function empty(page, term) {
    await query(page).fill(term);
    await page.getByText("没有匹配的设置", { exact: true }).waitFor();
    assert.equal(await results(page).count(), 0);
  }
  await owner.getByRole("button", { name: "工作空间设置", exact: true }).waitFor();
  await owner.keyboard.press("Control+k");
  await owner.locator("#query").fill("工作空间设置");
  await owner.locator("#query").press("Enter");
  await owner.getByRole("button", { name: "空间成员", exact: true }).click();
  await enter(owner, "字体大小", '[name="fontSize"]');
  await owner.locator('[name="fontSize"]').selectOption("125%");
  await owner.locator("#modalForm footer .primary").click();
  await owner.reload();
  await open(owner);
  await enter(owner, "字号", '[name="fontSize"]');
  assert.equal(await owner.locator('[name="fontSize"]').inputValue(), "125%");
  assert.equal(await owner.evaluate(() => getComputedStyle(document.documentElement).fontSize), "20px");
  await back(owner, "字号");
  await empty(owner, "终端字体");
  await owner.getByRole("button", { name: "清除搜索" }).click();
  assert.equal(await query(owner).inputValue(), "");
  console.log("PASS 宿主跨分区定位、字号保存与重载、Esc 回退、空结果清除");

  async function pair(role) {
    await query(owner).fill("");
    await owner.getByRole("button", { name: "空间成员", exact: true }).click();
    await owner.getByRole("button", { name: "添加成员" }).click();
    const displayName = role === "admin" ? "现场管理员" : "只读访客";
    await owner.locator('[name="name"]').fill(displayName);
    await owner.locator('[name="role"][value="' + role + '"]').check();
    await owner.locator("#modalForm footer .primary").click();
    await owner.locator(".op-line b").filter({ hasText: displayName }).waitFor();
    const member = (await state()).spaces[0].members.find(m => m.name === displayName).id;
    await enter(owner, "配对成员", '[name="member"]');
    await owner.locator('[name="label"]').fill("回环测试设备");
    await owner.locator('[name="member"]').selectOption(member);
    await owner.getByRole("button", { name: "生成配对码" }).click();
    const code = await owner.locator("code.op-code").innerText();
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1200, height: 900 } });
    const page = await context.newPage();
    observe(page);
    await page.goto("https://127.0.0.1:" + port + "/pair");
    await page.locator('[name="code"]').fill(code);
    await page.getByRole("button", { name: "连接" }).click();
    await open(page);
    const identity = await page.evaluate(async () => (await fetch("/api/state")).json());
    assert.equal(identity.actorRole, role);
    assert.equal(identity.localClient, false);
    await back(owner, "配对成员", false);
    return page;
  }
  const admin = await pair("admin");
  await query(admin).fill("模型");
  await snapshot(admin, "settings-search-admin");
  await query(admin).press("ArrowDown");
  await admin.keyboard.press("ArrowDown");
  await admin.keyboard.press("ArrowUp");
  assert.ok(await results(admin).first().evaluate(el => el === document.activeElement));
  await admin.keyboard.press("Enter");
  const model = admin.locator('#assistantModelFields [name="model"]:focus');
  await model.waitFor();
  const name = await admin.locator('#modalForm [name="name"]').inputValue();
  await model.fill("settings-regression");
  await admin.locator("#modalForm footer .primary").click();
  await admin.locator("#dialog").waitFor({ state: "hidden" });
  assert.equal((await state()).spaces[0].assistants.find(a => a.name === name).model, "settings-regression");
  await open(admin);
  await enter(admin, "空间说明", '[name="description"]');
  await back(admin, "空间说明", false);
  await empty(admin, "配对码");
  console.log("PASS HTTPS 管理员键盘选择并保存助手模型，空间说明可编辑，设备签发入口隐藏");

  const viewer = await pair("viewer");
  await query(viewer).fill("模型");
  assert.equal(await results(viewer).count(), 1);
  await snapshot(viewer, "settings-search-viewer");
  await enter(viewer, "模型", 'select[name="model"]');
  await enter(viewer, "开始日期", '[name="from"]');
  await viewer.locator('[name="from"]').fill("2026-01-01");
  await viewer.getByRole("button", { name: "应用", exact: true }).click();
  await viewer.getByRole("button", { name: "筛选 · 已启用" }).waitFor();
  assert.equal(await viewer.getByRole("button", { name: "设置费率" }).count(), 0);
  for (const term of ["配对码", "空间说明", "默认模型", "模型费率", "终端字体"]) await empty(viewer, term);
  await enter(viewer, "有效期", ".license-details");
  assert.equal(await viewer.locator('[name="code"]').count(), 0);
  await enter(viewer, "关键字", '[name="words"]');
  await viewer.locator('[name="words"]').fill("验收");
  await viewer.locator("#modalForm footer .primary").click();
  await viewer.locator("#dialog").waitFor({ state: "hidden" });
  await open(viewer);
  await enter(viewer, "关键词", '[name="words"]');
  assert.equal(await viewer.locator('[name="words"]').inputValue(), "验收");
  await enter(admin, "关键词", '[name="words"]');
  assert.equal(await admin.locator('[name="words"]').inputValue(), "");
  await enter(admin, "默认模型", '#assistantModelFields [name="model"]');
  const mainSpace = (await state()).spaces[0];
  const adminMember = mainSpace.members.find(m => m.role === "admin");
  async function changeRole(role) {
    const response = await owner.request.post(base + "/api/command", { data: {
      requestId: crypto.randomUUID(), op: "member.save",
      params: { space: mainSpace.id, id: adminMember.id, name: adminMember.name, role },
    } });
    assert.ok(response.ok());
    await admin.waitForFunction(async (role) => (await (await fetch("/api/state")).json()).actorRole === role, role);
  }
  await changeRole("viewer");
  await admin.getByText("没有匹配的设置", { exact: true }).waitFor();
  assert.equal(await query(admin).inputValue(), "默认模型");
  assert.equal(await admin.locator('#assistantModelFields [name="model"]').count(), 0);
  console.log("PASS 管理员降为访客后退出已打开的模型表单，并按保留的搜索词重新筛选");

  await changeRole("admin");
  await admin.getByText("没有匹配的设置", { exact: true }).waitFor({ state: "hidden" });
  await enter(admin, "接受邀请", '[name="invitation"]');
  await enter(admin, "组网状态", '[data-act="mesh.refresh"]');
  await enter(admin, "组网邀请", '[name="peer"]');
  await snapshot(admin, "settings-network-admin");
  peer = await networkHost("settings-peer");
  const peerCard = (await peer.snapshot()).network.card;
  await admin.locator('[name="peer"]').fill(JSON.stringify(peerCard));
  await admin.getByLabel("允许指定成员向此项目派单").check();
  const created = admin.waitForResponse(res => res.url().endsWith("/api/command") &&
    res.request().postDataJSON()?.op === "mesh.invite");
  await admin.getByRole("button", { name: "生成邀请" }).click();
  const response = await created;
  assert.equal(response.status(), 200);
  const invitationRequest = response.request().postDataJSON();
  const { id: linkId } = await response.json();
  const networkButton = '[data-act="mesh.revokeExecute"][data-id="' + linkId + '"]';
  await enter(admin, "撤销执行授权", networkButton);
  await admin.locator(networkButton).press("Enter");
  await admin.getByRole("heading", { name: "撤销执行授权", exact: true }).waitFor();
  await back(admin, "撤销执行授权");
  await enter(admin, "撤销执行授权", networkButton);
  await changeRole("member");
  await admin.getByText("没有匹配的设置", { exact: true }).waitFor();
  for (const role of ["member", "viewer"]) {
    if (role === "viewer") await changeRole(role);
    await admin.getByRole("heading", { name: "空间与组网" }).waitFor();
    assert.equal(await query(admin).inputValue(), "撤销执行授权");
    assert.equal(await admin.locator('[data-act^="mesh."]:not([data-act="mesh.refresh"])').count(), 0);
    for (const request of [invitationRequest, { ...invitationRequest, requestId: crypto.randomUUID() }]) {
      const rejected = await admin.evaluate(async (data) => {
        const res = await fetch("/api/command", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data) });
        const identity = await (await fetch("/api/state")).json();
        return { status: res.status, actorId: identity.actorId, role: identity.actorRole };
      }, request);
      assert.deepEqual(rejected, { status: 403, actorId: adminMember.id, role });
    }
    assert.deepEqual((await state()).spaces[0].network.links.map(link => link.id), [linkId]);
  }
  await snapshot(admin, "settings-network-demoted");
  await enter(admin, "组网状态", '[data-act="mesh.refresh"]');
  console.log("PASS 组网邀请和接收字段、撤销执行授权按钮可定位。降级后保留搜索词，原会话的原请求及新编号请求均返回 403。");
  assert.deepEqual(errors, []);
  console.log("PASS HTTPS 访客筛选用量、查看全局授权、保存个人关键词；身份间隔离，受限字段隐藏");
} finally {
  await peer?.close();
  await browser?.close();
  await app?.close();
  if (host && host.exitCode === null && host.signalCode === null) {
    const done = once(host, "exit");
    host.kill();
    await done;
  }
  rmSync(data, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 });
}
