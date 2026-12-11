import assert from "node:assert/strict";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { corrected } from "./response-time-case.mjs";

export async function verifyReceiptBrowser({ base, space, publication, cmd, data }) {
  const cwd = fileURLToPath(new URL("..", import.meta.url));
  const customer = await cmd("member.save", { name: "客户复核员", role: "viewer" });
  const app = await _electron.launch({ cwd, executablePath: process.env.DAILY_RECEIPT_BROWSER,
    args: [".", "--disable-gpu", "--user-data-dir=" + join(data, "receipt-ui")],
    env: { ...process.env, DAILY_WORKBENCH_PORT: new URL(base).port, DAILY_WORKBENCH_DATA: data } });
  try {
    const owner = await workbenchWindow(app, base);
    owner.setDefaultTimeout(15000);
    const act = (name, id) => owner.locator('[data-act="' + name + '"]' + (id ? '[data-id="' + id + '"]' : ''));
    await owner.getByRole("button", { name: "切换工作空间" }).click();
    await act("space", space).click();
    await act("desk.more").click();
    await act("tab", "globe").click();
    await owner.getByRole("button", { name: "版本记录", exact: true }).click();
    const pub = await publication();
    await act("pub-client-issue", pub.id + ":2").click();
    await owner.getByLabel("指定收件人").selectOption(customer);
    const tomorrow = new Date(Date.now() + 86400000);
    tomorrow.setMinutes(tomorrow.getMinutes() - tomorrow.getTimezoneOffset());
    await owner.getByLabel("有效期至").fill(tomorrow.toISOString().slice(0, 16));
    await owner.getByRole("button", { name: "创建客户链接" }).click();
    await owner.getByText("客户复核员 · 对外交付 v2", { exact: true }).waitFor();
    const grant = (await publication()).clientLinks.find((r) => r.recipient === customer);
    const key = pub.id + ":" + grant.id;
    await act("pub-client-code", key).click();
    const codes = await owner.locator("#dialog code").allTextContents();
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
    await page.getByText(corrected, { exact: true }).waitFor();
    assert.equal(page.url(), codes[2]);
    assert.ok(!(await page.locator("body").innerText()).includes("内部 v3"));
    await page.getByLabel("原文行号").fill("3");
    await page.getByLabel("理由").fill("据 W-17 的两个时间戳签收，整体超时率待补样本。");
    const submitted = page.waitForResponse((r) => r.url() === codes[2] && r.request().method() === "POST");
    await page.getByRole("button", { name: "签收此稿" }).click();
    const result = await submitted;
    assert.equal(result.status(), 303, result.status() === 303 ? "" : await result.text());
    await page.getByRole("heading", { name: "已签收" }).waitFor();
    if (process.env.DAILY_RECEIPT_SHOTS)
      await page.screenshot({ path: join(process.env.DAILY_RECEIPT_SHOTS, "issue29-client-v2.png"), fullPage: true });
    await owner.getByRole("button", { name: "关闭", exact: true }).click();
    await owner.getByRole("button", { name: "版本记录", exact: true }).click();
    const row = owner.locator("#dialog article").filter({ hasText: "客户复核员 · 对外交付 v2" });
    await row.getByText("已签收", { exact: true }).waitFor();
    assert.match(await row.innerText(), /内部资料当前 v3/);
    await act("pub-client-withdraw", key).click();
    await owner.getByRole("button", { name: "确认撤回" }).click();
    await row.getByText(/已撤回/).waitFor();
    if (process.env.DAILY_RECEIPT_SHOTS)
      await row.screenshot({ path: join(process.env.DAILY_RECEIPT_SHOTS, "issue29-owner-receipt.png") });
    const archiveWindow = owner.waitForEvent("popup");
    await row.getByRole("link", { name: "回看冻结原稿" }).click();
    const archive = await archiveWindow;
    await archive.getByText(corrected, { exact: true }).waitFor();
    assert.ok(!(await archive.locator("body").innerText()).includes("内部 v3"));
    assert.equal((await page.reload()).status(), 410);
    assert.ok(!(await page.locator("body").innerText()).includes(corrected));
  } finally {
    await app.close();
  }
}
