import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";

const cwd = fileURLToPath(new URL("..", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "desk-plans-pages-"));
const env = {
  ...process.env,
  MIRADESK_PORT: "0",
  MIRADESK_DATA: dir,
  MIRADESK_LAN_IP: "",
  MIRADESK_SITE_PORT: "",
};
const host = spawn(process.execPath, ["host.mjs"], {
  cwd,
  env,
  windowsHide: true,
  stdio: ["ignore", "pipe", "pipe"],
});
let app,
  stage = "宿主启动";
try {
  const base = await new Promise((ok, fail) => {
    const timer = setTimeout(() => fail(Error("启动超时")), 15000);
    host.stdout.on("data", (chunk) => {
      const m = String(chunk).match(/Daily (http:\/\/127\.0\.0\.1:\d+)/);
      if (m) {
        clearTimeout(timer);
        ok(m[1]);
      }
    });
    host.once("exit", () => {
      clearTimeout(timer);
      fail(Error("宿主退出"));
    });
  });
  const space = async () =>
    (await (await fetch(base + "/api/state")).json()).spaces[0];
  app = await _electron.launch({
    cwd,
    env: { ...env, MIRADESK_PORT: new URL(base).port },
    args: [".", "--disable-gpu", "--user-data-dir=" + join(dir, "ui")],
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(9000);
  const errs = [];
  page.on("pageerror", (err) => errs.push(err.message));
  const btn = (label, root = page) =>
    root.getByRole("button", { name: label, exact: true });
  const dlg = page.locator("#dialog");
  async function nav(label) {
    await btn(label, page.locator("#rail")).click();
  }
  async function capture(name) {
    if (process.env.MIRADESK_SHOTS) {
      const folder = resolve(process.env.MIRADESK_SHOTS);
      mkdirSync(folder, { recursive: true });
      await page.screenshot({ path: join(folder, name + ".png") });
    }
  }
  stage = "自动化空状态";
  await nav("自动化");
  await page.getByRole("heading", { name: "还没有自动化" }).waitFor();
  await capture("automation");
  for (let i = 0; i < 4; i++) {
    stage = "预设与归档 " + i;
    await page
      .locator('[data-act="plans.example"][data-id="' + i + '"]')
      .click();
    assert.equal(
      await dlg.getByLabel("触发方式").inputValue(),
      ["cron", "interval", "once", "cron"][i],
    );
    await btn("核对执行计划", dlg).click();
    await btn("确认授权", dlg).click();
    await dlg.waitFor({ state: "hidden" });
    assert.equal((await space()).schedules.length, i + 1);
    await btn("归档", page.locator("#main")).click();
    await btn("归档", dlg).click();
    await dlg.waitFor({ state: "hidden" });
  }
  stage = "归档筛选与恢复";
  await page.locator('[data-act="plans.jobs"][data-id="archive"]').click();
  assert.equal(await page.locator(".dp-job").count(), 4);
  await btn("恢复", page.locator("#main")).first().click();
  await btn("启用", page.locator("#main")).waitFor();
  assert.ok(!(await space()).schedules.find((j) => !j.archived).active);
  stage = "事项空状态";
  await nav("事项");
  await page.getByRole("heading", { name: "事项：团队在做的每件事" }).waitFor();
  await capture("items");
  stage = "导入工单";
  await page.locator('#main [data-act="plans.import"]').click();
  await dlg.getByLabel("工单链接").fill("https://example.test/work/issues/42");
  await dlg.getByLabel("工单标题").fill("核对发布");
  await btn("导入事项", dlg).click();
  await dlg.waitFor({ state: "hidden" });
  await page.getByText("核对发布", { exact: true }).waitFor();
  stage = "周目标归类";
  await page.locator('#side [data-act="plans.newGoal"]').last().click();
  await dlg.getByLabel("目标名称").fill("本周发版");
  await dlg.getByLabel("完成条件").fill("记录可核查");
  await btn("创建目标", dlg).click();
  await dlg.waitFor({ state: "hidden" });
  await btn("关联事项").click();
  await btn("保存", dlg).click();
  await dlg.waitFor({ state: "hidden" });
  let s = await space();
  assert.equal(s.items[0].goal, s.itemGoals[0].id);
  stage = "个人视角";
  await page.locator('#side [data-act="plans.newView"]').last().click();
  await dlg.getByLabel("视角名称").fill("发版查询");
  await dlg.getByLabel("关键词").fill("核对");
  await btn("保存视角", dlg).click();
  await dlg.waitFor({ state: "hidden" });
  await page.getByRole("heading", { name: "发版查询", exact: true }).waitFor();
  await page.locator(".dp-itemopen").click();
  await dlg.getByRole("heading", { name: /核对发布/ }).waitFor();
  assert.deepEqual(errs, []);
  console.log(
    "Electron 实机通过四个预设、归档与恢复、工单导入、目标归类和个人视角。",
  );
} catch (e) {
  throw Error(stage + "：" + e.message, { cause: e });
} finally {
  try {
    if (app) await app.close();
  } finally {
    if (host.exitCode === null) {
      const exited = once(host, "exit");
      host.kill();
      await exited;
    }
    rmSync(dir, {
      recursive: true,
      force: true,
      maxRetries: 4,
      retryDelay: 150,
    });
  }
}
