// Electron and host from source or the same Windows portable package, using local protocol fixtures.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { until } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE && resolve(process.env.MIRADESK_TEST_EXE);
const packagedHost = binary && join(dirname(binary), "resources", "app", "host.mjs");
if (binary) {
  assert.ok(existsSync(binary), "MIRADESK_TEST_EXE 指向的可执行文件不存在");
  assert.ok(existsSync(packagedHost), "便携包缺少 resources/app/host.mjs");
}
const root = mkdtempSync(join(tmpdir(), "daily-turn-controls-"));
const bin = join(root, "cli"), data = join(root, "host"), profile = join(root, "profile");
const cwd = fileURLToPath(new URL("../", import.meta.url));
const fixture = fileURLToPath(new URL("./fixtures/turn-control-engine.cjs", import.meta.url));
const windows = process.platform === "win32";
const entries = { codex: "@openai/codex/bin/codex.js", claude: "@anthropic-ai/claude-code/cli.js" };
for (const [name, entry] of Object.entries(entries)) {
  const cli = windows ? join(bin, "node_modules", entry) : join(bin, name);
  mkdirSync(dirname(cli), { recursive: true });
  writeFileSync(cli, "#!/usr/bin/env node\nrequire(" + JSON.stringify(fixture) + ")(" +
    JSON.stringify(name) + "," + JSON.stringify(root) + ");\n");
  chmodSync(cli, 0o755);
}
const pathValue = process.env.PATH;
const env = Object.fromEntries(Object.keys(process.env).filter(name =>
  /^(COMSPEC|SYSTEMROOT|WINDIR|SYSTEMDRIVE|PATHEXT|TEMP|TMP|OS|PROCESSOR_ARCHITECTURE|LANG|DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|XDG_RUNTIME_DIR)$/i.test(name))
  .map(name => [name, process.env[name]]));
const socket = net.createServer();
socket.listen(0, "127.0.0.1");
await once(socket, "listening");
const port = socket.address().port;
await new Promise(resolve => socket.close(resolve));
const base = "http://127.0.0.1:" + port;
Object.assign(env, { HOME: profile, USERPROFILE: profile, APPDATA: join(profile, "Roaming"), LOCALAPPDATA: join(profile, "Local"),
  PATH: bin + delimiter + pathValue, DAILY_WORKBENCH_DATA: data, DAILY_WORKBENCH_PORT: String(port) });
let child, app, page, spaceId;
const errors = [];
let restartingHost = false;
let stage = "启动隔离宿主";
const shots = process.env.DAILY_TURN_CONTROL_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
async function request(path, init) {
  const send = () => fetch(base + path, { ...init, headers: { connection: "close", ...init?.headers } });
  try { return await send(); }
  catch (error) {
    if (error.cause?.code !== "ECONNRESET") throw error;
    return send();
  }
}
const snapshot = async () => (await (await request("/api/state")).json()).spaces[0];
const run = async id => (await snapshot()).tasks.find(task => task.id === id);
const seen = name => join(root, name);
const release = name => writeFileSync(seen(name), "");
const shot = async name => { if (shots) await page.screenshot({ path: join(shots, name + ".png") }); };

async function start() {
  const args = ["test/host-fixture.mjs", "--regression-license", ...(packagedHost ? [packagedHost] : [])];
  child = spawn(process.execPath, args, { cwd, env, windowsHide: true,
    stdio: ["ignore", "ignore", "inherit"] });
  await until(async () => {
    try { return (await request("/api/health")).ok; } catch { return false; }
  }, Boolean);
  spaceId = (await snapshot()).id;
}
async function stop() {
  if (child?.exitCode === null && !child.signalCode) {
    const exit = once(child, "exit");
    child.kill();
    await exit;
  }
  child = undefined;
}
async function command(op, params, status = 200) {
  const res = await request("/api/command", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ requestId: crypto.randomUUID(), op, params: { space: spaceId, ...params } }) });
  const result = await res.json();
  assert.equal(res.status, status, result.error);
  return result.id;
}
const button = name => page.getByRole("button", { name, exact: true });
async function session(id) {
  await page.locator('#rail [data-id="tasks"]').click();
  await page.locator('#side [data-act="task"][data-id="' + id + '"]').first().click();
}
async function supplement(text) {
  await page.locator("#note").fill(text);
  await button("提交补充").click();
}
try {
  await start();
  const data = await snapshot(), channel = data.channels.find(room => !room.assistantId).id;
  const codex = data.assistants.find(bot => bot.engine === "codex").id;
  const claude = data.assistants.find(bot => bot.engine === "claude").id;
  const origin = await command("message.send", { channel, text: "写《科学的春天》" });
  const reviewOrigin = await command("message.send", { channel, text: "核对观察材料" });
  const writing = await command("task.create", { channel, origin, assistant: codex, text: "写《科学的春天》" });
  const review = await command("task.create", { channel, origin: reviewOrigin, assistant: claude, text: "核对观察材料" });
  app = await _electron.launch({ cwd, env, executablePath: binary || undefined,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(profile, "electron")] });
  if (binary) assert.equal(resolve(await app.evaluate(() => process.execPath)).toLowerCase(), binary.toLowerCase());
  page = await workbenchWindow(app, base);
  page.setDefaultTimeout(15000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() !== "error") return;
    const text = message.text();
    const url = message.location().url;
    const resource = url && new URL(url, base);
    const expectedTransportLoss = /^Failed to load resource: net::ERR_CONNECTION_(?:RESET|REFUSED)$/.test(text) &&
      (!resource || resource.origin === base && ["/api/events", "/api/state", "/api/live-answers"].includes(resource.pathname));
    if (restartingHost && expectedTransportLoss) return;
    errors.push(text + (url ? " · " + url : ""));
  });
  await page.addInitScript(() => {
    window.turnTestToasts = [];
    new MutationObserver(() => {
      const notice = document.querySelector("#toast")?.innerText;
      if (notice && !window.turnTestToasts.includes(notice)) window.turnTestToasts.push(notice);
    }).observe(document, { subtree: true, childList: true });
  });
  await page.reload();
  stage = "并行会话与按能力选择";
  const running = await until(() => run(writing), t => t?.steerEpoch === t.epoch);
  await until(() => run(review), t => t?.status === "running" && existsSync(seen("claude-starts")));
  assert.equal((await run(review)).steerEpoch, undefined);
  await session(review);
  await page.getByText("补充要求排在下一轮", { exact: true }).waitFor();
  assert.equal(await page.locator("#turnMode").count(), 0);
  await supplement("排队补充");
  await until(() => run(review), t => t.followups?.[0]?.text === "排队补充");
  assert.equal(readFileSync(seen("claude-starts"), "utf8").trim(), "initial");
  await shot("claude-queued");
  release("release-claude-1");
  await until(() => existsSync(seen("claude-starts")) && readFileSync(seen("claude-starts"), "utf8"), text => text.includes("with-followup"));
  release("release-claude-2");
  await until(() => run(review), t => t.versions.length === 2);
  await session(writing);
  await page.getByLabel("发送方式").selectOption("steer");
  await supplement("请让豆芽在窗边");
  await page.getByText("等待引擎确认", { exact: true }).first().waitFor();
  const pending = await until(() => run(writing), t => t.followups?.[0]?.sendingEpoch === running.epoch);
  assert.equal(pending.steerReceipt.status, "pending");
  assert.ok(!pending.notes.includes("请让豆芽在窗边"));
  release("ack-steer");
  await page.getByText("引擎已在本轮接收引导", { exact: true }).waitFor();
  assert.equal((await run(writing)).epoch, running.epoch);
  assert.deepEqual((await run(writing)).followups, []);
  await shot("codex-accepted");

  stage = "断线时未确认的引导保留给用户";
  await supplement("未确认引导");
  await until(() => run(writing), t => t.followups?.[0]?.sendingEpoch === running.epoch);
  restartingHost = true;
  await stop();
  await start();
  const paused = await until(() => run(writing), t => t.status === "paused");
  assert.equal(paused.followups[0].steerUncertain, true);
  assert.equal(paused.steerReceipt.status, "unknown");
  await page.reload();
  await session(writing);
  await page.getByText("接收情况未知，等你决定", { exact: true }).waitFor();
  restartingHost = false;
  await shot("codex-recovery");
  await button("继续执行").click();
  await until(() => run(writing), t => t.status === "running" && t.epoch > paused.epoch);
  release("release-codex-2");
  const fixed = await until(() => run(writing), t => t.versions.length === 1);
  assert.equal(fixed.origin, running.origin);
  assert.equal(fixed.followups[0].steerUncertain, true);
  assert.match(readFileSync(seen("codex-starts"), "utf8"), /^initial\ninitial\n$/);
  await page.locator('[data-act="trace.open"][data-id="task:' + writing + ':' + fixed.epoch + '"]').first().waitFor();
  await button("通过验收").waitFor();
  await button("撤回至输入框").click();
  await button("通过验收").click();
  await until(() => run(writing), t => t.status === "accepted");
  const accepted = await run(writing);
  assert.deepEqual(accepted.versions, fixed.versions);
  const source = (await snapshot()).channels.find(room => room.id === channel);
  const delivery = source.messages.find(message => message.artifact === fixed.versions[0]);
  assert.ok(delivery);
  await button("回原消息").click();
  await page.locator("#msg-" + origin).waitFor();
  await page.locator("#msg-" + delivery.id + ' [data-act="trace.open"][data-id="task:' + writing + ':' + fixed.epoch + '"]').waitFor();

  stage = "停止产生新稿并丢弃迟到结果";
  const stoppingOrigin = await command("message.send", { channel, text: "试写观察记录后停止" });
  const stopping = await command("task.create", { channel, origin: stoppingOrigin, assistant: codex, text: "试写观察记录后停止" });
  await until(() => run(stopping), t => t?.steerEpoch === t.epoch);
  await session(stopping);
  await button("暂停").click();
  await until(() => run(stopping), t => t.status === "paused");
  release("release-codex-3");
  await button("继续执行").waitFor();
  assert.deepEqual((await run(stopping)).versions, []);
  assert.deepEqual((await run(writing)).versions, fixed.versions);
  await shot("codex-stopped");
  assert.deepEqual(errors, []);
  const runtime = binary ? "Windows Daily.exe " + await app.evaluate(({ app }) => app.getVersion()) +
    " 与包内 resources/app/host.mjs" : "源码 Electron 与宿主";
  console.log(runtime + " · Codex 同轮确认，Claude 排队，宿主重启无自动重发，保留原话题和稿件验收。");
} catch (error) {
  if (page && !page.isClosed()) await shot("failed").catch(() => {});
  const toast = page && !page.isClosed() && await page.evaluate(() => window.turnTestToasts).catch(() => []);
  throw Error([stage, ...errors, ...(toast || [])].join(" · "), { cause: error });
} finally {
  try { await app?.close(); } finally {
    await stop();
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
  }
}
