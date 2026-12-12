// Run with node test/session-ui.mjs on a host with Electron installed.
import assert from "node:assert/strict";
import { initial, runCommand } from "../model.mjs";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const data = mkdtempSync(join(tmpdir(), "miradesk-queue-ui-"));
const db = initial(),
  space = db.spaces[0],
  assistant = space.assistants.find((x) => x.engine === "local");
const id = runCommand(db, "task.create", {
  space: space.id,
  channel: space.channels[0].id,
  assistant: assistant.id,
  text: "会话验收样本",
});
const source = runCommand(db, "message.send", {
  space: space.id,
  channel: space.channels[0].id,
  text: "安排字段清理",
});
space.tasks[0].status = "paused";
for (const text of ["第一项", "第二项"])
  runCommand(db, "session.enqueue", { space: space.id, id, text });
const legacyTask=runCommand(db,"task.create",{space:space.id,channel:space.channels[0].id,assistant:space.assistants.find(a=>a.engine==="codex").id,text:"历史用量离线样本"});
const history=space.tasks.find(t=>t.id===legacyTask);
history.status="archived";
history.events.push({id:"meter",at:new Date().toISOString(),kind:"engine",body:"Codex 完成本轮 · 输入 23、输出 7 token"});
writeFileSync(join(data, "workspace.json"), JSON.stringify(db));
const host = spawn(process.execPath, ["test/host-fixture.mjs", "--regression-license"], {
  cwd: root,
  env: { ...process.env, MIRADESK_PORT: "0", MIRADESK_DATA: data },
  windowsHide: true,
  stdio: ["ignore", "pipe", "pipe"],
});
let app;
try {
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("宿主启动超时")), 10000);
    host.stdout.on("data", (b) => {
      const m = String(b).match(/http:\/\/127\.0\.0\.1:\d+/);
      if (m) {
        clearTimeout(timer);
        resolve(m[0]);
      }
    });
    host.once("exit", () => {
      clearTimeout(timer);
      reject(Error("宿主已退出"));
    });
  });
  app = await _electron.launch({
    args: [".", "--disable-gpu", "--user-data-dir=" + join(data, "ui")],
    cwd: root,
    timeout: 20000,
    env: { ...process.env, MIRADESK_PORT: new URL(base).port },
  });
  const page = await workbenchWindow(app, base);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(12000);
  await page.locator("#draft").waitFor();
  await page.locator('#rail [data-id="tasks"]').click();
  await page.locator('[data-act="session-board"][data-id="agents"]').click();
  await page.locator(".assistant-overview .taskcard").click();
  await page
    .locator(".session-queue li")
    .nth(1)
    .getByRole("button", { name: "上移" })
    .click();
  await page.waitForFunction(
    () =>
      document.querySelector(".session-queue li p")?.textContent === "第二项",
  );
  await page
    .locator(".session-queue li")
    .first()
    .getByRole("button", { name: /撤回/ })
    .click();
  await page.waitForFunction(
    () => document.querySelector("#note")?.value === "第二项",
  );
  await page.locator('[data-act="session-menu"]').click();
  await page.getByLabel("会话名称").fill("重命名验收");
  await page.getByRole("button", { name: "保存名称" }).click();
  await page.getByRole("heading", { name: "重命名验收" }).waitFor();
  await page.getByRole("button", { name: "继续执行" }).click();
  await page.locator("#main .version").filter({ hasText: "第 2 稿" }).waitFor();
  await page.getByRole("button", { name: "回原消息" }).click();
  const sourceMessage = page.locator("#msg-" + source);
  await sourceMessage.hover();
  await sourceMessage.getByRole("button", { name: "更多", exact: true }).click();
  const messageMenu = page.locator("#messageMenu");
  await messageMenu.getByRole("button", { name: "工作操作", exact: true }).click();
  await messageMenu.getByRole("button", { name: "转为事项", exact: true }).click();
  await page.getByLabel("事项标题").fill("清理字段");
  await page.getByLabel("截止日期").fill("2027-01-02");
  await page.getByLabel("标签（以逗号分开）").fill("样例");
  await page.getByRole("button", { name: "创建事项" }).click();
  await page.getByRole("button", { name: "评论", exact: true }).click();
  await page.locator('#modalForm textarea[name="text"]').fill("请核对列名");
  await page.getByRole("button", { name: "发表" }).click();
  await page
    .locator("#modalForm .events")
    .getByText("请核对列名", { exact: false })
    .waitFor();
  await page.getByRole("button", { name: "派给助手", exact: true }).click();
  await page.getByLabel("执行助手").selectOption(assistant.id);
  await page.getByRole("button", { name: "确认委派" }).click();
  await page.getByRole("button", { name: /查看会话 · 清理字段/ }).click();
  await page
    .locator(".session-items")
    .getByRole("button", { name: "T-1 · 清理字段" })
    .click();
  await page.getByRole("button", { name: "完成事项" }).click();
  await page
    .locator("#modalForm .docmeta")
    .getByText("已完成", { exact: false })
    .waitFor();
  await page.locator("#modalForm [data-act=dismiss]").first().click();
  await page.locator('#rail [data-id="tasks"]').click();
  await page.getByRole("button", { name: "事项看板" }).click();
  await page.getByRole("button", { name: "查看已结束" }).click();
  await page.getByRole("button", { name: "筛选事项" }).click();
  await page.getByLabel("编号、标题或标签").fill("样例");
  await page.getByRole("button", { name: "应用",exact:true }).click();
  await page
    .locator(".item-card")
    .getByRole("button", { name: "T-1 · 清理字段" })
    .click();
  await page.getByRole("button", { name: "重新打开" }).click();
  await page.getByRole("button", { name: "查看来源消息" }).click();
  await sourceMessage.hover();
  await sourceMessage
    .getByRole("button", { name: "T-1", exact: true })
    .waitFor();
  await page.locator('#composer [data-act="poll.create"]').click();
  await page.getByLabel("投票主题").fill("安排哪天讨论？");
  await page.getByLabel("选项 1", { exact: true }).fill("周一");
  await page.getByLabel("选项 2", { exact: true }).fill("周二");
  await page.getByRole("button", { name: "添加选项" }).click();
  await page.getByLabel("选项 3", { exact: true }).fill("周三");
  await page.getByLabel("允许多选").check();
  await page.getByLabel("最多选几项（留空表示不限）").fill("2");
  await page.getByLabel("匿名投票").check();
  await page.getByRole("button", { name: "发布投票" }).click();
  const pollCard = page.locator(".poll-card");
  await pollCard.getByRole("button", { name: "投票", exact: true }).click();
  await page.getByLabel("周一").check();
  await page.getByLabel("周二").check();
  await page.getByRole("button", { name: "提交投票" }).click();
  await pollCard.getByRole("button", { name: "修改投票" }).click();
  await page.getByLabel("周一").uncheck();
  await page.getByLabel("周三").check();
  await page.getByRole("button", { name: "提交投票" }).click();
  await pollCard.getByRole("button", { name: "撤回投票" }).click();
  await page.getByRole("button", { name: "撤回", exact: true }).click();
  await pollCard.getByText("0 人参与", { exact: false }).waitFor();
  await pollCard.getByRole("button", { name: "结束投票" }).click();
  await page
    .locator("#modalForm")
    .getByRole("button", { name: "结束投票" })
    .click();
  await pollCard.getByText("已结束", { exact: false }).waitFor();
  assert.equal(
    await pollCard.getByRole("button", { name: "投票", exact: true }).count(),
    0,
  );
  await page.getByRole("button",{name:"工作空间设置"}).click();
  await page.getByRole("button",{name:"用量与费用估算"}).click();
  await page.locator("#modalForm .usage-list").getByText("输入 23 / 输出 7 · 缓存命中 未上报 · 未设置费率").waitFor();
  await page.getByRole("button",{name:"设置费率"}).click();
  await page.getByRole("button",{name:"添加费率"}).click();
  await page.getByLabel("每百万输入 token").fill("2");
  await page.getByLabel("每百万输出 token").fill("8");
  await page.getByRole("button",{name:"保存费率"}).click();
  await page.locator("#modalForm").getByText("CNY · 输入 2 / 输出 8").waitFor();
  await page.getByRole("button",{name:"返回用量"}).click();
  await page.getByRole("button",{name:"筛选",exact:true}).click();
  await page.locator('#modalForm select[name="engine"]').selectOption("codex");
  await page.getByRole("button",{name:"应用",exact:true}).click();
  const download=join(data,"usage.csv");
  await app.evaluate(({session},target)=>session.defaultSession.once("will-download",(_,item)=>item.setSavePath(target)),download);
  await page.getByRole("button",{name:"导出 CSV"}).click();
  for(let i=0;i<60&&!existsSync(download);i++)await new Promise(r=>setTimeout(r,100));
  assert.match(readFileSync(download,"utf8"),/历史用量离线样本/);
  await page.locator("#modalForm [data-act=dismiss]").first().click();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  assert.deepEqual(errors, []);
  console.log("已验证设置页用量台账、历史无费率、筛选及离线 CSV 下载。");
  console.log(
    "已验证会话全景、队列移动和撤回、会话命名、恢复后自动交付两稿及窄屏布局。",
  );
  console.log(
    "已验证从消息转事项、评论、派给助手、会话关联、完成、按标签过滤、重新打开和返回原消息。",
  );
  console.log("已验证频道发起三选二匿名投票、改票、撤回与发起人结束投票。");
} finally {
  if (app) await app.close();
  if (host.exitCode === null && !host.signalCode) {
    const exited = once(host, "exit");
    host.kill();
    await exited;
  }
  rmSync(data, {
    recursive: true,
    force: true,
    maxRetries: 4,
    retryDelay: 200,
  });
}
