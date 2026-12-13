import assert from "node:assert/strict";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { interviewBody, sampleBody, corrected } from "./response-time-case.mjs";

export async function verifyReceiptBrowser({ base, space, cmd, data, reviewed }) {
  const cwd = fileURLToPath(new URL("..", import.meta.url));
  const customer = await cmd("member.save", { name: "客户复核员", role: "viewer" });
  const title = reviewed?.title ?? "资料库定稿 · 首次响应诊断 I-01 / W-17";
  const docId = reviewed?.id ?? await cmd("doc.save", { title, body: interviewBody });
  const evidence = reviewed?.summary ?? sampleBody.split("\n")[1];
  const diagnosis = reviewed?.summary ?? corrected;
  const line = reviewed ? 1 : 3;
  if (!reviewed) await cmd("doc.edit", { id: docId, expectedRevision: 1, title,
    body: [interviewBody, sampleBody, corrected].join("\n") });
  async function snapshot() {
    const state = await (await fetch(base + "/api/state")).json();
    return state.spaces.find((s) => s.id === space);
  }
  async function publication() {
    return (await snapshot()).publications.find((p) => p.clientDelivery && p.versions[0].doc === docId);
  }
  const app = await _electron.launch({ cwd, executablePath: reviewed?.binary || process.env.DAILY_RECEIPT_BROWSER,
    args: [".", "--disable-gpu", "--user-data-dir=" + join(data, "receipt-ui")],
    env: { ...process.env, DAILY_WORKBENCH_PORT: new URL(base).port, DAILY_WORKBENCH_DATA: data } });
  try {
    const owner = await workbenchWindow(app, base);
    owner.setDefaultTimeout(15000);
    const act = (name, id) => owner.locator('[data-act="' + name + '"]' + (id ? '[data-id="' + id + '"]' : ''));
    await owner.getByRole("button", { name: "切换工作空间" }).click();
    const menu = owner.getByRole("dialog", { name: "工作空间", exact: true });
    await menu.locator('[data-space-id="' + space + '"]').last().click();
    await menu.waitFor({ state: "hidden" });
    const dialog = owner.locator("#dialog");
    const btn = (name) => dialog.getByRole("button", { name, exact: true });
    const reader = owner.locator("#readerDock");
    const tools = async () => {
      await dialog.waitFor({ state: "hidden" });
      await reader.locator("#documentPreview").waitFor();
      const more = reader.locator(".reader-controls:not([open]) > summary");
      if (await more.count()) await more.click();
    };
    const readerButton = name => reader.getByRole("button", { name, exact: true });
    const results = owner.locator("#dfResults");
    const docs = owner.locator('#rail [data-id="docs"]');
    const filter = async (finalOnly) => {
      await owner.getByRole("button", { name: "筛选", exact: true }).click();
      await dialog.getByLabel("只看定稿").setChecked(finalOnly);
      await btn("应用筛选").click();
    };
    await docs.click();
    await results.getByRole("button", { name: title, exact: true }).click();
    await tools();
    if (reviewed) {
      await readerButton("编辑 Markdown").click();
      const body = await dialog.getByLabel("Markdown 正文").inputValue();
      assert.ok(body.includes(evidence) && body.includes("记录!B2") && body.includes("记录!C2"));
      await dialog.getByLabel("Markdown 正文").fill(body + "\n\n客户确认范围：单笔工单。");
      await btn("保存版本").click();
      await tools();
      await reader.getByText(/草稿 v2/).waitFor();
    }
    await readerButton("标为定稿").click();
    await btn("确认定稿").click();
    await tools();
    await reader.getByText(/定稿 v2 · 我/).waitFor();
    await readerButton("关闭预览").click();
    await filter(true);
    const match = results.getByRole("button", { name: title, exact: true });
    assert.equal(await match.getAttribute("data-id"), docId + ":2");
    await match.click();
    await dialog.locator("#libraryVersion").getByText(evidence, { exact: false }).first().waitFor();
    assert.equal(await dialog.getByLabel("查看版本").inputValue(), "2");
    await dialog.getByText("正在读取差异…", { exact: true }).waitFor({ state: "hidden" });
    if (process.env.DAILY_RECEIPT_SHOTS)
      await dialog.screenshot({ path: join(process.env.DAILY_RECEIPT_SHOTS, "issue29-34-library-final-v2.png") });
    await btn("将定稿 v2 交付给客户").click();
    await owner.getByLabel("指定收件人").selectOption(customer);
    const tomorrow = new Date(Date.now() + 86400000);
    tomorrow.setMinutes(tomorrow.getMinutes() - tomorrow.getTimezoneOffset());
    await owner.getByLabel("有效期至").fill(tomorrow.toISOString().slice(0, 16));
    await owner.getByRole("button", { name: "创建客户链接" }).click();
    await owner.getByText("客户复核员 · 对外交付 v2", { exact: true }).waitFor();
    const pub = await publication();
    assert.equal(pub.versions[0].sourceRevision, 2);
    assert.equal((await fetch(base + "/p/" + pub.id + "/")).status, 404);
    assert.equal((await fetch(base + "/pv/" + pub.id + "/2/")).status, 404);
    const grant = pub.clientLinks.find((r) => r.recipient === customer);
    const key = pub.id + ":" + grant.id;
    await act("pub-client-code", key).click();
    await dialog.getByRole("heading", { name: "客户设备配对" }).waitFor();
    const codes = await dialog.locator("code").allTextContents();
    assert.equal(codes.length, 3);
    const waiting = app.waitForEvent("window");
    await app.evaluate(({ BrowserWindow, session }, url) => {
      const profile = session.fromPartition("receipt-customer");
      profile.setCertificateVerifyProc((req, cb) => cb(req.hostname === "127.0.0.1" ? 0 : -3));
      const win = new BrowserWindow({ width: 1000, height: 860, webPreferences: { session: profile } });
      void win.loadURL(url);
    }, codes[0]);
    const page = await waiting;
    await page.getByLabel("本机显示的配对码").fill(codes[1]);
    await page.getByRole("button", { name: "连接", exact: true }).click();
    await page.getByText(diagnosis, { exact: true }).waitFor();
    assert.equal(page.url(), codes[2]);
    assert.ok(!(await page.locator("body").innerText()).includes("内部 v3"));
    await btn("关闭").click();
    await docs.click();
    await filter(false);
    await results.getByRole("button", { name: title, exact: true }).click();
    await tools();
    await readerButton("编辑 Markdown").click();
    await dialog.getByLabel("Markdown 正文").fill("内部 v3：核对全量工单");
    await btn("保存版本").click();
    await tools();
    await reader.getByText(/草稿 v3 · 已定稿 v2/).waitFor();
    const edited = (await snapshot()).docs.find((d) => d.id === docId);
    assert.equal(edited.revision, 3);
    assert.equal(edited.libraryFinal.revision, 2);
    assert.equal((await page.reload()).status(), 200);
    await page.getByText(evidence, { exact: true }).waitFor();
    assert.ok(!(await page.locator("body").innerText()).includes("内部 v3"));
    await page.getByLabel("原文行号").fill(String(line));
    await page.getByLabel("理由").fill("据 W-17 的两个时间戳签收，整体超时率待补样本。");
    const submitted = page.waitForResponse((r) => r.url() === codes[2] && r.request().method() === "POST");
    await page.getByRole("button", { name: "签收此稿" }).click();
    const result = await submitted;
    assert.equal(result.status(), 303, result.status() === 303 ? "" : await result.text());
    await page.getByRole("heading", { name: "已签收" }).waitFor();
    if (process.env.DAILY_RECEIPT_SHOTS)
      await page.screenshot({ path: join(process.env.DAILY_RECEIPT_SHOTS, "issue29-34-client-v2.png"), fullPage: true });
    const { receipt } = (await publication()).clientLinks.find((r) => r.id === grant.id);
    assert.deepEqual({ doc: receipt.doc, version: receipt.version, sourceRevision: receipt.sourceRevision,
      actor: receipt.actorId, quote: receipt.quote }, { doc: docId, version: 2, sourceRevision: 2, actor: customer, quote: evidence });
    await readerButton("关闭预览").click();
    await act("desk.more").click();
    await act("tab", "globe").click();
    await act("pub-history", pub.id).click();
    const row = owner.locator("#dialog article").filter({ hasText: "客户复核员 · 对外交付 v2" });
    await row.getByText("已签收", { exact: true }).waitFor();
    assert.match(await row.innerText(), /内部资料当前 v3/);
    assert.match(await row.locator("blockquote").innerText(), /09:00.*09:12/);
    await act("pub-client-withdraw", key).click();
    await owner.getByRole("button", { name: "确认撤回" }).click();
    await row.getByText(/已撤回/).waitFor();
    if (process.env.DAILY_RECEIPT_SHOTS)
      await row.screenshot({ path: join(process.env.DAILY_RECEIPT_SHOTS, "issue29-34-owner-receipt.png") });
    const archiveWindow = owner.waitForEvent("popup");
    await row.getByRole("link", { name: "回看冻结原稿" }).click();
    const archive = await archiveWindow;
    await archive.getByText(diagnosis, { exact: true }).waitFor();
    assert.equal(await archive.locator("ol li").nth(line - 1).innerText(), evidence);
    assert.ok(!(await archive.locator("body").innerText()).includes("内部 v3"));
    assert.equal((await page.reload()).status(), 410);
    assert.ok(!(await page.locator("body").innerText()).includes(diagnosis));
    return receipt;
  } finally {
    await app.close();
  }
}
