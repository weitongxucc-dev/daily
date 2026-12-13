import assert from "node:assert/strict";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";

import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";

import { workbenchWindow } from "./main-window.mjs";
import { host } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const shots = process.env.DAILY_TEAM_SHOTS;
const folder = mkdtempSync(join(tmpdir(), "daily-provider-cli-"));
const cli = process.platform === "win32" ? join(folder, "node_modules/@anthropic-ai/claude-code/cli.js") : join(folder, "claude");
const oldPath = process.env.PATH;
let app, h;


let page;
const shot = async name => { if (shots && page) await page.screenshot({path:join(shots, name+".png")}); };
try {
  mkdirSync(dirname(cli), { recursive: true });
  copyFileSync(new URL("./fixtures/chat-question.cjs", import.meta.url), cli);
  chmodSync(cli, 0o755);
  process.env.PATH = folder + delimiter + oldPath;
  h = await host("chat-question", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));

  const name = "写作助手";
  const actor = (await h.snapshot()).assistants.find(a=>a.name===name);
  await h.command("assistant.save",{...actor,engine:"claude",model:"fixture-question",expectedRevision:actor.profileRevision || 0});
  const cwd = fileURLToPath(new URL("../", import.meta.url));
  app = await _electron.launch({ cwd, executablePath: binary, args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "ui")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(15000);
  const main = page.locator("#main");

  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const side = page.locator("#side"), thread = page.locator("#inspect");
  const talk = async text => {
    await main.locator("#draft").fill(text);
    await main.getByRole("button",{name:"发送",exact:true}).click();
  };
  await side.locator(".desk-room").filter({hasText:"资料归档员"}).click();
  await talk("你能做什么");
  await main.getByText(/我在本机归档/).first().waitFor();
  await shot("chat-about");
  await side.locator(".desk-room").filter({hasText:name}).click();
  await talk("的");
  await main.getByText("你想接着改哪一句？", { exact: true }).first().waitFor();
  assert.equal((await h.snapshot()).tasks.length,0);
  await talk("写一封周末读书会的邀请邮件，语气轻松一点。");
  await main.getByText("活动在哪儿，几点开始？",{exact:true}).waitFor();
  assert.equal(await main.getByText(/0 版交付/).count(),0);
  const before = (await h.snapshot()).tasks[0];
  assert.equal(before.status,"waiting");
  await page.reload();
  await main.getByRole("button",{name:"回到待答复的问题"}).click();
  assert.ok(await main.locator(".chat-question textarea").evaluate(el=>el===document.activeElement));
  const trace = (scope, task, epoch) =>
    scope.locator('[data-act="trace.open"][data-id="task:' + task + ':' + epoch + '"]').first();
  await trace(main, before.id, before.epoch).waitFor();
  await main.locator(".chat-trace").getByText("等你确认", { exact: true }).first().waitFor();
  await shot("chat-ask");
  await main.locator("#msg-" + before.origin).getByRole("button", { name: "在话题中回复", exact: true }).click();
  await thread.locator(".chat-question textarea").fill("周六下午两点，二楼阅览室。");
  await thread.getByRole("button",{name:"答复并继续"}).click();
  const live = thread.locator(".answer-stream");
  await live.filter({hasText:"周六一起读书"}).waitFor();
  assert.equal(await live.innerText(), "周六一起读书吗？");
  assert.equal((await h.snapshot()).tasks[0].versions.length,0);
  await shot("chat-stream");
  await thread.locator(".bubble").getByText(/带上一本你喜欢的书/).first().waitFor();
  assert.equal(await live.count(),0);
  const state = await h.snapshot();
  const draft = state.docs.find(doc => doc.id === state.tasks[0].versions[0]);
  await trace(thread, before.id, draft.runEpoch).waitFor();
  assert.equal(state.tasks.length,1);
  assert.equal(state.tasks[0].id,before.id);
  assert.equal(state.tasks[0].versions.length,1);
  assert.equal(state.tasks[0].question,null);
  assert.ok(state.tasks[0].notes.some(n=>n.includes("二楼阅览室")));
  assert.equal(await thread.locator(".chat-trace li").getByText(/建立会话|完成本轮|已生成回复/).count(),0);
  assert.equal(await main.locator(".question-jump").count(),0);
  await shot("chat-thread");
  await thread.getByRole("button",{name:"回到原消息"}).click();
  await trace(main, before.id, draft.runEpoch).waitFor();
  await shot("chat-done");
  assert.deepEqual(errors,[]);
  console.log("PASS",before.id, state.tasks[0].status, state.tasks[0].versions.length);
} catch (e) {
  await shot("chat-error");
  throw e;
} finally {
  process.env.PATH = oldPath;
  try { if (app) await app.close(); } finally {
    try { if (h) await h.close(); } finally { rmSync(folder, { recursive: true, force: true, maxRetries: 5 }); }
  }
}
