import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";

const cwd = fileURLToPath(new URL("..", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "desk-platform-ui-"));
const env = {
  ...process.env,
  MIRADESK_DATA: dir,
  MIRADESK_PORT: "0",
  MIRADESK_SITE_PORT: "0",
  MIRADESK_SITE_ORIGIN: "",
  MIRADESK_STRIPE_SECRET: "",
  MIRADESK_LAN_IP: "",
};
const host = spawn(process.execPath, ["test/host-fixture.mjs", "--regression-license"], {
  cwd,
  env,
  windowsHide: true,
  stdio: ["ignore", "pipe", "pipe"],
});
let app,
  page,
  stage = "启动隔离宿主";
try {
  const base = await new Promise((ok, fail) => {
    const timeout = setTimeout(() => fail(Error("宿主启动超时")), 15000);
    host.stdout.on("data", (buf) => {
      const url = buf.toString().match(/Daily (http:\/\/127\.0\.0\.1:\d+)/);
      if (url) {
        clearTimeout(timeout);
        ok(url[1]);
      }
    });
    host.once("exit", () => {
      clearTimeout(timeout);
      fail(Error("宿主退出"));
    });
  });
  const state = async () => (await fetch(base + "/api/state")).json();
  async function seed(op, params) {
    const res = await fetch(base + "/api/command", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ op, params, requestId: crypto.randomUUID() }),
    });
    const body = await res.json();
    assert.equal(res.status, 200, body.error);
    return body.id;
  }
  const a = (await state()).spaces[0],
    bId = await seed("space.create", { name: "联调 B" });
  const b = (await state()).spaces.find((s) => s.id === bId),
    ar = a.channels[0],
    br = b.channels[0];
  const doc = await seed("doc.save", {
    space: a.id,
    title: "独立入口验收",
    body: "本站点已开放。",
  });
  app = await _electron.launch({
    cwd,
    env: { ...env, MIRADESK_PORT: new URL(base).port },
    args: [".", "--disable-gpu", "--user-data-dir=" + join(dir, "ui")],
  });
  page = await workbenchWindow(app, base);
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const press = (name) => btn(name).click();
  const data = (act, id) =>
    page.locator(
      '[data-act="' + act + '"]' + (id ? '[data-id="' + id + '"]' : ""),
    );
  const dialog = page.locator("#dialog");
  async function space(id) {
    await press("切换工作空间");
    const menu = page.getByRole("dialog", { name: "工作空间", exact: true });
    await menu.locator('.space-menu-results [data-space-id="' + id + '"]').last().click();
    await menu.waitFor({ state: "hidden" });
  }
  async function settings(name) {
    await press("工作空间设置");
    await press(name);
  }
  async function close() {
    await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  }

  stage = "授权跨空间公共频道";
  await settings("跨空间连接");
  await press("连接两个频道");
  await page.getByLabel("当前空间频道").selectOption(ar.id);
  await page.getByLabel("对端空间与频道").selectOption(bId + ":" + br.id);
  await press("授权连接");
  await btn("解除连接").waitFor();
  await close();
  stage = "A 分享正文";
  const post = "A 的空间公告",
    reply = "B 已核对正文";
  await page.locator("#draft").fill(post);
  await press("发送");
  const original = page
    .locator(".message")
    .filter({ has: page.getByText(post, { exact: true }) });
  const more = original.getByRole("button", { name: "更多", exact: true });
  await more.focus();
  await page.keyboard.press("Enter");
  const menu = page.locator("#messageMenu");
  await menu.getByRole("button", { name: "工作操作", exact: true }).waitFor();
  assert.equal(await dialog.isVisible(), false);
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  assert.ok(await more.evaluate(el => document.activeElement === el));
  await page.mouse.move(0, 0);
  if (process.env.MIRADESK_TEST_SCREENSHOTS)
    await page.screenshot({ path: join(process.env.MIRADESK_TEST_SCREENSHOTS, "message-actions.png") });
  await more.click();
  await menu.getByRole("button", { name: "工作操作", exact: true }).click();
  await menu.getByRole("button", { name: "分享到其他空间", exact: true }).click();
  await press("分享正文");
  await dialog.waitFor({ state: "hidden" });
  stage = "B 回复并返回 A 原贴";
  await space(bId);
  const mirror = page
    .locator(".message")
    .filter({ has: page.getByText(post, { exact: true }) });
  await mirror.getByRole("button", { name: "跨空间回复", exact: true }).click();
  await page.getByLabel("回复正文").fill(reply);
  await press("发送至两个频道");
  await dialog.waitFor({ state: "hidden" });
  await space(a.id);
  const echo = page
    .locator(".message")
    .filter({ has: page.getByText(reply, { exact: true }) });
  await echo.getByRole("button", { name: post, exact: true }).click();
  const source = (await state()).spaces
    .find((s) => s.id === a.id)
    .channels.find((r) => r.id === ar.id);
  assert.equal(
    source.messages.find((m) => m.body === reply).reply,
    source.messages.find((m) => m.body === post).id,
  );

  stage = "MCP 工具安装、真实试用、绑定";
  await settings("MCP 工具目录");
  await data("tool.install", "text-metrics").click();
  await data("tool.try", "text-metrics").click();
  await page.getByLabel("输入文本").fill("甲乙\n丙丁");
  await press("运行");
  await page.getByRole("heading", { name: "文本统计结果" }).waitFor();
  assert.match(await dialog.locator("pre").innerText(), /4/);
  await close();
  await settings("MCP 工具目录");
  await data("tool.bind", "text-metrics").click();
  const agent = a.assistants.find((x) => x.engine === "local");
  await data("tool.toggle", "text-metrics:" + agent.id).click();
  await dialog.getByRole("button", { name: "停用", exact: true }).waitFor();
  await close();
  assert.ok(
    (await state()).spaces
      .find((s) => s.id === a.id)
      .toolbox["text-metrics"].assistants.includes(agent.id),
  );

  stage = "发布独立站点并关闭访问";
  await data("desk.more").click();
  await data("tab", "globe").click();
  await press("新建发布");
  await page.getByLabel("选择资料").selectOption(doc);
  await dialog.getByRole("button", { name: "发布", exact: true }).click();
  await press("版本记录");
  await press("开放此版到独立站点");
  await press("开放当前版本");
  await btn("关闭独立站点").waitFor();
  const snapshot = await state(),
    pub = snapshot.spaces.find((s) => s.id === a.id).publications[0];
  const address = snapshot.siteOrigin + "/p/" + pub.id + "/";
  const live = await fetch(address);
  assert.equal(live.status, 200);
  assert.match(await live.text(), /本站点已开放/);
  await press("关闭独立站点");
  await press("关闭访问");
  await btn("开放此版到独立站点").waitFor();
  assert.equal((await fetch(address)).status, 404);
  assert.deepEqual(errors, []);
  console.log(
    "Electron 通过：跨空间授权、分享、回复定位，MCP 安装、试用、绑定，独立站点开放与关闭。",
  );
} catch (error) {
  const feedback = page
    ? await page
        .locator("#toast")
        .textContent()
        .catch(() => "")
    : "";
  throw new Error(stage + " · " + feedback, { cause: error });
} finally {
  if (app) await app.close();
  if (host.exitCode === null && !host.signalCode) {
    const done = once(host, "exit");
    host.kill();
    await done;
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
