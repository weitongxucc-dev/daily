import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { host, until } from "./network-fixture.mjs";

const cwd = resolve(fileURLToPath(new URL("../", import.meta.url)));
const baseline = process.env.DAILY_PHASE3_BASELINE === "1";
const exe = process.env.MIRADESK_TEST_EXE, shots = process.env.DAILY_PHASE3_SHOTS;
assert.ok(!baseline || !exe, "基线对照使用源码 Electron");
if (shots) mkdirSync(shots, { recursive: true });
const empty = join(tmpdir(), "daily-phase3-discovery-" + randomUUID());
process.env.DAILY_WORKBENCH_CLAUDE_SESSIONS_ROOT = join(empty, "claude");
process.env.DAILY_WORKBENCH_CODEX_SESSIONS_ROOT = join(empty, "codex");
const token = "fixture-" + randomUUID();
const calls = [];
const upstream = createServer(async (request, response) => {
  const body = [];
  for await (const chunk of request) body.push(chunk);
  const authorized = request.headers.authorization === "Bearer " + token;
  calls.push({ path: request.url, authorized, model: body.length ? JSON.parse(Buffer.concat(body)).model : undefined });
  response.writeHead(authorized ? 200 : 401, { "content-type": "application/json" });
  response.end(JSON.stringify({ model: "shared", choices: [{ message: { content: "合成目录选模已回复" } }] }));
});
upstream.listen(0, "127.0.0.1");
await once(upstream, "listening");
const endpoint = "http://127.0.0.1:" + upstream.address().port;
const secretBox = execFileSync(join(process.env.SystemRoot || "C:\\Windows", "System32/WindowsPowerShell/v1.0/powershell.exe"),
  ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", "$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;" +
    "$b=[Text.Encoding]::UTF8.GetBytes([Console]::In.ReadToEnd());" +
    "try{[Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($b,$null,'CurrentUser')))}" +
    "finally{[Array]::Clear($b,0,$b.Length)}"], { encoding: "utf8", input: token, windowsHide: true });
let h, app, page;
const dialog = () => page.locator("#dialog");
const button = (name, root = dialog()) => root.getByRole("button", { name, exact: true });
const shot = name => shots && page.screenshot({ path: join(shots, `${baseline ? "before" : "after"}-${name}.png`) });
const picker = () => page.locator("#messageModelPicker .model-picker-model");
const pop = () => page.getByRole("dialog", { name: "模型选择" });
const chatChoice = name => pop().locator("[data-model]").filter({ hasText: name });
const directoryRow = name => dialog().locator("[data-directory-model]").filter({ hasText: name });
const closeSettings = () => button("关闭").press("Enter");

async function settings() {
  await page.getByRole("button", { name: "工作空间设置", exact: true }).first().press("Enter");
  await button("模型供应商").click();
}

async function openChat(channel) {
  await page.locator('#rail [data-id="chat"]').click();
  await page.locator(`#side [data-id="${channel}"]`).first().click();
}

try {
  h = await host("phase3-catalog", "127.0.0.1", exe && join(dirname(exe), "resources/app/host.mjs"));
  await h.stop();
  const file = join(h.folder, "workspace.json");
  const data = JSON.parse(readFileSync(file, "utf8")), space = data.spaces[0];
  const channel = space.channels.find(room => room.assistantId === space.assistants.find(bot => bot.name === "写作助手").id);
  const vault = join(h.folder, "model-vault");
  mkdirSync(vault, { recursive: true });
  const stamp = new Date().toISOString();
  space.modelProviders = ["甲", "乙", "停用"].map((name, index) => {
    const id = "fixture-provider-" + index;
    writeFileSync(join(vault, id + ".dpapi"), secretBox);
    return { id, name: "合成来源" + name, endpoint: endpoint + "/source-" + index, protocol: "openai-chat", access: "members",
      enabled: index !== 2, credential: id, generation: id, checkGeneration: id,
      checks: index === 0 ? { connect: { code: "reachable", status: 401, at: stamp } } : {},
      models: [{ id: "shared", name: "同名模型", efforts: index === 0 ? ["high"] : [],
        ...(index === 1 && { probe: { code: "ok", configuredModel: "shared", at: stamp } }) }],
    };
  });
  writeFileSync(file, JSON.stringify(data));
  await h.start({ reusePort: true });
  app = await _electron.launch({ cwd, executablePath: exe,
    args: [...(exe ? [] : [cwd]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "desktop")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(14000);
  await page.setViewportSize({ width: 1360, height: 900 });
  if (baseline) {
    const files = new Map(["app.js", "chat-model-picker.js", "chat-model-picker.css", "provider-settings.js"].map(name =>
      ["/" + name, execFileSync("git", ["show", `5f67155:apps/workbench/public/${name}`], { cwd })]));
    await page.route(url => files.has(url.pathname) && url.origin === h.base, route => {
      const path = new URL(route.request().url()).pathname;
      return route.fulfill({ body: files.get(path), contentType: path.endsWith(".css") ? "text/css" : "text/javascript" });
    });
  }
  await page.evaluate(id => localStorage.setItem("daily.model-favorites:" + JSON.stringify(["owner", id]),
    JSON.stringify([JSON.stringify(["fixture-provider-0", "openai", "shared"])])), space.id);
  await page.reload();
  await settings();
  await button("管理").first().click();
  await dialog().getByRole("list", { name: "已配置模型" }).waitFor();
  await shot("01-existing-provider-path");
  if (baseline) {
    assert.equal(await button("在模型目录查看").count(), 0);
    await closeSettings();
    await openChat(channel.id);
    await picker().press("Enter");
    await pop().getByRole("button", { name: "取消收藏 · 合成来源甲 · 同名模型", exact: true }).waitFor();
    assert.equal(calls.length, 0);
    console.log("基线 5f67155：旧来源详情与旧版收藏档案可读");
  } else {
    await button("在模型目录查看").click();
    const filter = dialog().getByLabel("供应商来源");
    assert.equal(await filter.inputValue(), "fixture-provider-0");
    assert.match(await directoryRow("合成来源甲").innerText(), /连接可达 · HTTP 401.*可选择.*未实测/s);
    assert.match(await directoryRow("合成来源甲").innerText(), /仅检查地址，未携带密钥/);
    assert.equal(await button("收藏 · 合成来源甲 · 同名模型").getAttribute("aria-pressed"), "true");
    await filter.selectOption("");
    await dialog().getByLabel("推理能力").selectOption("selectable");
    assert.equal(await dialog().locator("[data-directory-model]").count(), 1);
    assert.match(await directoryRow("合成来源甲").innerText(), /推理可调 · 高/);
    await dialog().getByLabel("推理能力").selectOption("unknown");
    assert.match(await directoryRow("合成来源乙").innerText(), /上次实测通过.*推理能力未提供/s);
    assert.match(await directoryRow("合成来源停用").innerText(), /停用.*未实测/s);
    await dialog().getByLabel("推理能力").selectOption("");
    const query = dialog().getByRole("searchbox", { name: "搜索目录" });
    await query.fill("合成来源乙");
    assert.equal(await dialog().locator("[data-directory-model]").count(), 1);
    await button("收藏 · 合成来源乙 · 同名模型").press("Space");
    assert.equal(await button("收藏 · 合成来源乙 · 同名模型").getAttribute("aria-pressed"), "true");
    await query.clear();
    await shot("02-catalog-light");
    await closeSettings();
    await openChat(channel.id);
    const modelTools = page.locator("#messageModelPicker");
    assert.equal(await modelTools.locator(".model-picker-engine, .model-picker-model, .model-picker-effort").count(), 3);
    await picker().press("Enter");
    await pop().getByRole("button", { name: /收藏$/, exact: false }).filter({ hasText: "☆收藏" }).click();
    assert.equal(await pop().locator("[data-model]").count(), 2);
    await button("取消收藏 · 合成来源乙 · 同名模型", pop()).press("Space");
    await chatChoice("合成来源甲").click();
    await pop().getByRole("button", { name: "确认选择", exact: true }).click();
    await settings();
    await button("打开模型目录").click();
    assert.equal(await button("收藏 · 合成来源乙 · 同名模型").getAttribute("aria-pressed"), "false");
    await button("从聊天菜单隐藏 · 合成来源甲 · 同名模型").press("Space");
    await dialog().getByRole("combobox", { name: /聊天菜单/ }).selectOption("hidden");
    assert.equal(await dialog().locator("[data-directory-model]").count(), 1);
    assert.match(await directoryRow("合成来源甲").innerText(), /可选择.*未实测.*恢复菜单显示/s);
    assert.equal(calls.length, 0);
    await closeSettings();
    await picker().press("Enter");
    assert.equal(await chatChoice("合成来源甲").count(), 0);
    assert.equal(await chatChoice("合成来源乙").count(), 1);
    assert.match(await pop().locator(".model-picker-current").innerText(), /合成来源甲.*已从聊天候选隐藏/);
    await shot("03-chat-hidden-current");
    await page.keyboard.press("Escape");
    assert.ok(await picker().evaluate(el => el === document.activeElement));
    const text = "请写一段合成模型目录验收说明";
    await page.locator("#draft").fill(text);
    await page.locator("#draft").press("Enter");
    const result = await until(async () => (await h.snapshot()).tasks.find(task => task.prompt === text),
      task => task?.status === "review" && task.replyMessage && task.versions.length === 1);
    assert.equal(result.modelBinding.providerId, "fixture-provider-0");
    assert.deepEqual(calls, [{ path: "/source-0/chat/completions", authorized: true, model: "shared" }]);
    await page.reload();
    await openChat(channel.id);
    await picker().press("Enter");
    assert.equal(await chatChoice("合成来源甲").count(), 0);
    await pop().getByRole("button", { name: "管理隐藏型号", exact: true }).click();
    assert.equal(await button("从聊天菜单隐藏 · 合成来源甲 · 同名模型").getAttribute("aria-pressed"), "true");
    await closeSettings();
    await page.locator("#messageModelPicker .model-picker-model:focus").waitFor();
    await page.evaluate(() => { localStorage.theme = "dark"; });
    await page.reload();
    await page.setViewportSize({ width: 390, height: 844 });
    await settings();
    await button("打开模型目录").click();
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    assert.ok(await dialog().evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await dialog().getByRole("combobox", { name: /聊天菜单/ }).selectOption("hidden");
    await shot("04-catalog-dark-390");
    await button("从聊天菜单隐藏 · 合成来源甲 · 同名模型").press("Space");
    assert.equal(await dialog().locator("[data-directory-model]").count(), 0);
    await closeSettings();
    await picker().press("Enter");
    await chatChoice("合成来源甲").waitFor();
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1360, height: 900 });
    const writer = space.assistants.find(bot => bot.name === "写作助手"), research = space.assistants.find(bot => bot.name === "研究助手");
    const member = await h.command("member.save", { name: "合成群成员", role: "member" });
    const group = await h.command("team.create", { name: "目录分工测试", assistants: [writer.id, research.id], lead: writer.id, members: [member] });
    await page.reload();
    await openChat(group);
    const bot = page.getByLabel("正在为哪位助手选模型");
    await bot.selectOption(research.id);
    await picker().press("Enter");
    await pop().locator('[data-occurrence="once"]').click();
    await chatChoice("合成来源乙").click();
    await button("确认选择", pop()).click();
    assert.match(await picker().innerText(), /合成来源乙.*仅下一条/);
    await bot.selectOption(writer.id);
    assert.doesNotMatch(await picker().innerText(), /合成来源乙|仅下一条/);
    await bot.selectOption(research.id);
    await shot("05-group-per-bot");
    assert.deepEqual(calls, [{ path: "/source-0/chat/completions", authorized: true, model: "shared" }]);
    console.log(JSON.stringify({ packaged: Boolean(exe), sameModelSources: 3, hiddenBinding: result.modelBinding.providerId,
      frozenTask: result.id, requests: calls.length, protectedCredential: "synthetic Windows DPAPI", viewport: 390 }));
  }
} catch (error) {
  if (page && !page.isClosed()) await shot("failure").catch(() => {});
  throw error;
} finally {
  await app?.close();
  await h?.close();
  upstream.closeAllConnections();
  await new Promise(resolveClose => upstream.close(resolveClose));
}
