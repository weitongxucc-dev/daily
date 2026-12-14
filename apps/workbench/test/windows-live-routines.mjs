import { previewFixture } from "./running-preview-fixture.mjs";
// Run from apps/workbench. Only --live may use the isolated DeepSeek credential.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { initial } from "../model.mjs";
import { excelWorkbook } from "../public/office-export.js";
import { host } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";
import { openDocumentSseFixture } from "./group-document-sse-fixture.mjs";

const live = process.argv.includes("--live");
const cases = process.argv.slice(2).filter(arg => !arg.startsWith("--"));
const sealed = process.env.DAILY_FULL_DOCUMENT_DPAPI_FILE;
delete process.env.DAILY_FULL_DOCUMENT_DPAPI_FILE;
assert.ok(!live || (sealed && existsSync(sealed)), "缺少专用测试凭据");
const cwd = fileURLToPath(new URL("../", import.meta.url));
const binary = resolve(process.env.MIRADESK_TEST_EXE);
const output = process.env.DAILY_ROUTINE_SHOTS;
if (output) mkdirSync(output, {recursive:true});
const h = await host("routines", "127.0.0.1", join(dirname(binary), "resources/app/host.mjs"));
const reportName = "科学的春天.md";
const report = "# 科学的春天\n\n窗台上，甲组记录了3片新叶，乙组记录了5片。";
const fixture = live ? null : await openDocumentSseFixture(prompt => {
  if (prompt.includes("原任务：按各份交稿汇总") || prompt.includes("请交付文件"))
    return ["file", JSON.stringify({delivery:"课堂记录已整理。",files:[{path: reportName, text: report}]})];
  return ["text", "今天读到《科学的春天》，两组观察到3片与5片新叶，共8片。"];
});
const model = "deepseek-flash";
const provider = { id: crypto.randomUUID(), generation: crypto.randomUUID(), credential: crypto.randomUUID(),
  name: "独立验收 DeepSeek", protocol: "openai-chat", access: "owner", enabled: true,
  models: [{ id: model, name: model, efforts: [], manual: true }], checks: {} };
const reference = { providerId: provider.id, engine: "openai", modelId: model };
async function pick(slot) {
  await slot.locator(".model-picker-model").click();
  const picker = page.getByRole("dialog", { name: "模型选择" });
  if(stage==="新档案私信") await shot("01-model");
  await picker.getByRole("searchbox", { name: "搜索模型" }).fill(model);
  await picker.getByRole("button", { name: /deepseek-flash.*独立验收 DeepSeek/ }).click();
  await button(picker, "确认选择").click();
}
function usage(task) {
  const row = task?.usage?.at(-1);
  assert.equal(task?.modelSelection?.providerId, provider.id, "运行必须保留正式供应商来源");
  assert.equal(task.modelSelection.modelId, model);
  assert.equal(row?.requestedModel, model);
  assert.match(row.reportedModel || "", /^deepseek[-.\w]*$/i);
  assert.ok(row.counts?.input > 0 && row.counts?.output > 0, "供应商应上报两个实际计数");
  return { requested: row.requestedModel, reported: row.reportedModel, input: row.counts.input, output: row.counts.output };
}
const state = initial(), space = state.spaces[0];
const writer = space.assistants.find(bot => bot.engine === "claude");
const researcher = space.assistants.find(bot => bot.engine === "codex");
const errors = [], calls = new Map();
let app, page, stage = "启动";
const button = (scope, name) => scope.getByRole("button", {name, exact:true});
const dialog = () => page.locator("#dialog");
const shot = async name => {
  if (output) await page.screenshot({path:join(output, name+".png"), animations:"disabled",timeout:15000});
};
async function openRoom(id) {
  await page.locator('#rail [data-id="chat"]').click();
  await page.locator('#side [data-id="'+id+'"]').first().click();
  await page.locator("#draft").waitFor();
}
async function launch() {
  app = await _electron.launch({cwd, executablePath:binary,
    args:["--disable-gpu","--user-data-dir="+join(h.folder,"desktop")],
    env:{...process.env, DAILY_WORKBENCH_DATA:h.folder, DAILY_WORKBENCH_PORT:new URL(h.base).port}});
  page = await workbenchWindow(app,h.base);
  page.on("pageerror", e=>errors.push(e.message));
  page.setDefaultTimeout(14000);
  const window = await app.browserWindow(page);
  await window.evaluate(w=>{ if(w.isMaximized()) w.unmaximize(); w.setContentSize(1376,796); w.show(); });
  await page.waitForFunction(()=>Math.abs(innerWidth-1376)<5);
}
async function waitFor(read) {
  const deadline = Date.now() + (live ? 155000 : 72000);
  while (Date.now() < deadline) {
    const found = read(await h.snapshot());
    if (found) return found;
    await page.waitForTimeout(360);
  }
  throw Error("等待回执超时");
}
function record(t) {
  assert.ok(t.usage.length);
  for (const [index,row] of t.usage.entries()) {
    const key=t.id+"-"+index;
    if (calls.has(key)) continue;
    calls.set(key,usage({...t,usage:[row]}));
    console.log(stage,JSON.stringify(calls.get(key)));
  }
}
async function send(text) {
  await page.locator("#draft").fill(text);
  await page.locator("#draft").press("Enter");
}
async function delivered(channel, request) {
  return waitFor(s => {
    const t = s.tasks.find(row=>row.channel===channel && row.prompt===request);
    if (!t) return;
    if (["failed","waiting","budget"].includes(t.status)) throw Error("未交付 "+t.status);
    const doc = s.docs.find(d=>d.id===t.versions[0]);
    if (!doc && t.status==="ready") {
      const answer=s.channels.find(c=>c.id===channel).messages.find(m=>m.relatedTask===t.id && m.assistantId===writer.id);
      if (answer) { record(t); return {doc:answer,t}; }
    }
    if (!doc) return;
    record(t);
    return {doc, t};
  });
}
async function privateRun(channel) {
  stage="新档案私信";
  await openRoom(channel);
  await shot("01-first");
  await pick(page.locator("#messageModelPicker"));
  await shot("01-selected");
  await page.locator('#main [data-act="attach"]').click();
  await dialog().getByLabel("新叶观察.xlsx",{exact:true}).check();
  await button(dialog(),"确定").click();
  const question="请根据 Excel 核对《科学的春天》两组新叶数的合计，用阿拉伯数字，直接答一句话，注明单元格。";
  await send(question);
  const first=await delivered(channel, question);
  assert.match(first.doc.body,/8/);
  assert.equal(first.t.inputs.length,1);
  await page.locator("#main .timeline [data-act='trace.open']").last().waitFor();
  const msg=page.locator("#msg-"+first.t.origin);
  await msg.locator(".document-source-snapshot summary").click();
  await msg.getByText("5",{exact:true}).waitFor();
  await shot("02-check");
  await msg.locator(".document-source-snapshot summary").click();
  stage="私信追问";
  const reply="接着上面的合计，给小学生写一句包含总片数的课堂日记，数字用阿拉伯数字。只回复日记。";
  await button(msg,"在话题中回复").click();
  await page.locator("#threadReply").fill(reply);
  await button(page.locator("#threadForm"), "回复").click();
  await page.locator(".threadpane").getByText(/8片|八片/).last().waitFor({timeout:live?125000:18000});
  const next=await waitFor(s=>{
    const all=s.tasks.filter(row=>row.channel===channel);
    if(all.flatMap(row=>row.usage||[]).length!==2) return;
    const latest=all.find(row=>row.id!==first.t.id)||all[0];
    if (latest.status==="failed") throw Error("追问失败");
    if (latest.status!=="ready" && latest.status!=="review") return;
    const doc=s.docs.find(d=>d.id===latest.versions.at(-1));
    const answer=s.channels.find(c=>c.id===channel).messages.filter(m=>m.relatedTask===latest.id && m.assistantId===writer.id).at(-1);
    return {t:latest,body:doc?.body||answer?.body};
  });
  record(next.t);
  assert.match(next.body,/8|八/);
  await shot("03-followup");
  await button(page,"关闭话题").click();
}
async function groupRun(group) {
  stage="群聊分工";
  await openRoom(group);
  const task="为科学课准备观察简报。甲组观察到3片新叶，乙组5片。请写作和研究分工，汇总时请交付文件 科学的春天.md，写明两组数量，数字用阿拉伯数字，约60字。文件首行用 # 科学的春天。";
  await send(task);
  const room=s=>s.channels.find(c=>c.id===group);
  const origin=await waitFor(s=>room(s).messages.find(m=>m.body===task));
  const card=page.locator("#msg-"+origin.id);
  await button(card,"分工协作").click();
  for (const [bot,prompt] of [[writer,"撰写简报开头"],[researcher,"核实甲组和乙组数字"]]) {
    const slot=dialog().locator('[data-participant="'+bot.id+'"]');
    await slot.locator('[name="join"]').check();
    await slot.locator('[name="instruction"]').fill(prompt+"。给一句话，不生成文件。");
    await pick(slot);
  }
  await dialog().locator(".team-plan").evaluate(el => el.scrollTop = 0);
  await shot("04-preview");
  await dialog().locator(".team-advanced summary").click();
  await dialog().locator('[name="summaryAssistant"]').selectOption(writer.id);
  await pick(dialog().locator("#teamLeadModel"));
  await shot("04-roles");
  await dialog().locator(".team-plan").evaluate(el => el.scrollTop = 0);
  await shot("04-confirm");
  await button(dialog(),"确认分工").click();
  const run=await waitFor(s=>{
    const r=room(s).messages.find(m=>m.id===origin.id).teamRun;
    if (["failed","revoked","canceled","budget"].includes(r?.status)) throw Error("分工未完成 "+r.status);
    return r?.status==="completed" && r;
  });
  assert.equal(run.steps.length,3);
  const s=await h.snapshot();
  for (const step of run.steps) record(s.tasks.find(t=>t.id===step.task));
  const result=room(s).messages.find(m=>m.teamSummary && m.reply===origin.id);
  const doc=s.docs.find(d=>d.id===result.artifact);
  const file=doc.files.find(f=>f.path===reportName);
  assert.match(file.text,/3/);
  assert.match(file.text,/5/);
  await page.locator("#readerDock #documentPreview").getByText(/科学的春天/).first().waitFor();
  await shot("05-team");
  await page.locator("#messageModelPicker .model-picker-model").click();
  await shot("05-dock-picker");
  await page.keyboard.press("Escape");
  stage="重启找回交稿";
  await app.close();
  await h.stop();
  await h.start();
  await launch();
  await openRoom(group);
  await page.locator('#main [data-act="doc"][data-id="'+doc.id+'"]:visible').first().click();
  await page.locator("#readerDock #documentPreview").getByText(/科学的春天/).first().waitFor();
  await shot("06-reopen");
}
async function scheduledRun(channel) {
  stage="自然语言定时执行";
  await page.locator('#rail [data-id="automation"]').click();
  await button(page.locator("#main"),"新建自动化").click();
  const prompt="请用一句话提醒自然课同学记录今天的新叶数。回复必须包含“新叶”，不创建文件。";
  await dialog().locator('[name="plan"]').fill("30秒后，"+prompt);
  await button(dialog(),"核对执行计划").click();
  await dialog().locator('[name="assistant"]').selectOption(writer.id);
  await dialog().locator('[name="channel"]').selectOption(channel);
  await button(dialog(),"核对执行计划").click();
  await button(dialog(),"确认授权").waitFor();
  assert.equal((await h.snapshot()).schedules.length,0);
  assert.match(await dialog().innerText(),/deepseek-flash/i);
  await shot("07-plan");
  await button(dialog(),"确认授权").click();
  const job=await waitFor(s=>s.schedules[0]);
  assert.equal(job.channel,channel);
  assert.equal(job.assistant,writer.id);
  assert.ok(job.at>Date.now());
  await app.close();
  await h.stop();
  await h.start();
  await launch();
  await openRoom(channel);
  const done=await waitFor(s=>{
    const current=s.schedules.find(r=>r.id===job.id);
    const rows=s.tasks.filter(t=>t.schedule===job.id || t.id===current.lastTask);
    if (!rows.length) return;
    assert.equal(rows.length,1);
    const t=rows[0];
    if (t.status==="failed") throw Error("定时任务失败");
    return t.usage?.length && ["ready","review"].includes(t.status) && t;
  });
  record(done);
  assert.equal(done.channel,channel);
  const s=await h.snapshot();
  const response=s.channels.find(c=>c.id===channel).messages.find(m=>m.relatedTask===done.id && m.assistantId===writer.id);
  assert.match(response.body,/新叶/);
  assert.equal(s.schedules[0].active,false);
  await page.locator("#msg-"+response.id).waitFor();
  await shot("08-return");
}
async function previewRun(channel) {
  stage="运行页验收清单";
  const fixture=await previewFixture({version:"spring-19"});
  try {
    await openRoom(channel);
    const request="给《科学的春天》课堂观察页写两条简短验收要求：切换乙组，提交后只新增一条记录。只给两句文字，不要创建文件。";
    await send(request);
    const {t,doc}=await delivered(channel,request);
    assert.match(doc.body,/乙组|两组/);
    const card=page.locator("#msg-"+t.origin);
    await card.hover();
    await card.locator('[data-act="thread"]').first().click();
    await page.locator("#threadReply").fill("保留课堂复核草稿");
    await button(page,"运行服务预览").click();
    await dialog().getByLabel("本机服务端口").fill(String(fixture.port));
    await button(dialog(),"登记并授权预览").click();
    await button(dialog(),"在右栏打开").click();
    const dock=page.locator("#runPreviewDock");
    await dock.waitFor();
    stage="右栏筛选和测试提交";
    const pages=async()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().flatMap(w=>w.contentView.children)
      .filter(c=>c.webContents && c.getVisible()).map(c=>({url:c.webContents.getURL(),bounds:c.getBounds()})));
    const link="http://127.0.0.1:"+fixture.port;
    const visible=async path=>{
      for(let i=0;i<80;i++){
        const match=(await pages()).find(c=>c.url===link+path && c.bounds.width>160);
        if(match) return match;
        await page.waitForTimeout(150);
      }
      throw Error("运行服务未出现在侧栏");
    };
    const child=await visible("/preview");
    assert.ok(child.bounds.x>300);
    const interact=async (path,js)=>app.evaluate(async ({BrowserWindow},[url,code])=>{
      const view=BrowserWindow.getAllWindows().flatMap(w=>w.contentView.children).find(c=>c.webContents?.getURL()===url && c.getVisible());
      return view.webContents.executeJavaScript(code);
    },[link+path,js]);
    assert.equal(await interact("/preview",`const sel=document.querySelector("#group");
      sel.value="乙组";sel.dispatchEvent(new Event("change"));document.querySelector("#filtered").textContent`),"乙组观察");
    await interact("/preview",`document.querySelector("input").value="核对乙组";document.querySelector("form").requestSubmit();true`);
    await visible("/submit");
    assert.equal(fixture.submissions(),1);
    assert.match(await interact("/submit","document.body.innerText"),/已保存测试记录 1 条/);
    if (output) {
      await page.waitForTimeout(500);
      const png=await app.evaluate(async ({BrowserWindow,desktopCapturer},url)=>{
        const win=BrowserWindow.getAllWindows().find(w=>w.contentView.children.some(c=>c.webContents?.getURL()===url));
        const child=win.contentView.children.find(c=>c.webContents?.getURL()===url);
        const service=(await child.webContents.capturePage()).toPNG().toString("base64");
        const sources=await desktopCapturer.getSources({types:["window"],thumbnailSize:{width:1900,height:1200}});
        const view=sources.find(source=>source.id===win.getMediaSourceId());
        return {service,desktop:view?.thumbnail.toPNG().toString("base64")};
      },link+"/submit");
      writeFileSync(join(output,"09-service.png"),Buffer.from(png.service,"base64"));
      if(png.desktop) writeFileSync(join(output,"09-running.png"),Buffer.from(png.desktop,"base64"));
    }
    stage="验收观察回传";
    await button(dock,"带回会话").click();
    await dialog().locator('[name="expected"]').fill("切到乙组后提交一条测试观察");
    await dialog().locator('[name="actual"]').fill("显示乙组观察，提交后显示已保存测试记录 1 条");
    await button(dialog(),"核对回传内容").click();
    await button(dialog(),"附上当前预览截图").click();
    await dialog().getByText("本次将附上运行预览截图").waitFor();
    const records=s=>s.channels.find(c=>c.id===channel).messages.filter(m=>m.runningObservation);
    assert.equal(records(await h.snapshot()).length,0);
    await shot("10-review");
    await button(dialog(),"确认发送到原话题").click();
    const sent=await waitFor(s=>records(s)[0]);
    assert.equal(sent.reply,t.origin);
    assert.equal(sent.runningObservation.serviceRun,fixture.runId);
    assert.ok(sent.runningObservation.screenshot);
    assert.equal(await page.locator("#threadReply").inputValue(),"保留课堂复核草稿");
    await button(dock,"停止预览授权").click();
    await dock.waitFor({state:"detached"});
    assert.equal((await pages()).length,0);
    await page.keyboard.press("Escape");
    await shot("11-observation");
  } finally { await fixture.close(); }
}
try {
  await h.stop();
  const vault=join(h.folder,"model-vault");
  mkdirSync(vault,{recursive:true});
  const credential=join(vault, provider.credential+".dpapi");
  if (live) copyFileSync(sealed,credential);
  else writeFileSync(credential,execFileSync("powershell.exe",["-NoProfile","-Command",
    "Add-Type -AssemblyName System.Security;[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes('document-sse-fixture-only'),$null,'CurrentUser'))"],
    {windowsHide:true,encoding:"utf8"}).trim());
  provider.endpoint=fixture?.endpoint || "https://api.deepseek.com";
  space.modelProviders=[provider];
  for (const bot of [writer,researcher]) bot.modelSelection={...reference,source:"provider"};
  writeFileSync(join(h.folder,"workspace.json"),JSON.stringify(state));
  await h.start();
  const ready=await h.snapshot();
  assert.ok(ready.modelCatalog.some(row=>row.providerId===provider.id && row.available));
  const channel=ready.channels.find(c=>c.assistantId===writer.id && c.privateOwner==="owner").id;
  await h.upload("新叶观察.xlsx",await excelWorkbook({cols:["小组","新叶数"],rows:[["甲","3"],["乙","5"]]}).arrayBuffer());
  const group=await h.command("team.create",{name:"自然课观察组",members:[],assistants:[writer.id,researcher.id],lead:writer.id});
  await launch();
  if (cases.includes("dm")) await privateRun(channel);
  if (cases.includes("group")) await groupRun(group);
  if (cases.includes("schedule")) await scheduledRun(channel);
  if (cases.includes("preview")) await previewRun(channel);
  const final=await h.snapshot();
  assert.equal(final.items.length,0);
  assert.ok(calls.size>0);
  assert.equal(final.tasks.flatMap(t=>t.usage||[]).length,calls.size);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({live,cases,items:0,calls:calls.size,tokens:[...calls.values()].reduce((a,b)=>a+b.input+b.output,0)}));
} catch(e) {
  console.error(stage,e.stack.slice(0,510),errors.slice(0,2));
  if (page && !page.isClosed()) await shot("failed").catch(()=>{});
  process.exitCode=1;
} finally {
  if (app) await app.close().catch(()=>{});
  await h.close();
  await fixture?.close();
}
