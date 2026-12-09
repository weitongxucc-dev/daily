import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { initial, makeTask, complete } from "../model.mjs";
import { loopCommand } from "../fde-loops.mjs";
import { scopedSpace, synchronizePrivacy } from "../privacy.mjs";

const cwd = fileURLToPath(new URL("..", import.meta.url)),
  dir = mkdtempSync(join(tmpdir(), "desk-file-ui-"));
const fixture = initial(), space = fixture.spaces[0];
const bot = space.assistants[0];
synchronizePrivacy(space);
const report = makeTask(space, space.channels.find((r) => r.assistantId === bot.id), bot, "本周网页");
complete(space, report, "第一次交付", [{ path: "index.html", text: "<h1>初稿现场</h1>" }]);
complete(space, report, "第二次交付", [
  { path: "details.htm", text: "<h1>明细页</h1>" },
  { path: "index.html", text: '<!doctype html><html><body><h1>复核现场</h1><p>客户验收</p>' +
    '<script type="application/json">{}</script><img src="/test-preview-image"><form><input></form></body></html>' },
]);
const other = makeTask(space, space.channels[0], bot, "另一份网页");
complete(space, other, "另一份交付", [{ path: "elsewhere.html", text: "<p>其他会话</p>" }]);
complete(space, other, "另一份交付更新", [{ path: "elsewhere.html", text: "<p>修改后的网页</p>" }]);
synchronizePrivacy(space);
assert.ok(!scopedSpace(space, "other-member").docs.some((d) => d.task === report.id));
const issue = loopCommand(space, "loop.create", { title: "复核现场问题" });
writeFileSync(join(dir, "workspace.json"), JSON.stringify(fixture));
const env = {
  ...process.env,
  DAILY_WORKBENCH_DATA: dir,
  DAILY_WORKBENCH_PORT: "0",
  DAILY_WORKBENCH_LAN_IP: "",
  DAILY_WORKBENCH_SITE_PORT: "",
  DAILY_WORKBENCH_SITE_ORIGIN: "",
  MIRADESK_DATA: dir,
  MIRADESK_PORT: "0",
  MIRADESK_LAN_IP: "",
  MIRADESK_SITE_PORT: "",
  MIRADESK_SITE_ORIGIN: "",
};
const host = spawn(process.execPath, ["test/host-fixture.mjs", "--regression-license"], {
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
      const u = String(b).match(/Daily (http:\/\/127\.0\.0\.1:\d+)/);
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
    env: { ...env, DAILY_WORKBENCH_PORT: new URL(base).port, MIRADESK_PORT: new URL(base).port },
    args: [".", "--disable-gpu", "--user-data-dir=" + join(dir, "profile")],
  });
  await app.firstWindow();
  for (let n = 0; n < 100 && !page; n++) {
    page = app.windows().find((w) => w.url() === base + "/");
    if (!page) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(page, "未找到当前隔离宿主的 Daily 主窗口");
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const dialog = page.locator("#dialog"),
    submit = (name) =>
      dialog.getByRole("button", { name, exact: true }).click();
  await page.locator("#rail [data-id=workspace]").waitFor();
  await page.locator('#rail [data-id="tasks"]').click();
  await page.locator('#side [data-act="task"][data-id="' + report.id + '"]').first().click();
  const previewRequests = [];
  page.on("request", (request) => {
    if (request.url().includes("/test-preview-image")) previewRequests.push(request.url());
  });
  await page.locator('#toolrail [data-id="browser"]').click();
  const preview = page.frameLocator('iframe[title="交付网页预览"]');
  await preview.getByRole("heading", { name: "复核现场" }).waitFor();
  assert.equal(await preview.locator("script, form, input, img, [href], [src]").count(), 0);
  assert.equal(await page.locator('iframe[title="交付网页预览"]').getAttribute("sandbox"), "");
  const choices = page.getByLabel("交付网页", { exact: true });
  assert.equal(await choices.locator("option").count(), 3);
  await choices.selectOption({ label: "第 1 稿 · index.html" });
  await preview.getByRole("heading", { name: "初稿现场" }).waitFor();
  await choices.selectOption({ label: "第 2 稿 · details.htm" });
  await preview.getByRole("heading", { name: "明细页" }).waitFor();
  assert.deepEqual(previewRequests, []);
  assert.equal(await btn("登记验收观察").count(), 0);
  await page.locator('#side [data-act="task"][data-id="' + other.id + '"]').first().click();
  await preview.getByText("修改后的网页").waitFor();
  await choices.selectOption({ label: "第 1 稿 · elsewhere.html" });
  await btn("登记验收观察").click();
  await dialog.getByLabel("写入公开问题").selectOption(issue);
  await dialog.getByLabel("预期结果").fill("应显示现场结论");
  await dialog.getByLabel("实测结果").fill("初稿只显示会话名称");
  await dialog.getByLabel("证据立场").selectOption("contradicting");
  await submit("写入问题证据");
  await page.getByText("实测 · 初稿只显示会话名称", { exact: true }).waitFor();
  await page.locator('#main [data-act="fde.locate"]').filter({ hasText: "第 1 稿 · elsewhere.html" }).click();
  await preview.getByText("其他会话", { exact: true }).waitFor();
  assert.equal(await choices.locator("option:checked").innerText(), "第 1 稿 · elsewhere.html");
  await btn("在系统浏览器打开").waitFor();
  await page.locator('#rail [data-id="docs"]').click();
  await btn("新建多维表格").click();
  await page.getByLabel("表格名称").fill("发布计划");
  await submit("创建表格");
  await submit("添加记录");
  await dialog.getByLabel("事项", { exact: true }).fill("发布桌面版");
  await page.getByLabel("状态", { exact: true }).fill("已完成");
  await submit("保存记录");
  await submit("查看明细 1");
  await dialog.getByLabel("明细项目").fill("现场复核");
  await dialog.getByLabel("明细说明").fill("确认可安装");
  await submit("添加明细");
  await dialog.getByRole("cell", { name: "现场复核" }).waitFor();
  await submit("返回表格");
  const download = async (button, extension) => {
    await app.evaluate(({ session }, path) => {
      globalThis.fileDeskDownload = new Promise((resolve) => {
        const timeout = setTimeout(() => resolve({ state: "timeout" }), 8000);
        session.defaultSession.once("will-download", (_event, item) => {
          item.setSavePath(path);
          item.once("done", (_event, state) => {
            clearTimeout(timeout);
            resolve({ name: item.getFilename(), state });
          });
        });
      });
    }, join(dir, "delivery" + extension));
    await submit(button);
    const saved = await app.evaluate(() => globalThis.fileDeskDownload);
    assert.equal(saved.state, "completed");
    assert.ok(saved.name.endsWith(extension));
  };
  await download("导出 Excel 工作簿", ".xlsx");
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
  await btn("打开文件详情").click();
  await download("导出 Word 文档", ".docx");
  await submit("专注模式");
  await submit("退出专注");
  await submit("审阅原文");
  await page.locator("#dfSource").evaluate((el) => el.setSelectionRange(1, 4));
  await dialog.getByLabel("审阅意见").fill("请核对这段证据");
  await submit("保存选段意见");
  await submit("定位批注原文");
  assert.equal(await dialog.locator("mark").textContent(), "文件树");
  await submit("关闭");
  await btn("打开文件详情").click();
  await submit("审阅原文");
  await submit("用选段佐证问题");
  await submit("加入证据");
  await dialog.waitFor({ state: "hidden" });
  await page.locator("#main").getByText("复核现场问题", { exact: true }).first().waitFor();
  const afterReview = (await (await fetch(base + "/api/state")).json()).spaces[0];
  const cited = afterReview.loops.find((row) => row.id === issue).evidence.find((row) => row.sourceCommentId);
  assert.equal(cited.sourceRevision, 1);
  assert.equal(cited.sourceDocId, afterReview.docs.find((row) => row.title === "计划.md").id);
  assert.equal(cited.quote, "文件树");
  const edit = await fetch(base + "/api/command", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ requestId: crypto.randomUUID(), op: "doc.edit", params: {
      space: space.id, id: cited.sourceDocId, expectedRevision: 1, title: "计划.md", body: "修订后的现场报告",
    } }),
  });
  assert.equal(edit.status, 200);
  await page.locator('#main [data-act="fde.locate"][data-id="' + cited.id + '"]').click();
  assert.equal(await dialog.locator("mark").textContent(), "文件树");
  await submit("关闭");
  await page.locator('#rail [data-id="workspace"]').click();
  await btn("打开文件详情").click();
  await submit("交给助手");
  await dialog.getByLabel("任务去向").selectOption({ label: "新任务 · 与资料归档员的私信" });
  await dialog.getByLabel("工作要求").fill("归档这份现场报告");
  await submit("确认派发");
  await dialog.waitFor({ state: "hidden" });
  await page.getByText("归档这份现场报告", { exact: false }).first().waitFor();
  await page.locator('#rail [data-id="workspace"]').click();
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
    "Electron 静态网页按稿预览、现场验收写回与定位旧稿、问题证据回查旧版选段、Office 下载、表格明细、工作区及 Git 快照通过。",
  );
} catch (err) {
  console.error(await page?.locator("#dialogContent").textContent({ timeout: 500 }).catch(() => ""),
    await page?.locator("#toast").textContent({ timeout: 500 }).catch(() => ""));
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
