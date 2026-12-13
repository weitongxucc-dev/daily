import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { host } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
assert.ok(binary);
for (const scale of [1.25, 1.5]) {
  const h = await host("density", "127.0.0.1", join(dirname(binary), "resources/app/host.mjs"));
  let app;
  try {
    app = await _electron.launch({
      cwd: fileURLToPath(new URL("../", import.meta.url)), executablePath:binary,
      args:["--disable-gpu", "--force-device-scale-factor=" + scale, "--user-data-dir=" + join(h.folder, "desktop")],
      env:{...process.env, DAILY_WORKBENCH_PORT:new URL(h.base).port, DAILY_WORKBENCH_DATA:h.folder},
    });
    const page = await workbenchWindow(app,h.base);
    page.setDefaultTimeout(15000);
    const writer = (await h.snapshot()).assistants.find(a => a.engine === "claude");
    const room = (await h.snapshot()).channels.find(c => c.assistantId === writer.id);
    await page.locator('#rail [data-id="chat"]').click();
    await page.locator('#side [data-id="' + room.id + '"]').first().click();
    const draft = page.locator("#draft");
    await draft.fill("中文输入中");
    await draft.dispatchEvent("keydown", {key:"Enter", code:"Enter", isComposing:true, bubbles:true});
    assert.equal(await draft.inputValue(), "中文输入中");
    assert.equal((await h.snapshot()).tasks.length, 0);
    for (const [width, colorScheme] of [[1260, "light"], [760, "dark"]]) {
      await app.evaluate(({ BrowserWindow }, w) => {
        const win = BrowserWindow.getAllWindows().find(win => win.webContents.getURL().startsWith("http://"));
        if (win.isMaximized()) win.unmaximize();
        win.setBounds({x:4,y:4,width:w,height:735});
      }, width);
      await page.waitForTimeout(400);
      console.log(await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]));
      assert.ok(Math.abs(await page.evaluate(()=>innerWidth) - width) < 8);
      assert.ok(Math.abs(await page.evaluate(()=>devicePixelRatio) - scale) < 0.01);
      await page.emulateMedia({ colorScheme });
      const rects = await page.locator("#messageModelPicker button:visible").evaluateAll(btns =>
        btns.map(b => [b.getBoundingClientRect().left, b.getBoundingClientRect().right, b.getBoundingClientRect().bottom]));
      assert.equal(rects.length,3);
      assert.ok(rects.every(([left,right,bottom]) => left>=0 && right<=width && bottom<=735));
      await page.getByRole("button", {name:"切换工作空间",exact:true}).click();
      const popup = page.getByRole("dialog",{name:"工作空间",exact:true});
      await popup.waitFor();
      const bounds = await popup.boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.y + bounds.height <= 735);
      assert.equal(await page.locator("dialog[open]").count(),0);
      if (process.env.DAILY_SCALE_SHOTS) await page.screenshot({
        path:join(process.env.DAILY_SCALE_SHOTS,"scale-"+scale+"-"+width+".png")});
      await page.keyboard.press("Escape");
      await popup.waitFor({state:"hidden"});
      assert.equal(await draft.inputValue(), "中文输入中");
      console.log(JSON.stringify({scale, width, colorScheme, bounds, dpr:await page.evaluate(()=>devicePixelRatio)}));
    }
  } finally { try { await app?.close(); } finally { await h.close(); } }
}
