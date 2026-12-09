import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { roles, teams } from "../public/market-catalog.js";
import { workbenchWindow } from "./main-window.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const data = mkdtempSync(join(tmpdir(), "miradesk-markets-"));
const env = {
  ...process.env,
  MIRADESK_DATA: data,
  MIRADESK_PORT: "0",
  MIRADESK_LAN_IP: "",
  MIRADESK_STRIPE_SECRET: "",
};
const host = spawn(process.execPath, ["host.mjs"], {
  cwd: root,
  env,
  windowsHide: true,
  stdio: ["ignore", "pipe", "pipe"],
});
let app;
try {
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("宿主启动超时")), 12000);
    host.stdout.on("data", (line) => {
      const m = String(line).match(/Daily (http:\/\/127\.0\.0\.1:\d+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    host.once("exit", () => {
      clearTimeout(timer);
      reject(Error("宿主退出"));
    });
  });
  app = await _electron.launch({
    cwd: root,
    args: [".", "--disable-gpu", "--user-data-dir=" + join(data, "electron")],
    env: { ...env, MIRADESK_PORT: new URL(base).port },
  });
  const page = await workbenchWindow(app, base);
  page.setDefaultTimeout(8500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const act = (op, id) =>
    page.locator(
      '[data-act="' +
        op +
        '"]' +
        (id === undefined ? "" : '[data-id="' + id + '"]'),
    );
  await act("tab", "members").click();
  const source = async () =>
    (await (await fetch(base + "/api/state")).json()).spaces[0];
  assert.equal(await page.locator("#mkOffers .mk-team").count(), teams.length);
  await act("market.team", "fde").waitFor();
  await page.getByRole("tab", { name: /助手团/ }).focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.locator("#mkOffers .mk-role-card").count(), roles.length);
  await page.keyboard.press("ArrowLeft");
  await page
    .getByRole("searchbox", { name: "搜索助手、团队", exact: true })
    .fill("出海");
  assert.equal(await page.locator("#mkOffers .mk-team").count(), 1);
  const before = await source();
  await act("market.install", "team:global").click();
  await page.getByLabel("助手引擎").selectOption("codex");
  await page.getByRole("button", { name: "添加到空间", exact: true }).click();
  const added = page.locator("#mkOffers .mk-installed");
  await added.waitFor();
  const initial = await source();
  const newMembers = initial.assistants.filter((a) => !before.assistants.some((member) => member.id === a.id));
  const overseasTeam = teams.find((team) => team.id === "global");
  assert.deepEqual(newMembers.map((a) => a.marketRole).sort(), [...overseasTeam.roleIds].sort());
  assert.ok(newMembers.every((a) => a.engine === "codex"));
  const probe = page.getByRole("searchbox", {
    name: "搜索助手和成员",
    exact: true,
  });
  await probe.fill("翻译");
  await page.locator("#mkRoster button.mk-side-row").click();
  await page.getByRole("heading", { name: "翻译", exact: true }).waitFor();
  await act("tab", "plugins").click();
  await act("market.expand", "communication").click();
  assert.ok(
    await page
      .locator("#mkDirectory")
      .getByText("Granola", { exact: true })
      .count(),
  );
  const query = page.getByRole("searchbox", { name: "搜索插件", exact: true });
  await query.fill("Slack");
  await act("market.connector", "slack-official").first().click();
  await page
    .getByLabel("Streamable HTTP 地址")
    .fill("http://127.0.0.1:32191/mcp");
  await page.getByRole("button", { name: "保存配置", exact: true }).click();
  await page.getByRole("heading", { name: /已配置的服务/ }).waitFor();
  const saved = await source();
  assert.equal(saved.connectors[0].url, "http://127.0.0.1:32191/mcp");
  await query.fill("");
  await act("market.pluginTab", "packs").click();
  await act("market.tool", "text-metrics").click();
  await page.getByRole("button", { name: "管理", exact: true }).waitFor();
  assert.ok((await source()).toolbox["text-metrics"]);
  await act("market.pack").click();
  await act("market.pack").waitFor({ state: "detached" });
  assert.equal(Object.keys((await source()).toolbox).length, 3);
  await act("market.pluginTab", "skills").click();
  await act("market.skill", "会议纪要").click();
  await page.getByRole("button", { name: "分配助手", exact: true }).waitFor();
  await act("market.pluginTab", "cli").click();
  await act("market.engine", "codex").click();
  await page
    .locator("dialog")
    .getByRole("heading", { name: "Codex", exact: true })
    .waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "成员及插件实测：助手团队搜索、加入、定位，连接器分组与配置，工具安装、技能入库、CLI 状态。",
  );
} finally {
  if (app) await app.close();
  if (host.exitCode === null && !host.signalCode) {
    const done = once(host, "exit");
    host.kill();
    await done;
  }
  rmSync(data, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 250,
  });
}
