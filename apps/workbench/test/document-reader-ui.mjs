import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { complete, initial, makeTask } from "../model.mjs";
import { synchronizePrivacy } from "../privacy.mjs";
import { workbenchWindow } from "./main-window.mjs";
import { host } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const shots = process.env.DAILY_READER_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const cwd = fileURLToPath(new URL("../", import.meta.url));
const h = await host("document-reader", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
let app, paired;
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
    { path: "初稿/科学的春天.md", text: "# 第二篇\n\n另一份正文。\n\n" +
      ["记录晨间的光线", "从观察走向验证", "回到原来的记录", "交流研究方法", "下一次观察"]
        .map(title => "## " + title + "\n\n" +
          Array.from({ length: 14 }, (_, i) => "第 " + (i + 1) + " 条观察。窗台上长出了新叶；记下新叶的形状、朝向和光线。").join("\n\n"))
        .join("\n\n") },
    { path: "数据.txt", text: "这是文本文件。\n<iframe src='/must-not-load'></iframe>" }
  ];
  complete(space, task, body, files);
  const sharedRoom = space.channels.find(c => !c.assistantId);
  const shared = makeTask(space, sharedRoom, assistant, "科学的春天 · 共享讨论");
  complete(space, shared, body, files);
  synchronizePrivacy(space);
  const id = task.versions[0];
  writeFileSync(join(h.folder, "workspace.json"), JSON.stringify(state));
  await h.start();
  app = await _electron.launch({ cwd, executablePath: binary || process.env.DAILY_TEST_SOURCE_ELECTRON,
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
  const card = page.locator('#main [data-act="doc"][data-id="' + id + '"][data-file-index="1"]');
  assert.match(await card.innerText(), /科学的春天\.md/);
  await card.click();
  const dialog = page.locator("#readerDock"), preview = dialog.locator("#documentPreview");
  const select = dialog.locator("#documentReaderFile"), edit = dialog.getByRole("button", { name: "编辑副本" });
  const more = dialog.locator(".reader-controls > summary");
  const title = dialog.locator("#readerTitle");
  assert.equal(await title.innerText(), "科学的春天.md");
  assert.ok(await title.evaluate(el => el.clientWidth > 80), "标题栏必须留出文件名的宽度");
  assert.equal(await dialog.locator(".reader-version").innerText(), "第 1 稿");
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
  if (shots) await page.screenshot({path: join(shots, "reader.png"), animations: "disabled"});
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
  assert.equal(await dialog.locator("#readerTitle").getAttribute("title"), files[2].path);
  await page.evaluate(() => {
    // Capture what the app sends to the Clipboard API without changing the Windows clipboard.
    Object.defineProperty(navigator, "clipboard", { configurable: true,
      value: { writeText: async text => { globalThis.readerCopiedText = text; } } });
  });
  await more.click();
  await dialog.getByRole("button", { name: "复制全文" }).click();
  assert.equal(await page.evaluate(() => globalThis.readerCopiedText), files[2].text);
  const section = "回到原来的记录";
  const otherSection = "交流研究方法";
  const directory = dialog.getByLabel("文档目录");
  const restoredHeading = preview.getByRole("heading", { name: section });
  const headingOffset = () => restoredHeading.evaluate(el =>
    el.getBoundingClientRect().top - document.querySelector("#documentReaderActions").getBoundingClientRect().bottom);
  const source = dialog.locator("#readerSource");
  const sourcePane = source.locator("pre");
  const sourceHeadingInView = (name, expected = true) => page.waitForFunction(({ name, expected }) => {
    const pane = document.querySelector("#readerSource pre");
    const value = pane?.firstChild;
    if (!value?.textContent || !pane.clientHeight) return false;
    const heading = "## " + name;
    const offset = value.textContent.indexOf(heading);
    if (offset < 0) return false;
    const range = document.createRange();
    range.setStart(value, offset);
    range.setEnd(value, offset + heading.length);
    const bounds = pane.getBoundingClientRect();
    const clip = pane.closest("#readerSource").getBoundingClientRect();
    const lines = [...range.getClientRects()];
    const visible = lines.length > 0 && lines.every(row =>
      row.top >= Math.max(bounds.top, clip.top, 0) &&
      row.bottom <= Math.min(bounds.bottom, clip.bottom, innerHeight) &&
      row.left >= Math.max(bounds.left, clip.left, 0) &&
      row.right <= Math.min(bounds.right, clip.right, innerWidth));
    return visible === expected;
  }, { name, expected }).catch(async error => {
    if (shots) await page.screenshot({ path: join(shots, "reader-source-failed.png"), animations: "disabled" });
    const geometry = await sourcePane.evaluate((pane, name) => {
      const range = document.createRange();
      const text = pane.firstChild;
      const start = text.textContent.indexOf("## " + name);
      range.setStart(text, start);
      range.setEnd(text, start + name.length + 3);
      return { scrollTop: pane.scrollTop, viewport: pane.getBoundingClientRect().toJSON(),
        clip: pane.parentElement.getBoundingClientRect().toJSON(), rectangles: Array.from(range.getClientRects(), r => r.toJSON()) };
    }, name).catch(() => null);
    throw Error("源码锚点可见性 " + name + " " + JSON.stringify(geometry), { cause: error });
  });

  await directory.selectOption({ label: section });
  assert.ok(Math.abs(await headingOffset()) < 25);
  await more.click();
  await dialog.getByRole("button", { name: "源码并排" }).click();
  assert.equal(await sourcePane.textContent(), files[2].text);
  await sourceHeadingInView(section);
  const [rendered, raw] = await Promise.all([preview.boundingBox(), source.boundingBox()]);
  assert.ok(rendered.x + rendered.width <= raw.x);
  await dialog.getByRole("button", { name: "专注", exact: true }).click();
  assert.equal(await dialog.getByRole("button", { name: "专注", exact: true }).getAttribute("aria-pressed"), "true");
  await directory.selectOption({ label: otherSection });
  await sourceHeadingInView(otherSection);
  await directory.selectOption({ label: section });
  await sourceHeadingInView(section);
  const beforeManual = await headingOffset();
  await sourcePane.hover();
  await page.mouse.wheel(0, 420);
  await sourceHeadingInView(section, false);
  assert.equal(await headingOffset(), beforeManual, "单独滚动源码时正文不应移动");
  const normalSize = await preview.locator(".markdownPreview").evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  await dialog.getByLabel("本文档缩放").selectOption("125");
  assert.ok(await preview.locator(".markdownPreview").evaluate(el => parseFloat(getComputedStyle(el).fontSize)) > normalSize);
  await sourceHeadingInView(section);
  assert.ok(Math.abs(await headingOffset()) < 25);
  if (shots) {
    await page.locator("#toast.visible").waitFor({ state: "hidden" });
    await page.screenshot({ path: join(shots, "reader-source-directory.png"), animations: "disabled" });
  }
  await page.reload();
  await restoredHeading.waitFor({ state: "attached" });
  assert.equal(await select.inputValue(), "2");
  assert.equal(await dialog.getByLabel("本文档缩放").inputValue(), "125");
  assert.ok(Math.abs(await headingOffset()) < 25);
  await sourceHeadingInView(section);
  if (shots) await page.screenshot({ path: join(shots, "reader-source-restored.png"), animations: "disabled" });
  await sourceHeadingInView(otherSection, false);
  const wheelDistance = await preview.getByRole("heading", { name: otherSection }).evaluate(el =>
    el.getBoundingClientRect().top - document.querySelector("#documentReaderActions").getBoundingClientRect().bottom - 12);
  await restoredHeading.hover();
  await page.mouse.wheel(0, wheelDistance);
  await sourceHeadingInView(otherSection);
  await dialog.getByLabel("本文档缩放").selectOption("100");
  await download(2);
  const attempted = [];
  page.on("request", request => { if (new URL(request.url()).pathname === "/must-not-load") attempted.push(request.url()); });
  await select.selectOption("0");
  const frame = preview.locator("iframe");
  await frame.waitFor();
  assert.equal(await frame.getAttribute("sandbox"), "allow-same-origin");
  assert.ok(await edit.isHidden());
  await select.selectOption("3");
  assert.equal(await preview.locator("pre").textContent(), files[3].text);
  assert.equal(await preview.locator("script,img,iframe").count(), 0);
  assert.ok(await edit.isHidden());
  assert.deepEqual(attempted, []);
  assert.equal(await select.locator('option[value=""]').count(), 0);
  await select.selectOption("1");
  await more.click();
  await dialog.getByText("交付说明", { exact: true }).click();
  assert.equal(await dialog.locator("#readerSummary").innerText(), body);
  await dialog.getByRole("button", {name:"查看首次交付差异"}).waitFor();
  await page.setViewportSize({width: 420, height: 720});
  assert.ok(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth + 1));
  await page.setViewportSize({width: 1400, height: 860});
  await more.click();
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
  if (shots) await page.screenshot({path: join(shots, "editor.png"), animations: "disabled"});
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
  await dialog.getByRole("button", { name: "关闭预览" }).click();

  const sharedId = shared.versions[0];
  await h.command("doc.finalize", { id: sharedId, revision: 1, expectedFinal: null });
  const directLink = await h.command("message.send", { channel: room.id, text: "在私信中查阅共享交付", docs: [sharedId] });
  await page.locator('#msg-' + directLink + ' [data-act="doc"][data-id="' + sharedId + '"]').click();
  await select.selectOption("2");
  const downloadLink = dialog.locator("#documentReaderDownload");
  const sharedHref = await downloadLink.getAttribute("href");
  await dialog.getByRole("button", { name: "关闭预览" }).click();
  await page.locator("#side").getByRole("button", { name: /工作频道/ }).first().click();
  const sharedMessage = page.locator("#msg-" + shared.origin);
  await sharedMessage.hover();
  await sharedMessage.getByRole("button", { name: "在话题中回复" }).click();
  await page.locator('.threadpane [data-act="doc"][data-id="' + sharedId + '"][data-file-index="1"]').click();
  await select.selectOption("2");
  await dialog.locator(".reader-version").getByText("当前稿已定稿", { exact: false }).waitFor();
  assert.equal(await downloadLink.getAttribute("href"), sharedHref);
  await more.click();
  await dialog.getByRole("button", { name: "打开来源会话" }).waitFor();
  await dialog.getByRole("button", { name: "关闭预览" }).click();
  await page.locator('#rail [data-id="docs"]').click();
  await page.locator('#dfResults [data-act="files.open"][data-id="' + sharedId + '"]').click();
  await select.selectOption("2");
  assert.equal(await downloadLink.getAttribute("href"), sharedHref);
  assert.equal((await h.snapshot()).items.length, 0);
  const linkedDoc = await h.command("doc.save", { title: "更新档案.md", body: "原版本" });
  await h.command("doc.edit", { id: linkedDoc, expectedRevision: 1, title: "更新档案.md", body: "后来写的新正文" });
  const outdated = await fetch(h.base + "/files/" + linkedDoc + "?space=" + space.id + "&revision=1");
  assert.equal(outdated.status, 409);
  assert.ok(!(await outdated.text()).includes("后来写的新正文"));

  const viewer = await h.command("member.save", { name: "阅读验收员", role: "viewer" });
  const deviceLabel = "验收专用设备";
  const request = async (url, body) => {
    const response = await fetch(h.base + url, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify(body) });
    assert.equal(response.status, 200);
    return response.json();
  };
  const invitation = await request("/api/pairing", { space: space.id, member: viewer, label: deviceLabel });
  const newWindow = app.waitForEvent("window");
  await app.evaluate(({ BrowserWindow, session }, url) => {
    const profile = session.fromPartition("reader-permission-regression");
    profile.setCertificateVerifyProc((req, callback) => callback(req.hostname === "127.0.0.1" ? 0 : -3));
    const window = new BrowserWindow({ webPreferences: { session: profile } });
    void window.loadURL(url);
  }, invitation.url);
  paired = await newWindow;
  await paired.getByLabel("本机显示的配对码").fill(invitation.code);
  await paired.getByRole("button", { name: "连接", exact: true }).click();
  await paired.locator('#rail [data-id="docs"]').click();
  await paired.locator('#dfResults [data-act="files.open"][data-id="' + sharedId + '"]').click();
  const pairedReader = paired.locator("#readerDock");
  await pairedReader.getByLabel("切换文件").selectOption("2");
  assert.equal(await pairedReader.locator("#documentPreview h2").innerText(), "第二篇");
  assert.equal(await pairedReader.getByRole("button", { name: "编辑副本" }).count(), 0);
  const readLink = href => paired.evaluate(async href => {
    const response = await fetch(href);
    return { status: response.status, text: await response.text() };
  }, href);
  assert.deepEqual(await readLink(sharedHref), { status: 200, text: files[2].text });
  assert.equal((await readLink(sharedHref.replace(sharedId, id))).status, 404);
  const devices = await (await fetch(h.base + "/api/devices?space=" + space.id)).json();
  const device = devices.devices.find(device => device.label === deviceLabel);
  await request("/api/devices/revoke", { space: space.id, id: device.id });
  await paired.waitForURL(new URL(invitation.url).origin + "/pair");
  await paired.getByLabel("本机显示的配对码").waitFor();
  assert.equal(await pairedReader.count(), 0, "撤权后已打开的阅读器和正文应移除");
  assert.ok(!(await paired.locator("body").innerText()).includes("另一份正文"));
  if (shots) await paired.screenshot({ path: join(shots, "reader-access-revoked.png"), animations: "disabled" });
  const revoked = await app.evaluate(async ({ session }, href) => {
    const profile = session.fromPartition("reader-permission-regression");
    const response = await profile.fetch(href, { credentials: "include" });
    return { status: response.status, text: await response.text() };
  }, new URL(sharedHref, invitation.url).href);
  assert.equal(revoked.status, 401);
  assert.ok(!revoked.text.includes("另一份正文"));
  assert.deepEqual(errors, []);
  const version = await app.evaluate(({ app }) => app.getVersion());
  console.log("同名文件、目录、缩放、源码可视同步与独立滚动、刷新定位、定稿、跨入口阅读、原件下载和撤权通过",
    { version, packaged: Boolean(binary), downloads: 2 });
} finally {
  try {
    try { await paired?.close(); } finally { await app?.close(); }
  } finally {
    // On Windows the browser can still release profile files just after its main window exits.
    for (let attempt = 0; ; attempt++) {
      try { await h.close(); break; }
      catch (error) {
        if (attempt === 3 || !["EPERM", "EBUSY"].includes(error.code)) throw error;
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }
  }
}
