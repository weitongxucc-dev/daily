import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { complete, initial, makeTask } from "../model.mjs";
import { synchronizePrivacy } from "../privacy.mjs";
import { workbenchWindow } from "./main-window.mjs";
import { host } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const cwd = fileURLToPath(new URL("../", import.meta.url));
const h = await host("document-reader", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
let app;
try {
  await h.stop();
  const state = initial(), space = state.spaces[0], assistant = space.assistants[0];
  synchronizePrivacy(space);
  const room = space.channels.find(c => c.assistantId === assistant.id);
  const task = makeTask(space, room, assistant, "请写一篇科学史短文");
  const body = "已写好一篇短文，请查看交付的文件。";
  const files = [
    { path: "demo.html", text: '<script>document.title="执行失败"</script><img src="/must-not-load">' },
    { path: "报告/科学的春天.md", text: "# 科学的春天\r\n\r\n**第一章** 从观察出发。\r\n\r\n窗台上的第一片嫩叶是什么时候长出来的？我一直以为是在昨夜。翻开上周的观察本，才发现照片里的枝头，早已露出一点绿。\r\n\r\n同桌把花盆往窗边挪了半尺，又拿尺子量了量那株幼苗。我们商量好，往后每天同一时间，记下它的高度，再把天气写在旁边。\r\n\r\n|季节|记录|\r\n|:---|---:|\r\n|春天|花开|\r\n\r\n```js\r\nconst x = 1;\r\n```\r\n\r\n## 向自然提问\r\n\r\n- 第一次观察\r\n- 第二次观察\r\n" },
    { path: "另一篇.MD", text: "# 第二篇\n\n另一份正文。" },
    { path: "数据.txt", text: "这是文本文件。\n<iframe src='/must-not-load'></iframe>" }
  ];
  complete(space, task, body, files);
  synchronizePrivacy(space);
  const id = task.versions[0];
  writeFileSync(join(h.folder, "workspace.json"), JSON.stringify(state));
  await h.start();
  app = await _electron.launch({ cwd, ...(binary && { executablePath: binary }),
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "desktop")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  const page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", req => { if (req.url().endsWith("/must-not-load")) errors.push("不应请求文件里的资源"); });
  await page.setViewportSize({width: 1500, height: 900});
  await page.locator('#rail [data-id="chat"]').click();
  await page.locator("#side").getByRole("button", { name: new RegExp(assistant.name) }).first().click();
  const card = page.locator('#main [data-act="doc"][data-id="' + id + '"]').first();
  assert.match(await card.innerText(), /科学的春天\.md/);
  await card.click();
  const dialog = page.locator("#readerDock"), preview = dialog.locator("#documentPreview");
  const select = dialog.locator("#documentReaderFile"), edit = dialog.getByRole("button", { name: "编辑副本" });
  assert.equal(await dialog.locator("#readerTitle").innerText(), "科学的春天.md");
  assert.equal(await select.inputValue(), "1");
  assert.equal(await preview.locator("h2").innerText(), "科学的春天");
  assert.equal(await preview.locator("li").count(), 2);
  assert.equal(await preview.locator("strong").innerText(), "第一章");
  assert.equal(await preview.locator("td").last().innerText(), "花开");
  assert.equal(await dialog.locator("details[open]").count(), 0);
  assert.ok(!((await dialog.innerText()).includes(body)));
  assert.ok(await edit.isVisible());
  assert.equal(await edit.getAttribute("data-id"), id);
  const composer = page.locator("#draft");
  assert.equal(await page.locator("dialog[open]").count(),0);
  for (const width of [1500,1024,1400]) {
    await page.setViewportSize({width,height:870});
    await composer.waitFor();
    const [box, input] = await page.evaluate(()=>["#readerDock","#draft"].map(selector=>document.querySelector(selector).getBoundingClientRect().toJSON()));
    assert.ok(input && box && input.x + input.width <= box.x && box.width >= 380 && box.x+box.width<=width,JSON.stringify({input,box,width}));
    assert.ok(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth + 1));
  }
  await composer.fill("将第二段改得更简洁");
  await dialog.getByRole("button",{name:"关闭预览"}).click();
  assert.ok(await dialog.isHidden());
  assert.equal(await composer.inputValue(),"将第二段改得更简洁");
  await card.click();
  await composer.fill("你能做什么");
  await composer.press("Enter");
  await page.locator("#main .message").filter({hasText:"你能做什么"}).first().waitFor();
  assert.equal(await preview.locator("h2").innerText(),"科学的春天");
  assert.ok(await composer.isEditable());
  if (process.env.DAILY_READER_SHOTS)
    await page.screenshot({path: join(process.env.DAILY_READER_SHOTS, "reader.png"), animations: "disabled"});
  async function download(index) {
    const path = join(h.folder, "file-" + index + ".md");
    await app.evaluate(({session}, target) => {
      globalThis.readerDownload = new Promise(resolve => {
        const timer = setTimeout(() => resolve({status:"timeout"}), 10000);
        session.defaultSession.once("will-download", (_event, item) => {
          const url = item.getURL(), name = item.getFilename();
          item.setSavePath(target);
          item.once("done", (_event, status) => { clearTimeout(timer); resolve({url, name, status}); });
        });
      });
    }, path);
    await dialog.locator("#documentReaderDownload").click();
    const result = await app.evaluate(() => globalThis.readerDownload);
    assert.equal(result.status, "completed");
    assert.equal(new URL(result.url).pathname, "/files/" + id + "/" + index);
    assert.equal(result.name, files[index].path.split("/").at(-1));
    assert.equal(readFileSync(path, "utf8"), files[index].text);
  }
  await download(1);
  await select.selectOption("2");
  assert.equal(await preview.locator("h2").innerText(), "第二篇");
  await download(2);
  for (const index of [0,3]) {
    await select.selectOption(String(index));
    assert.equal(await preview.locator("pre").textContent(), files[index].text);
    assert.equal(await preview.locator("script,img,iframe").count(), 0);
    assert.ok(await edit.isHidden());
  }
  await select.selectOption("");
  assert.equal(await preview.innerText(), body);
  await select.selectOption("1");
  await dialog.locator(".reader-controls summary").first().click();
  assert.equal(await dialog.locator("#readerSummary").innerText(), body);
  await dialog.getByRole("button", {name:"查看首次交付差异"}).waitFor();
  await page.setViewportSize({width: 420, height: 720});
  assert.ok(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth + 1));
  await page.setViewportSize({width: 1400, height: 860});
  await edit.click();
  const editor = dialog.locator("#copyEditor");
  await editor.waitFor();
  assert.equal(await page.locator("dialog[open]").count(),0);
  assert.ok(await composer.isEditable());
  await editor.locator("p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Revised");
  await page.keyboard.press("Control+Shift+ArrowLeft");
  await dialog.getByRole("button",{name:"加粗",exact:true}).click();
  await dialog.locator("#copyMode").click();
  const draft = await dialog.locator("#copySource").inputValue();
  assert.match(draft,/\*\*Revised\*\*/);
  assert.match(draft,/花开/);
  assert.ok(draft.includes("|:---|---:|") && draft.includes("```js\nconst x = 1;\n```"));
  await dialog.locator("#copyMode").click();
  assert.equal(await editor.locator("strong").last().innerText(),"Revised");
  if (process.env.DAILY_READER_SHOTS)
    await page.screenshot({path: join(process.env.DAILY_READER_SHOTS, "editor.png"), animations: "disabled"});
  await dialog.getByRole("button",{name:"保存版本"}).click();
  await preview.locator("strong").filter({hasText:"Revised"}).waitFor();
  const updated = await h.snapshot();
  const original = updated.docs.find(d=>d.id===id), copy = updated.docs.find(d=>d.title==="科学的春天 私人续稿.md");
  assert.ok(copy && copy.id !== original.id && original.privateOwner);
  assert.equal(copy.privateOwner, original.privateOwner);
  assert.equal(original.files[1].text, files[1].text);
  assert.equal(copy.body.replaceAll("\r\n", "\n"), draft);
  assert.ok(copy.body.includes("|:---|---:|\r\n") && copy.body.includes("```js\r\nconst x = 1;\r\n```"));
  assert.ok(await edit.isVisible());
  assert.ok(await select.isHidden());
  assert.deepEqual(errors, []);
  console.log("文档预览与原件下载通过", { id, packaged: Boolean(binary), downloads: 2 });
} finally {
  try { await app?.close(); } finally { await h.close(); }
}
