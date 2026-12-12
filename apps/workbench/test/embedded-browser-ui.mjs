import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { host } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const h = await host("browser", "127.0.0.1", binary && join(dirname(binary),"resources/app/host.mjs"));
let app;
try {
  app = await _electron.launch({ cwd:fileURLToPath(new URL("../",import.meta.url)), executablePath:binary,
    args:[...(binary ? [] : ["."]), "--disable-gpu","--user-data-dir="+join(h.folder,"desktop")],
    env:{...process.env, DAILY_WORKBENCH_DATA:h.folder, DAILY_WORKBENCH_PORT:new URL(h.base).port}});
  const page = await workbenchWindow(app,h.base);
  page.setDefaultTimeout(9000);
  await page.locator('#rail [data-id="chat"]').click();
  await page.locator('#toolrail [data-id="browser"]').click();
  const input=page.locator("#browserAddress");
  await input.fill("http://example.com/");
  await input.press("Enter");
  assert.equal(await page.locator("#webSlot").count(),0);
  await input.fill("https://example.com/");
  await input.press("Enter");
  await page.locator("#webSlot").waitFor();
  let info;
  for(let i=0;i<40;i++){
    info=await app.evaluate(async ({BrowserWindow})=>{
      const parent=BrowserWindow.getAllWindows().find(w=>w.contentView.children.length);
      const child=parent?.contentView.children.find(c=>c.webContents);
      if(!child) return {};
      const wc=child.webContents;
      return {title:wc.getTitle(),bounds:child.getBounds(),same:wc.session===parent.webContents.session,
        isolated:await wc.executeJavaScript('typeof require==="undefined" && typeof dailyDesktopKeys==="undefined"').catch(()=>false)};
    });
    if(info.title==="Example Domain") break;
    await new Promise(r=>setTimeout(r,400));
  }
  console.log(info);
  assert.equal(info.title,"Example Domain");
  assert.equal(info.same,false); assert.ok(info.isolated);
  assert.ok(info.bounds.width>150 && info.bounds.height>100 && info.bounds.x>500);
  await page.locator("#draft").fill("阅读中");
  assert.equal(await page.locator("#draft").inputValue(),"阅读中");
  if (process.env.DAILY_TEAM_SHOTS) await app.evaluate(async ({BrowserWindow},path)=>{
    const parent=BrowserWindow.getAllWindows().find(w=>w.contentView.children.length);
    const img=await parent.contentView.children.find(c=>c.webContents).webContents.capturePage();
    process.getBuiltinModule("node:fs").writeFileSync(path,img.toPNG());
  },join(process.env.DAILY_TEAM_SHOTS,"embedded.png"));
  await page.locator('#toolrail [data-id="browser"]').click();
  await page.locator("#webSlot").waitFor({state:"detached"});
  assert.equal(await page.locator("#draft").inputValue(),"阅读中");
} finally { try { await app?.close(); } finally { await h.close(); } }
