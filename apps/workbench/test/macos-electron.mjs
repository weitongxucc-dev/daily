import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { initial, runCommand } from "../model.mjs";
import { proposeGraph } from "../enterprise-graph.mjs";
import { workbenchWindow } from "./main-window.mjs";

const manual = process.argv.includes("--manual");
const mac = process.platform === "darwin";
assert.ok(mac || (process.platform === "win32" && process.argv.includes("--windows-smoke") && !manual),
  "在 macOS 中运行本验收。Windows 开发自检使用 --windows-smoke。");

const cwd = fileURLToPath(new URL("..", import.meta.url));
const evidenceText = "W-17 提交 09:00，首次人工响应 09:12。\n";
const data = await mkdtemp(join(tmpdir(), "daily-electron20-"));
const env = {
  ...process.env,
  DAILY_WORKBENCH_DATA: data,
  DAILY_WORKBENCH_PORT: "0",
  DAILY_WORKBENCH_LAN_IP: "",
  DAILY_WORKBENCH_SITE_PORT: "",
  DAILY_WORKBENCH_SITE_ORIGIN: "",
  DAILY_WORKBENCH_CODEX_SESSIONS_ROOT: join(data, "codex-sessions"),
  DAILY_WORKBENCH_CLAUDE_SESSIONS_ROOT: join(data, "claude-projects"),
};
delete env.ELECTRON_RUN_AS_NODE;

async function seed() {
  const snapshot = initial();
  const s = snapshot.spaces[0];
  const channel = s.channels[0].id;
  const assistant = s.assistants.find((row) => row.engine === "local").id;
  const cmd = (op, params) => runCommand(snapshot, op, { space: s.id, ...params });
  const message = cmd("message.send", { channel, text: "【合成】I-01 / W-17 首次响应复核" });
  cmd("message.send", { channel, reply: message, text: "【合成】请对照 09:00 与 09:12 的工单时间戳。" });
  cmd("message.send", { channel, text: "【合成】长消息折叠\n\n" + "这一行用于观察滚动和折叠。\n".repeat(24) });
  const doc = cmd("doc.save", { title: "合成证据", body: "W-17 提交 09:00，首次人工响应 09:12。" });
  const loop = cmd("loop.create", { title: "【合成】首次响应核对" });
  const card = cmd("loop.cardAdd", { id: loop, kind: "document", title: "补充工单证据", prompt: "拖入验收原件", why: "保留原件出处" });
  proposeGraph(s, [{ kind: "term", title: "首次人工响应", detail: { definition: "从提交到人工接单的耗时" },
    evidenceRefs: [{ sourceDocId: doc, location: "首行" }] }]);
  function ask(title, options) {
    const id = cmd("task.create", { channel, assistant, text: title });
    const task = s.tasks.find((row) => row.id === id);
    task.question = { id: randomUUID(), text: title, options };
    task.status = "waiting";
    return id;
  }
  const choice = ask("【合成】选择核对范围", ["仅 W-17", "整日样本"]);
  const short = ask("【合成】补充一句话", []);
  const title = "【合成】回到原会话";
  const task = ask(title, ["A", "B", "C", "D", "E"]);
  await writeFile(join(data, "workspace.json"), JSON.stringify(snapshot));
  await writeFile(join(data, "W-17-合成原件.txt"), evidenceText);

  // Keep the import scanner away from personal conversation logs.
  await mkdir(env.DAILY_WORKBENCH_CODEX_SESSIONS_ROOT);
  await mkdir(join(env.DAILY_WORKBENCH_CLAUDE_SESSIONS_ROOT, "project"), { recursive: true });
  const timestamp = new Date().toISOString();
  const sessionId = randomUUID();
  const rows = ["user", "assistant"].map((role) => ({
    sessionId, cwd: data, timestamp, type: role, message: {
      role, content: role === "user" ? "【合成】扫描一条本地会话" : "仅用于导入验收。",
    },
  }));
  await writeFile(join(env.DAILY_WORKBENCH_CLAUDE_SESSIONS_ROOT, "project", "session.jsonl"),
    rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
  return { title, route: { space: s.id, view: "session", id: task }, choice, short, loop, card };
}

async function waitForHost(child) {
  let output = "", errors = "";
  child.stderr.setEncoding("utf8").on("data", (part) => { errors += part; });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(errors || "隔离宿主启动超时")), 15000);
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.once("exit", () => { clearTimeout(timer); reject(Error(errors || "隔离宿主已退出")); });
    child.stdout.setEncoding("utf8").on("data", (part) => {
      output += part;
      const base = /Daily (http:\/\/127\.0\.0\.1:\d+)/.exec(output)?.[1];
      if (base) {
        clearTimeout(timer);
        resolve(base);
      }
    });
  });
}

let host, app, closed = false;
try {
  const fixture = await seed();
  host = spawn(process.execPath, ["test/host-fixture.mjs", "--regression-license"], {
    cwd, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
  });
  const base = await waitForHost(host);
  const state = async () => (await (await fetch(base + "/api/state")).json()).spaces[0];
  assert.equal((await state()).id, fixture.route.space);
  app = await _electron.launch({
    cwd, args: [".", "--user-data-dir=" + join(data, "profile")],
    env: { ...env, DAILY_WORKBENCH_PORT: new URL(base).port },
  });
  app.once("close", () => { closed = true; });

  const page = await workbenchWindow(app, base);
  await page.locator("#rail button").first().waitFor();
  await page.locator("html[data-desktop-platform=" + process.platform + "]").waitFor({ state: "attached" });
  const islandUrl = base + "/island.html";
  const island = await workbenchWindow(app, base, "/island.html");
  await island.locator("#headline").getByText(/待审批/).waitFor();
  const main = await app.browserWindow(page), islandWindow = await app.browserWindow(island);
  // The host snapshot can arrive before the OS has applied the window's z-order.
  const deadline = Date.now() + 10000;
  while (!(await islandWindow.evaluate((win) => win.isVisible() && win.isAlwaysOnTop()))) {
    if (Date.now() >= deadline) throw Error("灵动岛未显示或未置顶");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const errors = [];
  for (const w of [page, island]) w.on("pageerror", (error) => errors.push(error.message));
  const native = await app.evaluate(({ screen, BrowserWindow }, url) => {
    const window = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === url);
    const { bounds, workArea } = screen.getPrimaryDisplay();
    return { bounds, workArea, island: window.getBounds(), electron: process.versions.electron,
      allSpaces: window.isVisibleOnAllWorkspaces(), floating: window.isAlwaysOnTop(),
      focusable: window.focusable, visible: window.isVisible() };
  }, islandUrl);
  const titlebar = await page.locator(".window-bar").evaluate((bar) => {
    const style = getComputedStyle(bar);
    return { height: style.height, drag: style.getPropertyValue("-webkit-app-region") };
  });
  assert.deepEqual(titlebar, { height: mac ? "40px" : "32px", drag: "drag" });
  assert.equal(native.island.y, native.workArea.y);
  assert.ok(Math.abs(native.island.x + native.island.width / 2 - native.bounds.x - native.bounds.width / 2) <= 1);
  assert.equal(native.visible, true, "灵动岛应可见");
  assert.equal(native.floating, true, "灵动岛应保持置顶");
  assert.equal(native.focusable, false);
  if (mac) assert.equal(native.allSpaces, true);

  async function hideMain() {
    await main.evaluate((win, shouldClose) => { if (shouldClose) win.close(); else win.hide(); }, mac);
    assert.equal(await main.evaluate((win) => win.isVisible()), false);
    assert.equal(await islandWindow.evaluate((win) => win.isVisible()), true);
  }
  await page.locator('#rail [data-id="tasks"]').click();
  await page.locator('#side [data-act="task"][data-id="' + fixture.route.id + '"]').first().click();
  const sessionTitle = page.locator("#main").getByText(fixture.title, { exact: true }).first();
  await sessionTitle.waitFor();
  const sessionState = async () => {
    const current = await state();
    const task = current.tasks.find((row) => row.id === fixture.route.id);
    assert.ok(task?.question?.id && task.origin);
    return { space: current.id, session: task.id, origin: task.origin, question: task.question.id,
      epoch: task.epoch, status: task.status, tasks: current.tasks.length };
  };
  const before = await sessionState();
  await hideMain();
  await island.evaluate((route) => window.dailyIsland.open(route), fixture.route);
  await sessionTitle.waitFor();
  assert.equal(await main.evaluate((win) => win.isVisible()), true);
  const after = await sessionState();
  assert.equal(after.status, "waiting");
  assert.deepEqual(after, before);
  if (mac) {
    await hideMain();
    await app.evaluate(({ app }) => app.emit("activate", {}));
    assert.equal(await main.evaluate((win) => win.isVisible()), true);
  }
  assert.deepEqual(errors, []);

  const result = { verifiedAt: new Date().toISOString(), hostPid: host.pid, platform: process.platform,
    arch: process.arch, electron: native.electron, mainWindow: mac ? "close-and-reopen" : "hide-and-reopen",
    before, after, dockActivationEvent: mac, primaryDisplay: native.bounds, island: native.island };
  const output = process.env.DAILY_MAC_SMOKE_ARTIFACTS;
  if (output) {
    const dir = resolve(output);
    await mkdir(dir, { recursive: true });
    await page.screenshot({ path: join(dir, process.platform + "-workbench.png") });
    await island.screenshot({ path: join(dir, process.platform + "-turn-island.png") });
    await writeFile(join(dir, process.platform + "-session-restore.json"), JSON.stringify(result, null, 2) + "\n");
  }
  console.log(JSON.stringify(result));

  if (manual && !closed) {
    console.log("原件 " + join(data, "W-17-合成原件.txt"));
    console.log("验收步骤见 docs/acceptance/issue20-macos-electron.md。完成原生操作后用 Cmd+Q 退出验收应用。");
    await app.waitForEvent("close", { timeout: 0 });
  } else {
    await app.close();
  }
  // Closing the Electron app leaves the isolated host available until this runner cleans it up.
  const final = await state();
  assert.equal(final.id, fixture.route.space);
  if (manual) {
    const collection = final.loops.find((row) => row.id === fixture.loop)
      ?.collectionCards.find((row) => row.id === fixture.card);
    const drop = final.docs.find((row) => collection?.attachmentDocIds?.includes(row.id) &&
      row.title === "W-17-合成原件.txt");
    const original = drop && await fetch(base + "/media/" + drop.id);
    const answered = (id) => final.tasks.some((row) => row.id === id && !row.question);
    const manualChecks = {
      quickChoiceRecorded: answered(fixture.choice),
      shortAnswerRecorded: answered(fixture.short),
      graphProposalAccepted: final.enterpriseGraph.nodes.some((row) => row.title === "首次人工响应"),
      finderFileReadBack: Boolean(original?.ok && await original.text() === evidenceText),
      fixtureConversationImported: final.tasks.some((row) => row.externalSession),
      realProviderDelivered: final.tasks.some((row) => ["codex", "claude"].includes(row.engine) && row.versions?.length),
    };
    console.log(JSON.stringify({ manual: manualChecks }));
    if (output) await writeFile(join(resolve(output), "darwin-manual.json"),
      JSON.stringify({ ...result, manual: manualChecks }, null, 2) + "\n");
  }
} finally {
  try {
    if (app && !closed) await app.close();
  } finally {
    if (host && host.pid && host.exitCode === null && host.signalCode === null) {
      const done = once(host, "exit");
      host.kill();
      await done;
    }
    await rm(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 });
  }
}
