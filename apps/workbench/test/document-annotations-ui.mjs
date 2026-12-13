import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { initial } from "../model.mjs";
import { synchronizePrivacy } from "../privacy.mjs";
import { edits, first, late, privateLine, second } from "./annotation-provider-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";
import { host, until } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const cwd = fileURLToPath(new URL("../", import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), "daily-annotations-engines-"));
const fixtureModule = new URL("./annotation-provider-fixture.mjs", import.meta.url).href;
for (const [engine, cli, unix] of [
  ["claude", "@anthropic-ai/claude-code/cli.js", "claude"], ["codex", "@openai/codex/bin/codex.js", "codex"],
]) {
  const path = process.platform === "win32" ? join(scratch, "node_modules", cli) : join(scratch, unix);
  mkdirSync(dirname(path), { recursive: true });
  // The PATH shim is limited to the isolated test host. It implements the two real CLI protocols locally.
  writeFileSync(path, (process.platform === "win32" ? "" : "#!/usr/bin/env node\n") +
    "import(" + JSON.stringify(fixtureModule) + ").then(({run})=>run(" + JSON.stringify(engine) + "," +
    JSON.stringify(scratch) + "));\n", { mode: 0o700 });
}
process.env.PATH = scratch + delimiter + process.env.PATH;
const log = () => readFileSync(join(scratch, "prompt.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
const h = await host("document-annotations", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
let app;
try {
  await h.stop();
  const state = initial(), space = state.spaces[0];
  synchronizePrivacy(space);
  const discussion = space.channels[0].id;
  const id = crypto.randomUUID();
  const body = "# 科学的春天\r\n\r\n" + [first, second, privateLine].join("\r\n\r\n");
  const path = "附件/科学的春天.md";
  space.docs.push({ id, title: "两份观察文档", body: "这是交付说明，不发送给助手。",
    created: new Date().toISOString(), files: [{ path: "第一份.md", text: "# 第一份\n\n与本次任务无关。" }, { path, text: body }] });
  writeFileSync(join(h.folder, "workspace.json"), JSON.stringify(state));
  await h.start();
  await h.command("message.post", { channel: discussion, text: "请一起看看合成的科学观察。", docs: [id] });
  const writer = space.assistants.find((bot) => bot.engine === "claude");
  const researcher = space.assistants.find((bot) => bot.engine === "codex");
  const page = await launch();
  const dock = page.locator("#readerDock");
  const panel = dock.getByRole("region", { name: "文档批注" });
  const preview = dock.locator("#documentPreview");
  async function launch() {
    app = await _electron.launch({ cwd, ...(binary && { executablePath: binary }),
      env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port },
      args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "desktop")] });
    const page = await workbenchWindow(app, h.base);
    page.setDefaultTimeout(16000);
    await page.setViewportSize({ width: 1540, height: 1020 });
    await page.locator('#rail [data-id="chat"]').click();
    return page;
  }
  async function shot(name, active = page) {
    if (process.env.DAILY_ANNOTATION_SHOTS)
      await active.screenshot({ path: join(process.env.DAILY_ANNOTATION_SHOTS, name), animations: "disabled" });
  }
  async function open(active, docId) {
    await active.locator('#main [data-act="doc"][data-id="' + docId + '"]').first().click();
    await active.locator("#readerDock").getByRole("button", { name: "文档批注", exact: true }).click();
    assert.equal(await active.locator("dialog[open]").count(), 0);
  }
  async function add(quote, note) {
    const paragraph = preview.getByText(quote, { exact: true });
    await paragraph.scrollIntoViewIfNeeded();
    const selection = await paragraph.evaluate((paragraph) => {
      paragraph.closest("#documentPreview").focus({ preventScroll: true });
      const range = new Range();
      range.selectNodeContents(paragraph);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      return String(window.getSelection());
    });
    assert.equal(selection, quote);
    await panel.getByRole("button", { name: "添加选段批注" }).click();
    const input = panel.getByRole("textbox", { name: "批注意见" });
    const alert = panel.getByRole("alert");
    await input.or(alert).first().waitFor();
    assert.ok(await input.isVisible(), (await alert.allTextContents()).join(" "));
    await input.fill(note);
    await panel.getByRole("button", { name: "保存意见" }).click();
    await panel.getByRole("article").filter({ hasText: note }).waitFor();
  }
  await page.locator('#main [data-act="doc"][data-id="' + id + '"]').first().click();
  assert.equal(await dock.getByRole("button", { name: "文档批注", exact: true }).count(), 1);
  await dock.getByRole("button", { name: "文档批注", exact: true }).click();
  await panel.waitFor();
  await dock.getByLabel("切换文件").selectOption("1");
  await panel.waitFor({ state: "hidden" });
  assert.equal(await dock.getByRole("button", { name: "文档批注", exact: true }).count(), 1);
  await dock.getByRole("button", { name: "文档批注", exact: true }).click();
  await page.locator("#draft").fill("尚未发送的聊天输入");
  await add(first, "改得更具体");
  await add(second, "核对数据依据");
  await panel.getByRole("button", { name: "添加全文批注" }).click();
  await panel.getByRole("textbox", { name: "批注意见" }).fill("私有全文备忘，暂不发送");
  await panel.getByRole("button", { name: "保存意见" }).click();
  await panel.getByRole("article").filter({ hasText: "私有全文备忘，暂不发送" }).waitFor();
  const card = (note) => panel.getByRole("article").filter({ hasText: note });
  await card("改得更具体").getByLabel("收件助手").selectOption(writer.id);
  await card("核对数据依据").getByLabel("收件助手").selectOption(researcher.id);
  await panel.getByRole("button", { name: "核对收件人与引文" }).click();
  assert.match(await panel.innerText(), new RegExp(writer.name));
  assert.match(await panel.innerText(), new RegExp(researcher.name));
  assert.doesNotMatch(await panel.innerText(), /私有全文备忘/);
  assert.equal(await dock.getByLabel("切换文件").inputValue(), "1");
  assert.equal(await page.locator("#draft").inputValue(), "尚未发送的聊天输入");
  assert.equal(await page.locator("dialog[open]").count(), 0);
  for (const quote of await panel.getByText(/核对发送的引文/).all()) await quote.click();
  await shot("issue93-annotation-confirm.png");
  await panel.getByRole("button", { name: "确认分发" }).click();
  await card("核对数据依据").getByText("需确认", { exact: true }).waitFor();
  await card("改得更具体").getByText("已提修改", { exact: true }).waitFor();
  const proposals = card("改得更具体").locator(".annotation-change");
  await proposals.nth(0).getByRole("button", { name: "接受", exact: true }).click();
  await proposals.nth(0).getByText("已接受", { exact: true }).waitFor();
  await proposals.nth(1).getByRole("button", { name: "拒绝", exact: true }).click();
  await proposals.nth(1).getByText("已拒绝", { exact: true }).waitFor();
  await card("改得更具体").getByRole("button", { name: "标为已解决" }).click();
  await card("改得更具体").getByText("意见已解决", { exact: true }).waitFor();
  assert.equal(await card("核对数据依据").getByRole("button", { name: "标为已解决" }).count(), 0);
  await shot("issue93-annotation-decisions.png");
  const read = (snapshot) => snapshot.docs.find((doc) => doc.id === id).annotationReviews;
  const reviewed = await h.snapshot();
  const rows = read(reviewed);
  assert.ok(rows.every((row) => row.target.fileIndex === 1 && row.target.path === path && row.target.revision === 1));
  assert.deepEqual(rows[0].choices, [true, false]);
  assert.equal(rows[1].feedback.status, "needs_confirmation");
  assert.equal(rows[2].assignment, undefined);
  const calls = log();
  assert.deepEqual(new Map(calls.map((entry) => [entry.engine, entry.input.quote])), new Map([["claude", first], ["codex", second]]));
  assert.equal(calls.length, 2);
  assert.equal((reviewed.items || []).length, 0);
  await panel.getByRole("button", { name: "用已接受修改保存修订稿" }).click();
  await dock.getByRole("heading", { name: "科学的春天 修订稿.md" }).waitFor();
  const saved = (await h.snapshot()).docs.find((doc) => doc.annotationDraft?.doc === id);
  assert.equal(saved.body, body.replace(edits[0].before, edits[0].after));

  await app.close();
  app = undefined;
  await h.stop();
  await h.start();
  const target = { docId: id, fileIndex: 1, revision: 1, path };
  const assignments = rows.slice(0, 2).map((row) => ({ note: row.id, assistant: row.assignment.assistant }));
  await h.command("annotation.dispatch", { target, assignments, teamRevision: null });
  assert.equal((await h.snapshot()).tasks.length, 2);
  assert.equal(log().length, 2);
  const reopened = await launch();
  await reopened.locator('#main [data-act="doc"][data-id="' + id + '"]').first().click();
  await reopened.locator("#readerDock").getByLabel("切换文件").selectOption("1");
  await reopened.locator("#readerDock").getByRole("button", { name: "文档批注", exact: true }).click();
  await reopened.getByText("意见已解决", { exact: true }).waitFor();
  assert.equal(await reopened.getByText("需确认", { exact: true }).count(), 1);

  const lateId = await h.command("doc.save", { title: "旧版回复.md", body: late });
  await h.command("message.post", { channel: discussion, text: "用于版本变更回归", docs: [lateId] });
  const lateTarget = { docId: lateId, fileIndex: -1, revision: 1, path: "旧版回复.md" };
  const lateNote = await h.command("annotation.add", { target: lateTarget, scope: "whole", quote: late, note: "延迟批注" });
  await h.command("annotation.dispatch", { target: lateTarget, assignments: [{ note: lateNote, assistant: writer.id }] });
  await until(log, (entries) => entries.some((entry) => entry.input.quote === late));
  await h.command("doc.edit", { id: lateId, expectedRevision: 1, title: "旧版回复.md", body: "这是更新后的版本。" });
  writeFileSync(join(scratch, "release-late"), "");
  const stale = await until(h.snapshot, (snapshot) => snapshot.tasks.some((task) => task.annotationStale));
  const staleDoc = stale.docs.find((doc) => doc.id === lateId);
  assert.equal(staleDoc.body, "这是更新后的版本。");
  assert.equal(staleDoc.annotationReviews[0].feedback, undefined);
  await open(reopened, lateId);
  await reopened.getByText(/查看旧版批注/).click();
  await reopened.getByText("旧版", { exact: true }).waitFor();
  await shot("issue93-annotation-stale.png", reopened);

  const broken = await h.command("annotation.add", { target, scope: "selection", start: body.indexOf(first),
    end: body.indexOf(first) + first.length, quote: first, note: "格式失败" });
  await h.command("annotation.dispatch", { target, assignments: [{ note: broken, assistant: writer.id }] });
  const failed = await until(h.snapshot, (snapshot) => snapshot.tasks.some((task) =>
    task.annotationReview?.note === broken && task.status === "failed"));
  assert.equal(read(failed).find((row) => row.id === broken).feedback, undefined);

  const outsider = await h.command("member.save", { name: "未入群协作者", role: "member" });
  const viewer = await h.command("member.save", { name: "访客", role: "viewer" });
  const team = await h.command("team.create", { name: "封闭审阅", assistants: [writer.id, researcher.id], lead: researcher.id, members: [] });
  const closed = await h.command("doc.save", { channel: team, title: "群内文档.md", body: privateLine });
  const closedTarget = { docId: closed, fileIndex: -1, revision: 1, path: "群内文档.md" };
  const paired = await h.paired(outsider);
  const reader = await h.paired(viewer);
  assert.ok(!(await paired.snapshot()).spaces[0].docs.some((doc) => doc.id === closed));
  await assert.rejects(paired.command("annotation.add", { target: closedTarget, scope: "whole", quote: privateLine, note: "越权" }), /访问范围/);
  await assert.rejects(reader.command("annotation.add", { target, scope: "whole", quote: body, note: "越权" }), /访客/);
  assert.equal((await paired.snapshot()).spaces[0].docs.find((doc) => doc.id === id).annotationReviews.length, 0);
  console.log("通过：打包阅读器第二文件、批注分发与隔离、逐条取舍、重启去重、旧版及失败反馈、封闭群和访客权限。");
} finally {
  if (app) await app.close();
  await h.close();
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5 });
}
