import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { host } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const cwd = fileURLToPath(new URL("../", import.meta.url));
const h = await host("portraits", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
let app;
try {
  app = await _electron.launch({
    cwd, executablePath: binary,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "desktop")],
    env: { ...process.env, DAILY_WORKBENCH_PORT: new URL(h.base).port, DAILY_WORKBENCH_DATA: h.folder },
  });
  const page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(7000);
  const dialog = page.locator("#dialog");
  const shot = async name => {
    await page.evaluate(() => document.fonts.ready.then(() => true));
    if (process.env.DAILY_HANDOFF_SHOTS) await page.screenshot({ path: join(process.env.DAILY_HANDOFF_SHOTS, name + ".png") });
  };
  const chat = () => page.locator('#rail [data-id="chat"]').click();
  const members = () => page.locator('#rail [data-id="members"]').click();
  const submit = () => dialog.getByRole("button", { name:"保存", exact:true }).click();
  await page.locator(".timeline .empty [data-bot-portrait]").waitFor();
  assert.equal(await page.locator("#side [data-bot-portrait]").count(), 3);
  await shot("daily-light");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const hero = page.locator(".timeline .empty [data-bot-portrait]");
  const reactions = () => page.evaluate(() => document.getAnimations().map(a => a.id).filter(id => id.startsWith("daily-")));
  await hero.hover();
  assert.deepEqual(await reactions(), ["daily-greet", "daily-greet"]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => !document.getAnimations().some(a => a.id.startsWith("daily-")));
  await page.mouse.move(0, 0);
  await hero.hover();
  assert.deepEqual(await reactions(), []);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.mouse.move(0, 0);
  await members();
  await page.getByRole("button",{name:/新建助手/}).first().click();
  await dialog.getByLabel("名字", {exact:true}).fill("周末策划");
  await dialog.getByLabel("职责", {exact:true}).fill("规划家庭活动");
  await dialog.getByLabel("执行引擎").selectOption("local");
  await dialog.getByRole("radio", {name:"双峰"}).check();
  await dialog.getByRole("radio", {name:"鸢紫"}).check();
  assert.deepEqual(await reactions(), ["daily-review", "daily-review"]);
  await page.waitForFunction(() => !document.getAnimations().some(a => a.id.startsWith("daily-")));
  const icon = await dialog.locator("#portraitPreview svg").evaluate(el => el.outerHTML);
  await shot("daily-portrait");
  await submit();
  await dialog.waitFor({state:"hidden"});
  await page.locator(".mk-profile").waitFor();
  assert.equal(await page.locator(".mk-profile svg").first().evaluate(el => el.outerHTML), icon);
  await page.getByRole("button",{name:"编辑助手",exact:true}).click();
  await dialog.getByRole("radio", {name:"朱橙"}).check();
  await page.keyboard.press("Escape");
  await chat();
  const dm = page.locator("#side").getByRole("button", {name:/周末策划/});
  await dm.click();
  await page.evaluate(() => { localStorage.theme = "dark"; localStorage.fontSize = "125%"; });
  await page.reload();
  await dm.waitFor();
  assert.equal(await dm.locator("svg").first().evaluate(el => el.outerHTML), icon);
  assert.equal(await page.locator(".timeline .empty svg").first().evaluate(el => el.outerHTML), icon);
  await shot("daily-dark");
  await page.setViewportSize({width: 720,height:660});
  await shot("daily-compact");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  // Exercise the packaged animation controller separately with deterministic DOM snapshots.
  await page.setViewportSize({width: 780, height: 234});
  await page.evaluate(async () => {
    const { portrait } = await import("/bot-portrait.js");
    const { createBotMotion } = await import("/bot-motion.js");
    document.documentElement.dataset.theme = "light";
    document.documentElement.style.fontSize = "16px";
    const demo = document.createElement("div");
    demo.id = "main";
    demo.style.cssText = "position:fixed;inset:0;z-index:10000;background:#f8f8f7;display:flex;align-items:center;justify-content:center;gap:6px";
    document.body.replaceChildren(demo);
    const clips = ["running","waiting","review"];
    const names = ["执行中","等你补充","已交稿"];
    const shapes = ["星环","花瓣","双峰"];
    const tones = ["墨黑","朱橙","鸢紫"];
    const motion = createBotMotion();
    motion.sync("sample");
    window.sampleClips = [];
    for (const [i, status] of clips.entries()) {
      const section = document.createElement("section");
      section.className = "timeline";
      section.style.cssText = "display:block;flex:none;text-align:center;width:235px;height:200px;padding:0;overflow:visible";
      section.innerHTML = '<div class="taskcard" data-id="' + i +
        '" data-motion="' + status + '" data-version="1">' + portrait({shape:shapes[i],tone:tones[i]}) +
        '</div><strong style="font-size:17px;font-weight:500">' + names[i] + '</strong>';
      Object.assign(section.querySelector(".taskcard").style, {
        display: "flex", justifyContent: "center", alignItems: "center", background: "none",
        border: "none", margin: "0", height: "146px", padding: "0",
      });
      section.querySelector(".botface").style.width = "94px";
      demo.append(section);
      motion.sync("sample");
      const pair = section.getAnimations({subtree:true});
      if (pair.length !== 2 || !pair.every(a => a.id === "daily-" + status)) throw Error("missing " + status);
      for (const animation of pair) { animation.pause(); window.sampleClips.push(animation); }
    }
    await document.fonts.ready;
  });
  const frames = process.env.DAILY_MOTION_FRAMES;
  if (frames) {
    for (let i = 0; i < 52; i++) {
      await page.evaluate(ms => {
        for (const clip of window.sampleClips) clip.currentTime = ms;
      }, i * 40);
      await page.screenshot({path:join(frames, String(i).padStart(3, "0") + ".png"),scale:"css"});
    }
  }
  await page.evaluate(async () => {
    const {createBotMotion} = await import("/bot-motion.js");
    const test = createBotMotion();
    for (const a of window.sampleClips) a.cancel();
    test.sync("reopened");
    test.sync("reopened");
    if (document.getAnimations().some(a => a.id.startsWith("daily-"))) throw Error("replayed on reopen");
  });
  console.log("PASS 头像形状与色彩预览、新建、取消修改、成员与消息一致，深色 125% 与窄窗");
} finally {
  await app?.close();
  await h.close();
}
