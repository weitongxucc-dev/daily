import assert from "node:assert/strict";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { host, seedEvidence, until } from "./network-fixture.mjs";

const cwd = fileURLToPath(new URL("..", import.meta.url));
const apps = [], hosts = [], errors = [];
async function open(host) {
  const app = await _electron.launch({
    cwd,
    env: { ...process.env, DAILY_WORKBENCH_PORT: new URL(host.base).port,
      DAILY_WORKBENCH_DATA: host.folder },
    args: [".", "--disable-gpu", "--user-data-dir=" + join(host.folder, "profile")],
  });
  apps.push(app);
  const page = await workbenchWindow(app, host.base);
  page.setDefaultTimeout(12000);
  page.on("pageerror", (error) => errors.push(error.message));
  return page;
}

const button = (page, name) => page.getByRole("button", { name, exact: true });
const dialog = (page) => page.locator("#dialog");
async function overview(page) {
  await button(page, "工作空间设置").click();
  await button(page, "空间与组网").click();
  await dialog(page).getByRole("heading", { name: "空间与组网", exact: true }).waitFor();
}

try {
  const source = await host("source-ui"); hosts.push(source);
  const target = await host("target-ui"); hosts.push(target);
  const grant = await seedEvidence(target);
  const from = await open(source), to = await open(target);
  const sourceSnapshot = await source.snapshot();
  const channel = sourceSnapshot.channels[0].id;
  await overview(from);
  await button(from, "邀请空间").click();
  await dialog(from).locator('[name="peer"]').fill(JSON.stringify((await target.snapshot()).network.card));
  const outbound = dialog(from).getByLabel("允许指定成员向此项目派单");
  const inbound = dialog(from).getByLabel("允许汇总回到来源话题");
  assert.equal(await outbound.isChecked(), false);
  assert.equal(await inbound.isChecked(), false);
  await outbound.check();
  await inbound.check();
  await button(from, "生成邀请").click();
  await dialog(from).getByText(/派单受限 · 等待对端接受邀请/).waitFor();
  const invite = await dialog(from).getByLabel("发给对端管理员的邀请").inputValue();
  const id = JSON.parse(JSON.parse(invite).body).id;

  await overview(to);
  await button(to, "接受邀请").click();
  const accepting = dialog(to);
  await accepting.locator('[name="invitation"]').fill(invite);
  await accepting.locator('[name="channel"]').selectOption(grant.channel);
  await accepting.locator('[name="assistant"]').selectOption(grant.assistant);
  await accepting.locator('[name="audio"]').selectOption(grant.interview.doc);
  await accepting.locator('[name="audioRef"]').fill(grant.interview.ref);
  await accepting.locator('[name="sheet"]').selectOption(grant.workbook.doc);
  await accepting.locator('[name="sheetRef"]').fill(grant.workbook.ref);
  const execution = accepting.getByLabel("允许受托助手只读核对");
  const returns = accepting.getByLabel("允许管理员逐单批准回传");
  assert.equal(await execution.isChecked(), false);
  assert.equal(await returns.isChecked(), false);
  await execution.check();
  await returns.check();
  await button(to, "授权接收").click();

  const link = async (host) => (await host.snapshot()).network.links.find((row) => row.id === id);
  await until(() => link(source), (row) => row.accepted && row.presence.execute);
  await button(from, "刷新状态").click();
  await button(from, "前往项目频道派单").click();
  await dialog(from).waitFor({ state: "hidden" });
  const dispatch = async () => {
    const message = await source.command("message.send", { channel, text: "核对首次响应 W-17" });
    return source.command("mesh.dispatch", { link: id, message, ticket: "W-17" });
  };
  const delivered = await dispatch();
  await until(() => link(target), (row) => row.jobs[0]?.state === "review");
  await button(to, "刷新状态").click();
  await button(to, "批准汇总回传").click();
  await button(to, "批准汇总回传").click();
  await until(() => link(target), (row) => row.jobs[0]?.state === "delivered");

  const pending = await dispatch();
  await until(() => link(source), (row) => row.jobs[1]?.state === "review");
  await overview(from);
  await button(from, "离网").click();
  await dialog(from).getByText(/此连接有 1 条未完成委派/).waitFor();
  if (process.env.DAILY_NETWORK_UI_SCREENSHOT)
    await from.screenshot({ path: process.env.DAILY_NETWORK_UI_SCREENSHOT });
  await button(from, "离开协作网络").click();
  await dialog(from).getByText(/本空间已离网/).first().waitFor();
  assert.equal(await button(from, "前往项目频道派单").count(), 0);
  const end = await until(() => link(target), (row) => row.presence.state === "left");
  assert.equal(end.jobs.find((row) => row.id === delivered).state, "delivered");
  assert.equal(end.jobs.find((row) => row.id === pending).state, "blocked");
  await button(to, "刷新状态").click();
  await dialog(to).getByText(/回传受限 · 对端已离网/).waitFor();
  assert.equal(await button(to, "批准汇总回传").count(), 0);
  assert.deepEqual(errors, []);
  console.log("Electron：双端初始授权、总览派单入口、审批、离网影响与远端禁用通过。");
} finally {
  try {
    for (const app of apps.reverse()) await app.close();
  } finally {
    await Promise.all(hosts.map((host) => host.close()));
  }
}
