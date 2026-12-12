import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { host, until } from "./network-fixture.mjs";

const h = await host("library-visibility");
let browser;
try {
  const initial = await h.snapshot();
  const assistant = initial.assistants.find(a => a.engine === "local");
  const workspace = await h.command("filedesk.workspace", { title: "客户资料复核" });
  const doc = await h.command("filedesk.file", { workspace, path: "W-17.md", body: "首次响应 12 分钟" });
  const create = (channel, text) => h.command("task.create", { channel, text, assistant: assistant.id, docs: [doc] });
  const shared = await create(initial.channels.find(c => !c.assistantId).id, "共享复核稿");
  const privateTask = await create(initial.channels.find(c => c.assistantId === assistant.id).id, "个人访谈草稿");
  const delivered = await until(h.snapshot, s => [shared, privateTask].every(id => s.tasks.find(t => t.id === id)?.versions.length));
  const draft = delivered.tasks.find(t => t.id === shared).versions[0];
  const privateDraft = delivered.tasks.find(t => t.id === privateTask).versions[0];
  const member = await h.command("member.save", { name: "复核人", role: "admin" });
  const response = await fetch(h.base + "/api/pairing", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ space: initial.id, member }) });
  assert.equal(response.status, 200);
  const { code } = await response.json();
  browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({ ignoreHTTPSErrors: true });
  page.setDefaultTimeout(12000);
  await page.goto(h.origin + "/pair");
  await page.locator('[name="code"]').fill(code);
  await page.getByRole("button", { name: "连接", exact: true }).click();
  await page.locator('#rail [data-id="docs"]').click();
  const results = page.locator("#dfResults"), dialog = page.locator("#dialog");
  const button = (root, name) => root.getByRole("button", { name, exact: true });
  const filter = async finalOnly => {
    await button(page, "筛选").click();
    await dialog.getByLabel("工作区", { exact: true }).selectOption(workspace);
    assert.equal(await dialog.locator('option[value="' + privateTask + '"]').count(), 0);
    await dialog.getByLabel("来源会话").selectOption(shared);
    await dialog.getByLabel("只看定稿").setChecked(finalOnly);
    await button(dialog, "应用筛选").click();
  };
  await filter(false);
  await results.getByText("匹配 1 项资料").waitFor();
  const row = results.locator('[data-act="files.open"][data-id="' + draft + '"]');
  await row.click();
  const reader = page.locator("#readerDock");
  await reader.locator(".reader-controls summary").first().click();
  await button(reader, "标为定稿").click();
  await button(dialog, "确认定稿").click();
  await dialog.waitFor({state:"hidden"});
  await reader.locator(".reader-controls summary").first().click();
  await reader.getByText(/定稿 v1/).first().waitFor();
  await button(reader, "关闭预览").click();
  await h.command("member.save", { id: member, name: "复核人", role: "viewer" });
  await page.reload();
  await page.locator('#rail [data-id="docs"]').click();
  await filter(true);
  await results.getByText("匹配 1 项资料").waitFor();
  const projected = await page.evaluate(async () => (await fetch("/api/state")).json());
  assert.equal(projected.actorRole, "viewer");
  assert.ok(!projected.spaces[0].docs.some(d => d.id === privateDraft));
  assert.ok(!projected.spaces[0].tasks.some(t => t.id === privateTask));
  await row.click();
  await reader.locator(".reader-controls summary").first().click();
  assert.equal(await button(reader, "标为定稿").count(), 0);
  await button(reader, "打开来源会话").click();
  await page.locator("#main").getByText("共享复核稿", { exact: true }).first().waitFor();
  const status = await page.evaluate(async ({space, id}) => (await fetch("/api/command", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({requestId: crypto.randomUUID(), op: "doc.finalize", params: {space, id, revision: 1, expectedFinal: 1}})
  })).status, {space: initial.id, id: draft});
  assert.equal(status, 403);
  console.log("真实 HTTPS 配对：管理员可定稿；降为只读后仅见共享计数、稿次及原会话；宿主拒绝定稿。");
} finally {
  if (browser) await browser.close();
  await h.close();
}
