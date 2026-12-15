import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { host } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const cwd = fileURLToPath(new URL("../", import.meta.url));
const h = await host("phase3-assistant", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
let app;
try {
  app = await _electron.launch({
    cwd, executablePath: binary,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--force-renderer-accessibility", "--user-data-dir=" + join(h.folder, "desktop")],
    env: { ...process.env, DAILY_WORKBENCH_PORT: new URL(h.base).port, DAILY_WORKBENCH_DATA: h.folder },
  });
  const page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(7000);
  const dialog = page.locator("#dialog");
  const shot = async name => {
    await page.evaluate(() => document.fonts.ready.then(() => true));
    if (process.env.DAILY_HANDOFF_SHOTS) await page.screenshot({ path: join(process.env.DAILY_HANDOFF_SHOTS, name + ".png") });
  };
  // Inspect only the Electron test window. No desktop enumeration or screen reader settings.
  async function checkWindowsAccessibility(expected) {
    if (process.platform !== "win32") return;
    const handle = await (await app.browserWindow(page)).evaluate(win=>win.getNativeWindowHandle().readUInt32LE());
    const script = `
      $ErrorActionPreference='Stop'
      $ProgressPreference='SilentlyContinue'
      [Console]::OutputEncoding=[System.Text.Encoding]::UTF8
      Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
      $root=[Windows.Automation.AutomationElement]::FromHandle([IntPtr]${handle})
      if(!$root){throw 'No window'}
      $items=$root.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)
      foreach($item in $items){ if($item.Current.Name){$item.Current.Name} }
    `;
    const names=execFileSync("powershell.exe",["-NoProfile","-NonInteractive","-OutputFormat","Text","-EncodedCommand",
      Buffer.from(script,"utf16le").toString("base64")],{encoding:"utf8",timeout:18000,windowsHide:true});
    for(const label of expected) assert.ok(names.includes(label),"Windows accessibility name missing: "+label);
    console.log("Windows UI Automation",expected);
  }
  const before = process.argv[2] === "before";
  const nav = page.locator('#rail [data-id="members"]');
  await nav.press("Enter");
  const create = page.getByRole("button",{name:/新建助手/}).first();
  await create.press("Enter");
  const role = dialog.locator('[name="role"]'), name = dialog.locator('[name="name"]');
  const save = dialog.getByRole('button',{name:"保存",exact:true});
  await role.fill("核对观察记录，按小组整理每周生长变化。");
  await dialog.getByRole("radio",{name:"双峰"}).check();
  await dialog.getByRole("radio",{name:"鸢紫"}).check();
  const layout = async (w,h,theme,scale) => {
    await page.setViewportSize({width:w,height:h});
    await page.evaluate(({theme,scale})=>{
      document.documentElement.dataset.theme=theme;
      document.documentElement.style.fontSize=scale+"%";
      for(const el of document.querySelectorAll("#dialog, #dialog *")) if(el.scrollTop) el.scrollTop=0;
    },{theme,scale});
    await page.waitForTimeout(180);
    const metrics=await dialog.evaluate(el=>{
      const box=el.getBoundingClientRect(),save=el.querySelector("footer .primary").getBoundingClientRect();
      return {width:box.width,actionVisible:save.bottom<=box.bottom+1&&save.top>=box.top,
        over:Math.max(...[el,...el.querySelectorAll(".assistant-content,.assistant-columns,footer")].map(node=>node.scrollWidth-node.clientWidth))};
    });
    console.log(w,theme,scale,metrics);
    await shot("assistant-"+w+"-"+theme);
    if(!before) {assert.ok(metrics.actionVisible);assert.ok(metrics.over<=1);}
  };
  await layout(1360,900,"light",100);
  await layout(760,800,"dark",125);
  await layout(390,844,"light",125);
  if(before){
    assert.equal(await name.evaluate(el=>el.required),true);
    assert.equal(await name.evaluate(el=>el.checkValidity()),false);
    console.log("Baseline requires name and role");
  }else{
    await page.waitForFunction(()=>document.querySelector("#assistantExecution img")?.naturalWidth>0);
    assert.match(await dialog.locator("#assistantExecution img").getAttribute("src"), /codex\.svg/);
    assert.ok(await name.getAttribute("placeholder"));
    assert.equal(await dialog.locator('[name="fieldAction"]:checked').count(),0);
    const manage = dialog.locator("#assistantSourceSettings");
    const panel = dialog.locator(".assistant-content");
    await manage.evaluate(el => el.scrollIntoView({block:"center"}));
    await manage.focus();
    const prior = await panel.evaluate(el => el.scrollTop);
    assert.ok(prior > 0);
    await shot("source-entry");
    await manage.press("Enter");
    await dialog.getByRole("button",{name:"返回助手草稿",exact:true}).press("Enter");
    await page.waitForFunction(() => document.activeElement?.id === "assistantSourceSettings");
    assert.equal(await role.inputValue(), "核对观察记录，按小组整理每周生长变化。");
    const back = await panel.evaluate(el => el.scrollTop);
    console.log("Source settings round-trip", prior, back);
    await shot("source-return");
    assert.ok(Math.abs(prior-back) <= 1);
    const profile=await h.snapshot();
    await dialog.locator('[name=engine]').selectOption('local');
    assert.equal(await dialog.getByRole('radio',{name:'鸢紫'}).isChecked(),true);
    const trial=dialog.getByRole("button",{name:"保存并试聊",exact:true});
    await checkWindowsAccessibility(["保存并试聊","职责","名字"]);
    await trial.press("Enter");
    await dialog.waitFor({state:'hidden'});
    await page.locator('#draft').waitFor();
    const after=await h.snapshot(),added=after.assistants.find(a=>!profile.assistants.some(x=>x.id===a.id));
    assert.ok(added?.name && added.engine==='local');
    assert.deepEqual(added.fieldActions,[]);
    assert.equal(after.tasks.length,profile.tasks.length);
    assert.equal(after.channels.find(c=>c.assistantId===added.id).messages.length,0);
    assert.ok((await page.locator("#draft").inputValue()).length);
    await shot('trial-draft');
    await page.setViewportSize({width:1360,height:900});
    await nav.press("Enter");
    await page.locator('#side [data-act="market.assistant"][data-id="'+added.id+'"]').first().click();
    await page.getByRole("button",{name:"编辑助手",exact:true}).click();
    await dialog.getByLabel("派发现场采集卡").check();
    await save.press("Enter");
    const error=dialog.locator("[data-form-error]");
    await error.filter({hasText:/核对新增现场权限/}).waitFor();
    assert.ok(await error.evaluate(el=>el===document.activeElement));
    await shot("grant-error");
    await checkWindowsAccessibility(["请核对新增现场权限并确认授权"]);
    await dialog.locator('#resetFieldActions').click();
    await save.click();
    await dialog.waitFor({state:'hidden'});
    assert.deepEqual((await h.snapshot()).assistants.find(a=>a.id===added.id).fieldActions,[]);
    console.log("Role-only profile, avatar, draft without sending and consent barrier OK");
  }
} finally {await app?.close();await h.close();}
