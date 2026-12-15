import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { _electron, chromium } from "playwright-core";
import { host, until } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";

const exe = process.env.MIRADESK_TEST_EXE;
const baseline = process.env.DAILY_SETTINGS_BASELINE === "1";
assert.ok(!baseline || !exe, "基线对照使用源码 Electron");
const shots = process.env.DAILY_SETTINGS_NAV_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const cwd = resolve(fileURLToPath(new URL("../", import.meta.url)));
const isolatedDiscovery = join(tmpdir(), "daily-empty-discovery-" + randomUUID());
process.env.DAILY_WORKBENCH_CLAUDE_SESSIONS_ROOT = join(isolatedDiscovery, "claude");
process.env.DAILY_WORKBENCH_CODEX_SESSIONS_ROOT = join(isolatedDiscovery, "codex");
const h = await host("settings140", "127.0.0.1", exe && join(dirname(exe), "resources/app/host.mjs"));
const query = "写作助手 默认模型";
const setting = '#rail [data-act="settings"]:visible';
const search = "#settingsQuery";
const profile = "#dialog #modalForm";
const baselineFiles = new Map((baseline ? ["app.js", "chat-model-picker.js", "discovery.js", "operations.js",
  "provider-settings.js", "settings-search.js"] : []).map(name => ["/" + name, execFileSync("git", ["show",
  `355703f:apps/workbench/public/${name}`], { cwd })]));
let app, browser, page;
const picture = (name, surface = page) => shots && surface.screenshot({
  path: join(shots, `${baseline ? "before" : "after"}-${name}.png`), animations: "disabled",
});

async function openResults(surface, term = query) {
  await surface.locator(setting).first().press("Enter");
  await surface.locator(search).fill(term);
}

async function openProfile(surface) {
  await openResults(surface);
  await surface.locator("[data-setting-result]").first().waitFor();
  await surface.locator(search).press("ArrowDown");
  await surface.keyboard.press("Enter");
  await surface.locator(`${profile} [name="name"]`).waitFor();
  assert.equal(await surface.locator(`${profile} [name="name"]`).inputValue(), "写作助手");
}

async function launch() {
  app = await _electron.launch({ cwd, executablePath: exe,
    args: [...(exe ? [] : [cwd]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "desktop")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(12000);
  await page.setViewportSize({ width: 1360, height: 900 });
  if (baseline) {
    await page.route(url => baselineFiles.has(url.pathname) && url.origin === h.base, route =>
      route.fulfill({ body: baselineFiles.get(new URL(route.request().url()).pathname), contentType: "text/javascript" }));
    await page.reload();
  }
}

try {
  await launch();
  await openProfile(page);
  await picture("01-empty-desktop");
  const emptyFocus = await page.evaluate(() => document.activeElement.outerHTML.slice(0, 110));
  if (baseline) assert.match(emptyFocus, /model-picker-model/);
  else assert.ok(await page.locator('[name="model"]:focus[data-setting-field]').count(), emptyFocus);
  await app.close(); app = undefined;
  await h.stop();
  const path = join(h.folder, "workspace.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  const space = data.spaces[0];
  const writer = space.assistants.find(row => row.name === "写作助手");
  const vault = join(h.folder, "model-vault");
  mkdirSync(vault, { recursive: true });
  space.modelProviders = ["甲", "乙"].map((name, index) => {
    const id = `fixture-provider-${index}`;
    writeFileSync(join(vault, id + ".dpapi"), "test-placeholder-never-opened");
    return { id, name: `合成来源${name}`, endpoint: `http://127.0.0.1:${index + 1}/v1`, protocol: "openai-chat",
      access: "members", enabled: Boolean(index), generation: id, credential: id, checks: {},
      models: [{ id: "same-model", name: "同名模型", efforts: [] }] };
  });
  writer.modelSelection = { providerId: space.modelProviders[0].id, engine: "openai", modelId: "same-model", source: "provider" };
  writeFileSync(path, JSON.stringify(data));
  await h.start({ reusePort: true });
  await launch();
  await openProfile(page);
  await picture("02-catalog-desktop");
  const catalogFocus = await page.evaluate(() => document.activeElement.outerHTML.slice(0, 130));
  const launcher = page.locator("#assistantDefaultModel .model-picker-model");
  if (!baseline) {
    assert.ok(await launcher.evaluate(el => el === document.activeElement), catalogFocus);
    await page.locator("#assistantDefaultStatus").filter({ hasText: /停用.*选择可用来源/ }).waitFor();
  }
  await launcher.press("Enter");
  const popup = page.getByRole("dialog", { name: "模型选择" });
  await popup.waitFor();
  await picture("03-model-sources");
  if (!baseline) {
    const source = name => popup.locator("[data-model]").filter({ hasText: "合成来源" + name });
    assert.equal(await source("甲").isDisabled(), true);
    assert.equal(await source("乙").isEnabled(), true);
    assert.match(await source("甲").innerText(), /同名模型.*合成来源甲/s);
    assert.match(await source("乙").innerText(), /同名模型.*合成来源乙/s);
  }
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const returned = await page.locator(search).inputValue();
  assert.equal(returned, query);
  if (!baseline) {
    assert.match(await page.locator("[data-setting-result]:focus").innerText(), /写作助手.*默认模型/);
    await page.locator("[data-setting-result]:focus").press("Enter");
    await page.locator(`${profile} [name="role"]`).fill("本地草稿仍需保留");
    await launcher.press("Enter");
    await popup.locator("[data-model]").filter({ hasText: "合成来源乙" }).click();
    await popup.getByRole("button", { name: "确认选择", exact: true }).click();
    await page.locator("#assistantSourceSettings").press("Enter");
    const dialog = page.locator("#dialog");
    await dialog.getByRole("button", { name: "新增供应商", exact: true }).click();
    await dialog.getByLabel("供应商名称").fill("合成来源甲");
    await dialog.getByLabel("服务地址").fill("http://127.0.0.1:3/v1");
    await dialog.getByRole("button", { name: "保存供应商", exact: true }).click();
    await dialog.getByText(/名称或服务地址已存在/).waitFor();
    await dialog.getByRole("button", { name: "返回助手草稿", exact: true }).press("Enter");
    assert.equal(await page.locator(`${profile} [name="role"]`).inputValue(), "本地草稿仍需保留");
    assert.match(await launcher.innerText(), /合成来源乙/);
    assert.ok(await page.locator("#assistantSourceSettings:focus").count());
    await h.command("assistant.save", { id: writer.id, name: writer.name, role: "另一个编辑更新了职责", engine: writer.engine });
    await page.locator(`${profile} footer .primary`).click();
    await page.locator("[data-form-error]").getByText(/助手配置已更新/).waitFor();
    assert.equal(await page.locator(`${profile} [name="role"]`).inputValue(), "本地草稿仍需保留");
    assert.match(await launcher.innerText(), /合成来源乙/);
    await picture("05-draft-after-save-conflict");
    await page.locator(`${profile} footer [data-act="dismiss"]`).click();
    assert.equal(await page.locator(search).inputValue(), query);
    assert.match(await page.locator("[data-setting-result]:focus").innerText(), /写作助手/);
    await page.locator(search).fill("本机引擎状态");
    await page.locator(search).press("Enter");
    await page.locator('[data-act="engine.settings"][data-id=""]').filter({ hasText: "重新检测" }).waitFor();
    await page.locator('[data-act="ops.providers"]').filter({ hasText: "打开模型供应商" }).waitFor();
    await page.keyboard.press("Escape");
    await page.locator(search).fill("当前身份");
    await page.locator(search).press("Enter");
    assert.match(await page.locator("[data-account-identity]:focus").innerText(), /本机所有者/);
    assert.match(await page.locator("[data-account-role]").innerText(), /所有者/);
    await page.keyboard.press("Escape");
  }
  console.log(JSON.stringify({ baseline, packaged: Boolean(exe), emptyFocus, catalogFocus, returned }));
  await page.locator(search).fill("界面字号");
  await page.locator(search).press("Enter");
  await page.locator('[name="theme"]').selectOption("dark");
  await page.locator(`${profile} footer .primary`).click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
  await page.setViewportSize({ width: 390, height: 844 });
  await openProfile(page);
  await picture("04-catalog-narrow-dark");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  if (!baseline) {
    assert.ok(await launcher.evaluate(el => el === document.activeElement));
    const member = await h.command("member.save", { name: "隔离审查成员", role: "admin" });
    const invite = await fetch(h.base + "/api/pairing", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ space: space.id, member }) });
    assert.ok(invite.ok);
    browser = await chromium.launch({ channel: "chrome" });
    const guest = await browser.newPage({ ignoreHTTPSErrors: true });
    await guest.goto(h.origin + "/pair");
    await guest.locator('[name="code"]').fill((await invite.json()).code);
    await guest.getByRole("button", { name: "连接", exact: true }).click();
    await openProfile(guest);
    await h.command("member.save", { id: member, name: "隔离审查成员", role: "member" });
    await guest.getByText("没有匹配的设置", { exact: true }).waitFor();
    assert.equal(await guest.locator(search).inputValue(), query);
    assert.equal(await guest.locator('[data-setting-field="assistant.defaultModel"]').count(), 0);
    await h.command("member.save", { id: member, name: "隔离审查成员", role: "viewer" });
    await until(() => guest.evaluate(async () => (await (await fetch("/api/state")).json()).actorRole), role => role === "viewer");
    await guest.locator(search).fill("管理模型供应商");
    await guest.getByText("没有匹配的设置", { exact: true }).waitFor();
    assert.equal(await guest.locator('[data-act="ops.providers"]').count(), 0);
    await picture("06-viewer-scope", guest);
    console.log("键盘返回、同名/失效来源、失败草稿、设置范围、配对管理员→协作者→访客通过");
  }
} catch (error) {
  if (page && !page.isClosed()) await picture("failure").catch(() => {});
  throw error;
} finally {
  await browser?.close();
  await app?.close();
  await h.close();
}
