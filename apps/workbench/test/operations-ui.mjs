import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "miradesk-operations-"));
const binary = process.env.MIRADESK_TEST_EXE;
const host = spawn(process.execPath, ["test/host-fixture.mjs", "--regression-license", ...(binary ? [join(dirname(binary), "resources/app/host.mjs")] : [])], {
  cwd: root,
  env: { ...process.env, MIRADESK_DATA: dir, MIRADESK_PORT: "0" },
  windowsHide: true,
  stdio: ["ignore", "pipe", "pipe"],
});
let app;
try {
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("宿主启动超时")), 15000);
    host.stdout.on("data", (chunk) => {
      const url = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/);
      if (url) {
        clearTimeout(timer);
        resolve(url[0]);
      }
    });
    host.once("exit", () => {
      clearTimeout(timer);
      reject(Error("宿主提前退出"));
    });
  });
  app = await _electron.launch({
    cwd: root,
    executablePath: binary,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(dir, "profile")],
    env: { ...process.env, MIRADESK_PORT: new URL(base).port },
  });
  const page = await workbenchWindow(app, base),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(10000);
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const heading = (name) =>
    page.getByRole("heading", { name, exact: true }).waitFor();
  await btn("工作空间设置").click();
  await btn("空间名称与说明").click();
  await page.getByLabel("空间名称", { exact: true }).fill("桌面审核空间");
  await page.getByLabel("空间说明", { exact: true }).fill("隔离测试数据");
  await btn("保存").click();
  await heading("工作空间设置");
  await btn("空间成员").click();
  await btn("添加成员").click();
  await page.getByLabel("显示名称").fill("设计审阅人");
  await page.getByRole("radio", { name: /访客/ }).check();
  await btn("保存").click();
  await heading("空间成员");
  await page.getByText("设计审阅人", { exact: true }).waitFor();
  await btn("关闭").click();
  await page.locator('#rail [data-id="automation"]').click();
  await page
    .locator("#main")
    .getByRole("button", { name: "新建自动化", exact: true })
    .click();
  await btn("手动设置时间").click();
  await page.getByLabel("任务要求").fill("汇总已审材料");
  await page.getByLabel("执行助手").selectOption({ label: "资料归档员" });
  await page.getByLabel("触发方式").selectOption("cron");
  await page.locator('input[name="cron"]').fill("15 8 * * 1-5");
  await btn("核对执行计划").click();
  await btn("确认授权").click();
  await page
    .locator("#main .dp-job")
    .filter({ hasText: "汇总已审材料" })
    .waitFor();
  await btn("暂停").click();
  await btn("启用").waitFor();
  await btn("立即执行").click();
  await page.getByLabel("触发原因（可选）").fill("桌面验证");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "立即执行" })
    .click();
  await page.getByRole("heading", { level: 1, name: "汇总已审材料", exact: true }).waitFor();
  // Automation produces a conversational receipt. Only an explicitly assigned
  // task has formal review and handoff actions.
  await page.locator("#main").getByText("正文已写好", { exact: true }).waitFor();
  assert.equal(await btn("通过验收").count(), 0);
  assert.equal(await btn("转交本人操作").count(), 0);
  await page.locator('#rail [data-id="chat"]').click();
  await page.locator('#composer [data-act="assign"]').click();
  await page.locator('#dialog select[name="assistant"]').selectOption({ label: "资料归档员 · 本地归档" });
  await page.locator('#dialog [name="text"]').fill("核对已审材料并交接");
  await btn("确认派发").click();
  await page.getByRole("heading", {level:1, name:"核对已审材料并交接",exact:true}).waitFor();
  await btn("通过验收").waitFor();
  await btn("转交本人操作").click();
  await page
    .getByLabel("需要本人在外部应用完成什么")
    .fill("请在原应用核对预览");
  await btn("暂停并交接").click();
  await btn("查看本人操作").click();
  await btn("暂缓处理").click();
  await btn("继续执行").click();
  await btn("查看本人操作").click();
  await btn("已完成，继续执行").click();
  await page.locator("#main .version").filter({ hasText: "第 2 稿" }).waitFor();
  await page.locator('#rail [data-id="automation"]').click();
  await btn("运行记录 (1)").click();
  await page.getByText(/手动触发 ·/).waitFor();
  await btn("关闭").click();
  await page.locator('#rail [data-id="docs"]').click();
  const chooser = page.waitForEvent("filechooser");
  await btn("上传文件").click();
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+pW4kAAAAASUVORK5CYII=",
    "base64",
  );
  await (
    await chooser
  ).setFiles({ name: "测试像素.png", mimeType: "image/png", buffer: png });
  await btn("测试像素.png").click();
  const picture = page.getByRole("img", { name: "测试像素.png" });
  await picture.waitFor();
  await page.waitForFunction(
    () => document.querySelector("img.op-media")?.naturalWidth === 1,
  );
  assert.equal(await page.getByRole("link", { name: "下载原文件" }).count(), 1);
  assert.deepEqual(errors, []);
  console.log(
    "Electron 通过：空间改名、成员分级、Cron、手动运行记录、二进制附件导入和真实图片预览。",
  );
} finally {
  if (app) await app.close();
  if (host.exitCode === null && !host.signalCode) {
    const done = once(host, "exit");
    host.kill();
    await done;
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
