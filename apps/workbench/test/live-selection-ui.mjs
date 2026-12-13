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
  const begin=Date.now();
  await talk("你帮我写一篇作文，名字叫《科学的春天》，约 700 字，以一个中学生的口吻写。标题用一级 Markdown 标题，正文分六段，每段至少三句，一段一个自然段。");
  let streamCaptured = false;
  for(let i=0;i<1200;i++){
    const updatesSeen=await page.evaluate(()=>window.updates);
    if(updatesSeen.at(-1)?.n>115 && !streamCaptured){await shot("stream");streamCaptured=true;}
    if(i%5===0 && (await h.snapshot()).docs.length) break;
    await page.waitForTimeout(100);
  }
  const first=await h.snapshot(), source=first.docs.at(-1), updatesSeen=await page.evaluate(()=>window.updates);
  console.log(JSON.stringify({firstMs:updatesSeen[0]?.t-begin,updates:updatesSeen.length,doneMs:Date.now()-begin,source:source?.body?.length,status:first.tasks.map(t=>t.status),files:source?.files?.map(f=>f.path)}));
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

  const paragraphs=preview.locator("p:not(.work-title)");
  const lines=await paragraphs.allTextContents();
  const index=lines.findIndex(t=>t.split(/[。！？]/).length>=4 && t.length>56 && doc.body.includes(t));
  assert.ok(index>=0,"需要可选的自然段");
  const paragraph=paragraphs.nth(index);
  await paragraph.scrollIntoViewIfNeeded();
  const coords=await paragraph.evaluate(p=>{
    const range=document.createRange();
    range.selectNodeContents(p);
    const rects=Array.from(range.getClientRects()).filter(r=>r.width>0);
    const first=rects[0], last=rects.at(-1);
    return [first.left+1,first.top+first.height/2,last.right-1,last.top+last.height/2];
  });
  await page.mouse.move(coords[0],coords[1]);
  await page.mouse.down();
  await page.mouse.move(coords[2],coords[3],{steps:14});
  await page.mouse.up();
  assert.equal(await page.evaluate(()=>getSelection().toString().trim()),lines[index].trim());
  await dock.locator(".wr-pop").waitFor();
  await shot("highlight");
  await dock.getByRole("button",{name:"让助手改写"}).click();
  await dock.getByRole("textbox",{name:"改写要求"}).fill("请把每句话都换一种自然、形象的说法，像初中生在说自己的亲身感受。每句都做明显改写，保留原事物和事实。");
  assert.ok(await paragraph.evaluate(el=>el.nextElementSibling.classList.contains("wr-compose")));
  await shot("select");
  await dock.getByRole("button",{name:"开始改写"}).click();
  await dock.locator(".wr-review").waitFor();
  await shot("waiting");
  const poll=async condition=>{
    for (let i=0;i<180;i++) {
      const state=await h.snapshot();
      const task=state.tasks.find(t=>t.writing);
      if (task && condition(task,state)) return {task,state};
      await page.waitForTimeout(500);
    }
    throw Error("改写未完成");
  };
  const {task,state:s}=await poll(t=>!["queued","running"].includes(t.status));
  console.log(JSON.stringify({state:task.status,parts:task.writing.parts.length,inputs:task.inputs.length,model:task.usage?.at(-1)?.reportedModel}));
  assert.equal(task.status,"review");
  const changes=s.docs.find(d=>d.id===task.versions.at(-1)).changes;
  assert.ok(changes.length>=2);
  assert.equal(task.inputs.length,0);
  assert.equal(task.writing.source,doc.id);
  const start=doc.body.indexOf(lines[index]);
  assert.ok(task.writing.parts.every(p=>p.start>=start && p.start+p.before.length<=start+lines[index].length));
  const rows=dock.locator(".wr-change");
  await rows.last().waitFor();
  assert.equal(await rows.count(),changes.length);
  await shot("diff");
  const choose=async(i,accept)=>{
    const b=rows.nth(i).getByRole("button",{name:accept?"接受":"拒绝",exact:true});
    await b.click();
    await rows.nth(i).locator('button[aria-pressed="true"]').filter({hasText:accept?"接受":"拒绝"}).waitFor();
  };
  await choose(0,false);
  await choose(0,true);
  await dock.getByRole("button",{name:"返回正文"}).click();
  await page.reload();
  await main.getByRole("button",{name:"对照修改"}).last().click();
  await rows.first().getByText(/已接受/).waitFor();
  for(let i=1;i<changes.length;i++) await choose(i,i%2===0);
  await shot("choices");
  const save=dock.getByRole("button",{name:"保存为新稿"});
  assert.ok(await save.isEnabled());
  await save.click();
  const {task:done,state:final}=await poll(t=>!!t.writing.saved);
  const result=final.docs.find(d=>d.id===done.writing.saved);
  let expected=doc.body;
  for(let i=changes.length-1;i>=0;i--) {
    const c=changes[i];
    assert.equal(c.before,doc.body.slice(c.start,c.start+c.before.length));
    if(i%2===0) expected=expected.slice(0,c.start)+c.after+expected.slice(c.start+c.before.length);
  }
  assert.equal(result.body,expected);
  assert.equal(result.privateOwner,doc.privateOwner);
  assert.equal(final.docs.find(d=>d.id===doc.id).body,source.body);
  assert.equal(await fetch(h.base+"/files/"+result.id).then(r=>r.text()),expected);
  await dock.locator("#readerTitle").filter({hasText:"修订稿"}).waitFor();
  await preview.getByText(changes[0].after,{exact:false}).first().waitFor();
  await shot("revised");
  assert.ok(await main.locator("#draft").isEditable());
  assert.equal(await page.locator("dialog[open]").count(),0);
  assert.deepEqual(errors,[]);
  console.log("PASS",JSON.stringify({count:changes.length,decisions:done.writing.choices,source:doc.body.length,result:result.body.length}));
} catch(e) {
  await shot("error");
  throw e;
} finally {
  try {await app?.close();} finally {await h?.close();}
}
