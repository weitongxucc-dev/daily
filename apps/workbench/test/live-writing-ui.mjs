import assert from "node:assert/strict";
import { dirname, join } from "node:path";

import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";

import { workbenchWindow } from "./main-window.mjs";
import { host } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const shots = process.env.DAILY_ESSAY_SHOTS;

assert.ok(binary && process.env.DAILY_TEST_MODEL && process.env.ANTHROPIC_BASE_URL);
let app,h;
let page;
const shot = async name => { if (shots && page) await page.screenshot({path:join(shots, name+".png")}); };
try {
  h = await host("essay", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));

  const name = "写作助手";
  const actor = (await h.snapshot()).assistants.find(a=>a.name===name);
  await h.command("assistant.save",{...actor,engine:"claude",model:process.env.DAILY_TEST_MODEL,expectedRevision:actor.profileRevision || 0});
  const cwd = fileURLToPath(new URL("../", import.meta.url));
  app = await _electron.launch({ cwd, executablePath: binary, args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "ui")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(15000);
  const main = page.locator("#main");

  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const side = page.locator("#side");
  const talk = async text => {
    await main.locator("#draft").fill(text);
    await main.getByRole("button",{name:"发送",exact:true}).click();
  };

  await page.setViewportSize({width:1440,height:875});
  await side.locator(".desk-room").filter({hasText:name}).click();
  await page.evaluate(()=>{
    window.updates=[];
    new MutationObserver(()=>{
      const n=document.querySelector("#main .answer-stream")?.innerText?.length||0;
      if(n && n!==window.updates.at(-1)?.n) window.updates.push({n,t:Date.now()});
    }).observe(document.body,{childList:true,subtree:true,characterData:true});
  });
  const start=Date.now();
  await talk("你帮我写一篇作文，名字叫《科学的春天》，约 800 字，以一个中学生的口吻写。");
  let streamCaptured = false;
  for(let i=0;i<1200;i++){
    const changes=await page.evaluate(()=>window.updates);
    if(changes.at(-1)?.n>115 && !streamCaptured){await shot("stream");streamCaptured=true;}
    if(i%5===0 && (await h.snapshot()).docs.length) break;
    await page.waitForTimeout(100);
  }
  const first=await h.snapshot(), source=first.docs.at(-1), changes=await page.evaluate(()=>window.updates);
  console.log(JSON.stringify({firstMs:changes[0]?.t-start,updates:changes.length,doneMs:Date.now()-start,source:source?.body?.length,status:first.tasks.map(t=>t.status),files:source?.files?.map(f=>f.path)}));
  assert.ok(source?.firstTextAt);
  await main.locator('[data-act="trace.open"][data-id="task:' + source.task + ':' + source.runEpoch + '"]').first().waitFor();
  await shot("trace");
  assert.ok(source);
  await talk("把刚才这篇作文原文输出成《科学的春天.md》，不要改字。");
  for(let i=0;i<240;i++){
    const s=await h.snapshot();
    if(s.docs.length>first.docs.length || s.tasks.some(t=>["waiting","failed"].includes(t.status)))break;
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(500);
  await shot("export");
  const next=await h.snapshot(), doc=next.docs.find(d=>!first.docs.some(x=>x.id===d.id));
  const file=doc?.title.endsWith(".md") ? {text:doc.body} : doc?.files?.find(f=>f.path?.endsWith(".md"));
  console.log(JSON.stringify({docs:next.docs.map(d=>[d.title,d.body.length,d.files?.map(f=>[f.path,f.text?.length])]),status:next.tasks.map(t=>t.status),same:file?.text?.trim()===source.body.trim()}));
  assert.ok(doc);
  await main.locator('[data-act="doc"][data-id="'+doc.id+'"]').last().click();
  const dock=page.locator("#readerDock"), preview=dock.locator("#documentPreview");
  await preview.waitFor();
  await shot("reader");
  assert.equal(await dock.locator("#readerTitle").innerText(),"科学的春天.md");
  const res=await fetch(new URL(await dock.locator("#documentReaderDownload").getAttribute("href"),h.base));
  assert.equal(await res.text(),source.body);
  assert.ok(source.firstTextAt);
  assert.equal(next.tasks.length,1);
  if (/^(?:#{1,3} |《)/.test(source.body)) {
    await preview.getByRole("heading",{name:/科学的春天/}).first().waitFor();
    assert.ok((await main.locator('[data-act="doc"][data-id="'+source.id+'"]').first().innerText()).length<42);
  }
  assert.equal(await page.locator("dialog[open]").count(),0);
  await dock.getByRole("button",{name:"编辑副本"}).click();
  const editor=dock.locator("#copyEditor");
  await editor.locator("p:not(.work-title)").first().click();
  await page.keyboard.press("Home");
  await page.keyboard.insertText("我把这一天记在了实验本上。");
  for(let i=0;i<6;i++) await page.keyboard.press("Shift+ArrowLeft");
  await dock.getByRole("button",{name:"加粗",exact:true}).click();
  await shot("editor");
  await dock.locator("#copyMode").click();
  const draft=await dock.locator("#copySource").inputValue();
  assert.match(draft,/\*\*了实验本上。\*\*/);
  await dock.locator("#copyMode").click();
  await dock.getByRole("button",{name:"保存副本"}).click();
  await preview.locator("strong").filter({hasText:"实验本上"}).waitFor();
  await shot("saved");
  const updated=await h.snapshot(),copy=updated.docs.find(d=>!next.docs.some(x=>x.id===d.id));
  assert.ok(copy?.privateOwner && copy.privateOwner===doc.privateOwner);
  assert.equal(copy.body.trim(),draft.trim());
  assert.equal(updated.docs.find(d=>d.id===doc.id).body,doc.body);
  assert.equal((await fetch(h.base+"/files/"+copy.id).then(r=>r.text())),draft);
  assert.ok(copy.body.replaceAll("**","").includes("我把这一天记在了实验本上。"));
  await dock.getByRole("button",{name:"引用到对话"}).click();
  assert.equal((await h.snapshot()).tasks.length,1);
  await talk("请根据我在副本首段补的那句话，为这篇作文写一个新的结尾，用上我新增的物品名，限 80 字。只输出结尾。");
  for (let i=0;i<180;i++) {
    if ((await h.snapshot()).docs.length>updated.docs.length) break;
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(400);
  const final=await h.snapshot();
  const revision=final.tasks.find(t=>t.inputs.some(d=>d.id===copy.id));
  assert.ok(revision);
  assert.ok(final.docs.find(d=>d.id===revision.versions.at(-1)).body.includes("实验本"));
  assert.equal(final.docs.find(d=>d.id===copy.id).body,copy.body);
  assert.ok(await preview.isVisible());
  await shot("revision");
  assert.ok(await main.locator("#draft").isEditable());
  assert.deepEqual(errors,[]);
  assert.ok(changes.length>1);
  assert.ok(file && file.text.trim()===source.body.trim());
  console.log("PASS",source.id,doc.id,copy.id);
} catch(e) {
  await shot("error");
  throw e;
} finally {
  try {await app?.close();} finally {await h?.close();}
}
