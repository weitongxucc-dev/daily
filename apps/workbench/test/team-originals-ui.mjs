// Cross-check #69 and #23 with actual speech recognition and two disjoint grants.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { excelWorkbook } from "../public/office-export.js";
import { host, until } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";

const binary=process.env.MIRADESK_TEST_EXE;
const home=process.env.DAILY_TEST_ASR_HOME;
assert.ok(binary && home, "请设置正式包和转写模型路径");
const h=await host("group-asr","127.0.0.1",join(dirname(binary),"resources/app/host.mjs"));
let app,page;
const shot=async name=>{
  if(page && process.env.DAILY_TEAM_SHOTS) await page.screenshot({path:join(process.env.DAILY_TEAM_SHOTS,name+".png")});
};
const button=(parent,name)=>parent.getByRole("button",{name,exact:true});
try {
  await h.command("assistant.installMarket",{kind:"team",id:"fde",engine:"local"});
  const bots=(await h.snapshot()).assistants.filter(a=>a.marketRole?.startsWith("fde-"));
  const lead=bots.find(a=>a.marketRole==="fde-lead"), record=bots.find(a=>a.marketRole==="fde-evidence"),
    review=bots.find(a=>a.marketRole==="fde-review");
  app=await _electron.launch({
    cwd:fileURLToPath(new URL("../",import.meta.url)), executablePath:binary,
    args:["--disable-gpu","--user-data-dir="+join(h.folder,"desktop")],
    env:{...process.env,DAILY_WORKBENCH_DATA:h.folder,DAILY_WORKBENCH_PORT:new URL(h.base).port},
  });
  page=await workbenchWindow(app,h.base);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(16000);
  const main=page.locator("#main"), dialog=page.locator("#dialog");
  const click=name=>button(dialog,name).click();
  await button(page,"工作空间设置").click();
  await click("本地转写设置");
  await app.evaluate(({dialog},{model,python})=>{
    dialog.showOpenDialog=async(_,options)=>({canceled:false,
      filePaths:[options.properties.includes("openDirectory")?model:python]});
  },{model:join(home,"issue23-model"),python:join(home,"issue23-asr","Scripts","python.exe")});
  await click("选择模型文件夹");
  await dialog.locator("[data-model]").filter({hasText:"issue23-model"}).waitFor();
  await click("选择 Python 解释器");
  await dialog.locator("[data-python]").filter({hasText:"python.exe"}).waitFor();
  await dialog.getByLabel("录音语言").selectOption("zh");
  await click("自检并保存");
  await dialog.getByText("本地转写已就绪",{exact:true}).waitFor({timeout:120000});
  await page.keyboard.press("Escape");
  await page.locator('#rail [data-id="members"]').click();
  await button(main,"用这个团队建群").first().click();
  await dialog.getByLabel("群名称").fill("响应时间核查");
  await dialog.getByLabel("总控助手").selectOption(lead.id);
  await click("创建并进入");
  await main.getByText("响应时间核查",{exact:true}).waitFor();
  const audio=readFileSync(new URL("./fixtures/i01-local-asr.wav",import.meta.url));
  const sheet=Buffer.from(await excelWorkbook({cols:["工单","提交","首次人工响应","时限（分钟）"],
    rows:[["W-17","09:00","09:12","30"]]}).arrayBuffer());
  const chooser=page.waitForEvent("filechooser");
  await main.locator('#composer [data-act="mailUpload"]').click();
  await (await chooser).setFiles([{name:"I-01.wav",mimeType:"audio/wav",buffer:audio},
    {name:"W-17.xlsx",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",buffer:sheet}]);
  for(const name of ["I-01.wav","W-17.xlsx"])await main.locator("#composer .contextchip").getByText(name).waitFor();
  await main.locator("#draft").fill("分别核对主管访谈和工单表，列出不一致的说法和需要补证的范围。");
  await button(main,"发送").click();
  await button(main,"分工协作").waitFor();
  const s=await h.snapshot();
  const wav=s.docs.find(d=>d.title==="I-01.wav"),xlsx=s.docs.find(d=>d.title==="W-17.xlsx");
  assert.ok(!wav.original && wav.privateOwner?.startsWith("team:"));
  await main.locator('[data-act="doc"][data-id="'+wav.id+'"]').first().click();
  await click("本地转写");
  await click("开始转写");
  await button(dialog,"重新本地转写").waitFor({timeout:180000});
  await page.keyboard.press("Escape");
  const fresh=await h.snapshot(), recording=fresh.docs.find(d=>d.id===wav.id);
  assert.equal(recording.original.source,"faster-whisper");
  const segment=recording.original.entries.findLast(e=>/首次人工/.test(e.quote));
  assert.ok(segment);
  await button(main,"分工协作").click();
  const row=a=>dialog.locator('[data-participant="'+a.id+'"]');
  for(const bot of bots) await row(bot).locator("[name=join]").setChecked([record.id,review.id].includes(bot.id));
  await dialog.locator("[name=primary]").selectOption(record.id);
  for (const [bot,doc,job] of [[record,wav,"核对主管对首次响应时间的回忆，标注原话。"],
    [review,xlsx,"核对提交时间、首次响应和时限，保留单元格。"]]){
    await row(bot).locator("textarea").fill(job);
    await row(bot).locator('[name=grant][value="'+doc.id+'"]').check();
  }
  assert.equal((await h.snapshot()).tasks.length,0);
  await page.locator("#dialog .team-advanced summary").click();
  await page.locator("#dialog [name=summaryAssistant]").selectOption({ index: 1 });
  await click("确认分工");
  await main.getByRole("region",{name:"协作进度"}).getByText("已汇总",{exact:true}).waitFor({timeout:45000});
  const verified=await until(h.snapshot,s=>s.tasks.length===3);
  const group=verified.channels.find(r=>r.name==="响应时间核查");
  const entry=group.messages.find(m=>m.teamRun);
  const tasks=verified.tasks.filter(t=>t.origin===entry.id);
  assert.equal(tasks.length,3);
  const grants=a=>tasks.find(t=>t.assistant===a.id).inputs.map(d=>d.id);
  assert.deepEqual(grants(record),[wav.id]);
  assert.deepEqual(grants(review),[xlsx.id]);
  assert.deepEqual(grants(lead).sort(),entry.teamRun.steps.slice(0,-1).map(s=>s.result).sort());
  assert.equal(verified.items.length,0);
  const report=group.messages.find(m=>m.teamSummary);
  assert.equal(report.reply,entry.id);
  const sources=main.locator("#msg-"+report.id+" .team-sources");
  const reportBody=verified.docs.find(d=>d.id===report.artifact).body;
  assert.match(reportBody,/耗时 12 分钟，时限 30 分钟，未超过时限/);
  assert.doesNotMatch(reportBody,/确超30分钟/);
  await sources.getByRole("button").first().hover();
  await shot("team-verified-sources");
  await button(sources,"I-01.wav · "+segment.stamp+" – "+segment.endStamp).click();
  await dialog.locator("audio").waitFor();
  await page.waitForFunction(seconds=>Math.abs(document.querySelector("#dialog audio").currentTime-seconds)<0.1,segment.seconds);
  await page.keyboard.press("Escape");
  for(const [cell,value] of [["B2","09:00"],["C2","09:12"]]){
    await button(sources,"W-17.xlsx · 记录!"+cell).click();
    assert.equal(await dialog.locator("[data-selected-cell]:focus").innerText(),value);
    await page.keyboard.press("Escape");
  }
  assert.deepEqual(errors,[]);
  console.log("PASS",JSON.stringify({origin:entry.id,report:report.artifact,stamp:segment.stamp,grants:[1,1,2],used:entry.teamRun.used,items:0}));
} catch(e){
  await shot("team-verified-error");
  throw e;
} finally { try {await app?.close();} finally {await h.close();} }
