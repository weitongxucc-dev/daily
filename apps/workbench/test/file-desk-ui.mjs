import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { initial, makeTask, complete } from "../model.mjs";
import { fileDeskCommand } from "../file-desk.mjs";
import { baseline, corrected, interviewBody, sampleBody } from "./response-time-case.mjs";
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
const consultant = { id: "owner", name: "我", role: "owner" };
const project = fileDeskCommand(space, consultant, "filedesk.workspace", { title: "首次响应诊断" });
const sources = [ ["I-01.md", interviewBody], ["W-17.md", sampleBody] ].map(([path, body]) =>
  fileDeskCommand(space, consultant, "filedesk.file", { workspace: project, path, body }));
const diagnosis = makeTask(space, space.channels[0], space.assistants.find((a) => a.engine === "local"),
  "首次响应诊断 · 证据核对", sources);
complete(space, diagnosis, baseline);
complete(space, diagnosis, corrected);
const intake = makeTask(space, space.channels.find((r) => r.privateOwner === "owner"), bot, "首次响应诊断 · 访谈整理", [sources[0]]);
complete(space, intake, interviewBody);
synchronizePrivacy(space);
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
const binary = process.env.MIRADESK_TEST_EXE;
const host = spawn(process.execPath, ["test/host-fixture.mjs", "--regression-license",
  ...(binary ? [join(dirname(binary),"resources/app/host.mjs")] : [])], {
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
    executablePath: binary,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(dir, "profile")],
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
  const reader = page.locator("#readerDock"), dialog = page.locator("#dialog"),
    submit = async (name) => {
      const button = dialog.getByRole("button", { name, exact:true });
      if (name === "关闭" && !await dialog.isVisible() && await reader.isVisible())
        return reader.getByRole("button", { name:"关闭预览" }).click();
      await button.or(reader.getByRole("button", { name, exact:true })).first().click();
    };
  await page.locator("#rail [data-id=workspace]").waitFor();
  await page.locator('#rail [data-id="tasks"]').click();
  await page.locator('#side [data-act="task"][data-id="' + report.id + '"]').first().click();
  const previewRequests = [];
  page.on("request", (request) => {
    if (request.url().includes("/test-preview-image")) previewRequests.push(request.url());
  });
  await page.locator('#toolrail [data-id="browser"]').click();
  // The static file is opened explicitly in the shared reader since 0.4.16.
  const shot = async name => {
    if (!process.env.DAILY_PHASE2_SHOTS) return;
    await page.screenshot({path:join(process.env.DAILY_PHASE2_SHOTS,name+".png"),animations:"disabled"});
  };
  await page.setViewportSize({width:1360,height:900});
  await page.locator("#deskPreviewFile").waitFor();
  await shot("01-select");
  const openPage = () => btn("在右栏打开 HTML").click();
  const closePage = () => reader.getByRole("button", { name: "关闭预览" }).click();
  await openPage();
  const frame = reader.locator('iframe[title$="原版预览"]');
  const preview = frame.contentFrame();
  await preview.getByRole("heading", { name: "复核现场" }).waitFor();
  assert.equal(await preview.locator("script, form, input, img, [href], [src]").count(), 0);
  // DOM selection requires same-origin access from the host. No script,
  // form, navigation or network permissions may be granted to the document.
  assert.equal(await frame.getAttribute("sandbox"), "allow-same-origin");
  assert.equal(new URL(await frame.getAttribute("src"), page.url()).href, base + "/html-review-frame");
  const policy = await preview.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
  for (const rule of ["default-src 'none'", "script-src 'none'", "form-action 'none'", "object-src 'none'", "img-src data:"])
    assert.ok(policy.split(";").map(s=>s.trim()).includes(rule),rule);
  await reader.getByRole("status").filter({hasText:"1 张图片未加载"}).waitFor();
  assert.equal(await preview.locator("[data-daily-image-omitted]").count(),1);
  await shot("02-preview");
  assert.equal(await preview.locator("[onclick],[onload],object,embed,iframe").count(),0);
  await closePage();
  const choices = page.getByLabel("交付网页", { exact: true });
  assert.equal(await choices.locator("option").count(), 3);
  await choices.selectOption({ label: "第 1 稿 · index.html" });
  await openPage();
  await preview.getByRole("heading", { name: "初稿现场" }).waitFor();
  assert.equal(await reader.getByText(/图片未加载/).count(),0);
  await closePage();
  await choices.selectOption({ label: "第 2 稿 · details.htm" });
  await openPage();
  await preview.getByRole("heading", { name: "明细页" }).waitFor();
  await closePage();
  assert.deepEqual(previewRequests, []);
  assert.equal(await btn("登记验收观察").count(), 0);
  await page.locator('#side [data-act="task"][data-id="' + other.id + '"]').first().click();
  await openPage();
  await preview.getByText("修改后的网页").waitFor();
  await closePage();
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
  await closePage();
  assert.equal(await choices.locator("option:checked").innerText(), "第 1 稿 · elsewhere.html");
  await btn("在系统浏览器打开").waitFor();
  await page.locator('#rail [data-id="docs"]').click();
  const filterLibrary = async (workspace, session, finalOnly) => {
    await btn("筛选").click();
    await dialog.getByLabel("工作区", { exact: true }).selectOption(workspace);
    await dialog.getByLabel("来源会话").selectOption(session);
    await dialog.getByLabel("只看定稿").setChecked(finalOnly);
    await submit("应用筛选");
  };
  const hostCommand = async (op, params) => {
    const response = await fetch(base + "/api/command", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ op, requestId: crypto.randomUUID(), params: { space: space.id, ...params } }),
    });
    assert.equal(response.status, 200, await response.text());
  };
  const results = page.locator("#dfResults");
  await filterLibrary(project, diagnosis.id, false);
  await results.getByText("匹配 2 项资料").waitFor();
  await results.locator('[data-act="files.open"][data-id="' + diagnosis.versions[1] + '"]').click();
  const openDocumentTools = async () => {
    await reader.locator("#documentPreview").waitFor();
    const summary = reader.locator(".reader-controls:not([open]) > summary");
    if (await summary.count()) await summary.click();
  };
  await openDocumentTools();
  await submit("标为定稿");
  await submit("确认定稿");
  await dialog.waitFor({state:"hidden"});
  await openDocumentTools();
  await reader.getByText(/定稿 v2 · 我/).waitFor();
  await submit("关闭");
  await hostCommand("task.revise", { id: diagnosis.id, expectedVersion: diagnosis.versions[1], text: "内部补充次日样本" });
  await results.getByText("匹配 3 项资料").waitFor({ timeout: 30000 });
  const third = (await (await fetch(base + "/api/state")).json()).spaces[0].tasks
    .find((t) => t.id === diagnosis.id).versions[2];
  await hostCommand("task.accept", { id: diagnosis.id, expectedVersion: third });
  await hostCommand("task.archive", { id: diagnosis.id });
  await filterLibrary(project, intake.id, true);
  await results.getByText("匹配 0 项资料").waitFor();
  await results.getByText(/没有匹配的文件/).waitFor();
  await filterLibrary(project, diagnosis.id, true);
  await results.getByText("匹配 1 项资料").waitFor();
  assert.equal(await results.locator('[data-act="files.open"]').getAttribute("data-id"), diagnosis.versions[1]);
  await results.getByRole("button", { name: diagnosis.title, exact: true }).click();
  await reader.locator("#documentPreview").getByText(corrected).waitFor();
  await openDocumentTools();
  await submit("打开来源会话");
  await page.locator("#main").getByText(diagnosis.title, { exact: true }).first().waitFor();
  await page.reload();
  await page.locator('#rail [data-id="docs"]').click();
  await filterLibrary(project, diagnosis.id, true);
  await results.getByText("匹配 1 项资料").waitFor();
  assert.equal(await results.locator('[data-act="files.open"]').getAttribute("data-id"), diagnosis.versions[1]);
  await filterLibrary(project, "", false);
  await results.getByText("匹配 6 项资料").waitFor();
  await results.getByRole("button", { name: intake.title, exact: true }).click();
  await openDocumentTools();
  await reader.getByRole("button", { name: "打开来源会话" }).waitFor();
  // Render the same host response as a visitor. Paired HTTPS authorization is exercised in pairing.test.mjs.
  await page.route("**/api/state", async (route) => {
    const response = await route.fetch();
    const snapshot = await response.json();
    snapshot.actorId = "visitor";
    snapshot.actorRole = "viewer";
    snapshot.localClient = false;
    snapshot.spaces = snapshot.spaces.map((s) => scopedSpace(s, snapshot.actorId));
    await route.fulfill({ response, json: snapshot });
  });
  await hostCommand("filedesk.personal", { id: sources[0], action: "opened" });
  await reader.waitFor({ state: "hidden" });
  assert.equal(await reader.getByRole("button", { name: "打开来源会话", includeHidden: true }).count(), 0);
  await btn("筛选").click();
  assert.equal(await dialog.locator('option[value="' + intake.id + '"]').count(), 0);
  await dialog.getByLabel("工作区", { exact: true }).selectOption(project);
  await dialog.getByLabel("来源会话").selectOption(diagnosis.id);
  await dialog.getByLabel("只看定稿").check();
  await submit("应用筛选");
  await results.getByText("匹配 1 项资料").waitFor();
  assert.equal(await results.locator('[data-act="files.open"]').getAttribute("data-id"), diagnosis.versions[1]);
  await filterLibrary(project, "", false);
  await results.getByText("匹配 5 项资料").waitFor(); // Two shared inputs and three shared drafts.
  assert.equal(await results.getByText(intake.title, { exact: false }).count(), 0);
  await results.locator('[data-act="files.open"][data-id="' + third + '"]').click();
  await openDocumentTools();
  await reader.getByText(/草稿 v3 · 已定稿 v2/).waitFor();
  assert.equal(await reader.getByRole("button", { name: "标为定稿" }).count(), 0);
  await openDocumentTools();
  await submit("打开来源会话");
  await page.locator("#main").getByText(diagnosis.title, { exact: true }).first().waitFor();
  await page.unroute("**/api/state");
  await page.reload();
  await page.locator('#rail [data-id="docs"]').click();
  await results.getByRole("button", { name: "W-17.md", exact: true }).click();
  await openDocumentTools();
  await submit("标为定稿");
  await submit("确认定稿");
  await dialog.waitFor({state:"hidden"});
  await openDocumentTools();
  await submit("编辑 Markdown");
  await dialog.getByLabel("标题", { exact: true }).fill("W-17 内部补记");
  await dialog.getByLabel("Markdown 正文").fill("草稿另行核对");
  await submit("保存版本");
  await dialog.waitFor({state:"hidden"});
  await openDocumentTools();
  await reader.getByText(/草稿 v2 · 已定稿 v1/).waitFor();
  await submit("关闭");
  await filterLibrary(project, "", true);
  await results.getByRole("button", { name: "W-17.md", exact: true }).click();
  await dialog.locator("#libraryVersion").getByText(/W-17 第2行/).first().waitFor();
  assert.equal(await dialog.locator('[name="version"]').inputValue(), "1");
  await submit("关闭");
  await filterLibrary("", "", false);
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
  if (await reader.isVisible()) await reader.getByRole("button",{name:"关闭预览"}).click();
  await btn("打开文件详情").click();
  await openDocumentTools();
  await download("导出 Word 文档", ".docx");
  const focus = reader.getByRole("button", { name: "专注", exact: true });
  await focus.click();
  assert.equal(await focus.getAttribute("aria-pressed"), "true");
  await focus.click();
  assert.equal(await focus.getAttribute("aria-pressed"), "false");
  const readerAction = (name) => reader.getByRole("button", { name, exact: true }).click();
  const legacyReview = async () => {
    await readerAction("文档批注");
    await readerAction("审阅原文与已有批注");
    assert.equal(await page.locator("dialog[open]").count(), 0);
  };
  await legacyReview();
  await page.locator("#dfSource").evaluate((el) => el.setSelectionRange(1, 4));
  await reader.getByLabel("审阅意见").fill("请核对这段证据");
  await readerAction("保存选段意见");
  await readerAction("定位批注原文");
  assert.equal(await reader.locator("mark").textContent(), "文件树");
  assert.equal(await page.locator("dialog[open]").count(), 0);
  await readerAction("返回阅读");
  if (await reader.isVisible()) await reader.getByRole("button",{name:"关闭预览"}).click();
  await btn("打开文件详情").click();
  await legacyReview();
  await readerAction("用选段佐证问题");
  await readerAction("加入证据");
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
  if (await reader.isVisible()) await reader.getByRole("button",{name:"关闭预览"}).click();
  await btn("打开文件详情").click();
  await openDocumentTools();
  await submit("交给助手");
  await dialog.getByLabel("任务去向").selectOption({ label: "新任务 · 与资料归档员的私信" });
  await dialog.getByLabel("工作要求").fill("归档这份现场报告");
  await submit("确认派发");
  await dialog.waitFor({ state: "hidden", timeout: 30000 });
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
    "Electron 资料库组合筛选、定稿定位、访客视图与来源重开、静态网页按稿预览、现场验收写回与定位旧稿、问题证据回查旧版选段、Office 下载、表格明细、工作区及 Git 快照通过。",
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
