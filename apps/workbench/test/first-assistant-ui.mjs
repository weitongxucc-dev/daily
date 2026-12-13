import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";

const cwd = fileURLToPath(new URL("..", import.meta.url));
const binary = process.env.MIRADESK_TEST_EXE && resolve(process.env.MIRADESK_TEST_EXE);
const data = mkdtempSync(join(tmpdir(), "daily-first-assistant-"));
const env = {
  ...process.env, DAILY_WORKBENCH_DATA: data, DAILY_WORKBENCH_PORT: "0",
  DAILY_WORKBENCH_LAN_IP: "", DAILY_WORKBENCH_SITE_PORT: "",
};
delete env.ELECTRON_RUN_AS_NODE;
const host = spawn(process.execPath, ["test/host-fixture.mjs", "--regression-license",
  ...(binary ? [join(dirname(binary), "resources", "app", "host.mjs")] : [])], {
  cwd, env, windowsHide: true, stdio: ["ignore", "pipe", "inherit"],
});
let app;
try {
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("宿主启动超时")), 15000);
    host.stdout.on("data", (data) => {
      const match = String(data).match(/Daily (http:\/\/127\.0\.0\.1:\d+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    host.once("exit", (code) => {
      clearTimeout(timer);
      reject(Error("宿主退出 " + code));
    });
  });
  app = await _electron.launch({ cwd, executablePath: binary || process.env.DAILY_TEST_ELECTRON,
    env: { ...env, DAILY_WORKBENCH_PORT: new URL(base).port },
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(data, "profile")] });
  const page = await workbenchWindow(app, base);
  page.setDefaultTimeout(15000);
  await page.setViewportSize({ width: 1480, height: 930 });
  const main = page.locator("#main");
  const dialog = page.locator("#dialog");
  const draft = page.getByRole("textbox", { name: "消息或任务要求" });
  const picker = main.getByRole("button", { name: "按职责找助手", exact: true });
  const search = dialog.getByRole("searchbox", { name: "搜索助手或职责" });
  const side = page.locator("#side");
  const snapshot = async () => (await (await fetch(base + "/api/state")).json()).spaces[0];
  const shot = async (name) => {
    if (process.env.DAILY_TEST_ASSISTANT_SHOTS)
      await page.screenshot({ path: join(process.env.DAILY_TEST_ASSISTANT_SHOTS, name), animations: "disabled" });
  };
  const channelDraft = "这是留在工作频道的草稿。";
  await picker.waitFor();
  assert.equal(await page.locator("#shell").getAttribute("data-place"), "chat");
  await shot("workbench-first-assistant.png");
  await draft.fill(channelDraft);
  await picker.click();
  await search.waitFor();
  assert.equal(await search.evaluate((el) => document.activeElement === el), true);
  await search.fill("不存在的职责");
  await dialog.getByText(/没有匹配的助手/).waitFor();
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await draft.inputValue(), channelDraft);
  assert.equal((await snapshot()).tasks.length, 0);

  await picker.click();
  await search.fill("生成带来源");
  const results = dialog.getByRole("group", { name: "可私信的助手" });
  assert.equal(await results.getByRole("button").count(), 1);
  const archivist = results.getByRole("button", { name: /资料归档员.*发私信/ });
  await archivist.waitFor();
  await shot("workbench-assistant-picker.png");
  await archivist.click();
  await main.getByRole("heading", { name: "资料归档员", exact: true }).first().waitFor();
  assert.equal(await draft.evaluate((el) => document.activeElement === el), true);
  assert.equal(await draft.inputValue(), "");
  assert.equal((await snapshot()).tasks.length, 0);
  const back = main.getByRole("button", { name: "返回原频道", exact: true });
  await back.click();
  await main.getByRole("heading", { name: "工作频道", exact: true }).first().waitFor();
  assert.equal(await draft.inputValue(), channelDraft);
  assert.equal(await draft.evaluate((el) => document.activeElement === el), true);

  await picker.click();
  await search.fill("资料归档员");
  await search.press("Enter");
  await back.waitFor();
  const request = "请帮我归档这段合成笔记：W-17 在 09:00 提交，09:12 首次人工响应。";
  await draft.fill(request);
  await main.getByRole("button", { name: "发送", exact: true }).click();
  await main.getByRole("button", { name: "打开本轮稿件 · 第 1 稿", exact: true }).waitFor();
  const state = await snapshot();
  assert.equal(state.tasks.length, 1);
  assert.equal((state.items || []).length, 0);
  const task = state.tasks[0];
  const dm = state.channels.find((channel) => channel.id === task.channel);
  assert.equal(dm.name, "资料归档员");
  assert.ok(dm.messages.some((message) => message.id === task.origin && message.body === request));
  assert.ok(dm.messages.some((message) => message.reply === task.origin && message.artifact === task.versions[0]));
  await shot("workbench-assistant-private-delivery.png");

  await back.click();
  await main.getByRole("button", { name: "派任务", exact: true }).click();
  await dialog.getByLabel("交给谁").selectOption(task.assistant);
  await dialog.getByLabel("工作要求").fill("核对另一条合成记录的归档字段。");
  await dialog.getByRole("button", { name: "确认派发", exact: true }).click();
  await side.getByRole("heading", { name: "会话", exact: true }).waitFor();
  assert.equal((await snapshot()).tasks.length, 2);
  console.log("通过：首屏按职责搜索、无匹配和取消、返回保留草稿、键盘选助手、私信交付，以及显式派发。");
} finally {
  if (app) await app.close();
  if (host.exitCode === null && !host.signalCode) {
    const done = once(host, "exit");
    host.kill();
    await done;
  }
  rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
}
