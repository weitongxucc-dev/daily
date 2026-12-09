import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";

const cwd = fileURLToPath(new URL("..", import.meta.url)),
  dir = mkdtempSync(join(tmpdir(), "desk-file-ui-"));
const env = {
  ...process.env,
  MIRADESK_DATA: dir,
  MIRADESK_PORT: "0",
  MIRADESK_LAN_IP: "",
  MIRADESK_SITE_PORT: "",
  MIRADESK_SITE_ORIGIN: "",
};
const host = spawn(process.execPath, ["host.mjs"], {
  cwd,
  env,
  windowsHide: true,
  stdio: ["ignore", "pipe", "pipe"],
});
let app, page;
try {
  const base = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(Error("宿主启动超时")), 10000);
    host.stdout.on("data", (b) => {
      const u = String(b).match(/MiraDesk (http:\/\/127\.0\.0\.1:\d+)/);
      if (u) {
        clearTimeout(t);
        resolve(u[1]);
      }
    });
    host.once("exit", () => {
      clearTimeout(t);
      reject(Error("宿主已退出"));
    });
  });
  app = await _electron.launch({
    cwd,
    env: { ...env, MIRADESK_PORT: new URL(base).port },
    args: [".", "--disable-gpu", "--user-data-dir=" + join(dir, "profile")],
  });
  page = await app.firstWindow();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const dialog = page.locator("#dialog"),
    submit = (name) =>
      dialog.getByRole("button", { name, exact: true }).click();
  await page.locator("#rail [data-id=workspace]").waitFor();
  await page.locator('#rail [data-id="docs"]').click();
  await btn("新建多维表格").click();
  await page.getByLabel("表格名称").fill("发布计划");
  await submit("创建表格");
  await submit("添加记录");
  await dialog.getByLabel("事项", { exact: true }).fill("发布桌面版");
  await page.getByLabel("状态", { exact: true }).fill("已完成");
  await submit("保存记录");
  await page.getByLabel("分组", { exact: true }).selectOption("1");
  await dialog.getByRole("heading", { name: "已完成" }).waitFor();
  await page.getByLabel("筛选表格记录").fill("不匹配");
  assert.equal(
    await dialog.getByText("发布桌面版", { exact: true }).count(),
    0,
  );
  await submit("关闭");
  await btn("文件操作 · 发布计划").click();
  await submit("收藏");
  await dialog.waitFor({ state: "hidden" });
  await btn("收藏").click();
  await btn("发布计划").waitFor();
  await btn("文件操作 · 发布计划").click();
  await submit("移入个人回收站");
  await dialog.waitFor({ state: "hidden" });
  await btn("回收站").click();
  await btn("发布计划").waitFor();
  await btn("文件操作 · 发布计划").click();
  await submit("从回收站恢复");
  await dialog.waitFor({ state: "hidden" });
  await page.locator('#rail [data-id="workspace"]').click();
  await btn("添加工作区").last().click();
  await page.getByLabel("工作区名称").fill("项目目录");
  await submit("添加");
  await btn("添加文件夹").click();
  await page.getByLabel("文件夹名称").fill("notes");
  await submit("创建");
  await btn("notes").click();
  await btn("新建").click();
  await submit("新建文件");
  await page.getByLabel("文件名").fill("计划.md");
  await page.getByLabel("正文").fill("从文件树预览这段文字");
  await submit("创建");
  await page
    .locator("#dfPreview")
    .getByText("从文件树预览这段文字", { exact: true })
    .waitFor();
  await btn("记忆").click();
  await btn("编辑记忆").click();
  await dialog.getByLabel("记忆", { exact: true }).fill("按周归档");
  await submit("保存");
  await page.getByText("按周归档", { exact: true }).waitFor();
  await page.reload();
  await page.locator("#rail [data-id=workspace]").waitFor();
  await page.locator('#rail [data-id="workspace"]').click();
  await btn("项目目录").click();
  await btn("记忆").click();
  await page.getByText("按周归档", { exact: true }).waitFor();
  const repo = join(dir, "sample-repository");
  mkdirSync(repo);
  const git = (args) =>
    execFileSync(
      "git",
      [
        "-C",
        repo,
        "-c",
        "user.name=Tester",
        "-c",
        "user.email=test@example.invalid",
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { windowsHide: true, stdio: "ignore" },
    );
  git(["init"]);
  mkdirSync(join(repo, "spec"));
  writeFileSync(join(repo, "spec", "plan.md"), "snapshot-only-content");
  git(["add", "."]);
  git(["commit", "-m", "sample"]);
  writeFileSync(join(repo, "spec", "plan.md"), "uncommitted edit");
  await btn("从其他工具导入").click();
  await dialog.getByLabel("Git 仓库绝对路径").fill(repo);
  await submit("绑定快照");
  await btn("sample-repository").click();
  await btn("spec").click();
  await btn("spec/plan.md").click();
  await page
    .locator("#dfPreview")
    .getByText("snapshot-only-content", { exact: true })
    .waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Electron 资料库表格、筛选分组、收藏、回收、工作区目录与预览、重载后记忆、Git 已提交快照通过。",
  );
} catch (err) {
  console.error(
    await page?.locator("#dialogContent").innerText(),
    await page?.locator("#toast").innerText(),
  );
  throw err;
} finally {
  try {
    if (app) await app.close();
  } finally {
    if (host.exitCode === null) {
      const done = once(host, "exit");
      host.kill();
      await done;
    }
    rmSync(dir, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 250,
    });
  }
}
