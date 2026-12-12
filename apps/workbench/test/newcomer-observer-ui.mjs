// A disposable Chrome profile exercises the observer UI. No record goes into the kit.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

const browser = await chromium.launch({channel:"chrome",headless:true});
try {
  const page = await browser.newPage({viewport:{width:390,height:880}});
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const remote = [];
  page.on("request", request => { if (request.url().startsWith("http")) remote.push(request.url()); });
  await page.clock.install({time: new Date("2026-12-12T00:00:00Z")});
  await page.goto(new URL("../tools/newcomer/observer.html", import.meta.url).href);
  page.setDefaultTimeout(4000);
  const el = id => page.locator("#" + id);
  const select = (id,value) => el(id).selectOption({label:value});
  const click = id => el(id).click();
  const importRows = rows => el("load").setInputFiles({
    name:"backup.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(rows)),
  });
  await importRows([{kind:"script",raw:"not-allowed"}]);
  await page.getByText(/无法恢复/).waitFor();
  await click("start");
  await click("finish");
  await page.getByText(/请补全/).waitFor();
  await select("entry","消息");
  await select("activation","独立完成");
  await select("model","自主恢复");
  await select("help","未求助");
  await page.clock.fastForward(60000);
  await click("useful");
  await select("dm","全部完成");
  await select("read","指出了未读材料");
  await select("group","两稿同话题");
  await select("items","均为零");
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
  await click("finish");
  assert.ok(await el("again").isDisabled());
  await click("start");
  await select("help","模型设置");
  await click("stop");
  await page.reload();
  assert.match(await el("totals").innerText(),/共开始 2 人.*独立通过 1.*中途退出 1.*未获得可用答复 1/);
  await page.clock.fastForward(8*86400000);
  await el("pick").selectOption({index:0});
  await select("again","自主复用");
  assert.match(await el("totals").innerText(),/到期自主复用 1\/2/);
  await page.locator("summary").click();
  const pending = page.waitForEvent("download");
  await click("save");
  const data = JSON.parse(readFileSync(await (await pending).path(),"utf8"));
  assert.equal(data.length,2);
  assert.ok(data[0].first-data[0].begin>=60000);
  assert.ok(data[1].helpAt>=data[1].begin);
  assert.equal(data[1].first,0);
  await page.evaluate(()=>localStorage.clear());
  await page.reload();
  await importRows([{...data[0],message:"unexpected"}]);
  await page.getByText(/无法恢复/).waitFor();
  await importRows(data);
  await page.getByText(/共开始 2 人.*到期自主复用 1\/2/).waitFor();
  assert.deepEqual(errors,[]);
  assert.deepEqual(remote,[]);
  console.log("PASS 隔离浏览器模拟记录，计时、退出、失败分母、次周回访、备份校验、零网络请求");
} finally {
  await browser.close();
}
