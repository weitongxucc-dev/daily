import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join, dirname, resolve } from "node:path";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { host, until } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";

const binary = process.env.MIRADESK_TEST_EXE && resolve(process.env.MIRADESK_TEST_EXE);
const h = await host("note-check", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
const folder = join(h.folder, "manual-reviews");
const shots = process.env.DAILY_WEB_SHOTS;
const note = "课堂记录不进入聊天";
let app;
// Identify only a Notepad launched with the unique disposable test path.
function notepads(close) {
  const result = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `
    $list=@(Get-CimInstance Win32_Process -Filter "Name='notepad.exe'" |Where-Object {
      $_.ExecutablePath -eq "$env:SystemRoot\\System32\\notepad.exe" -and $_.CommandLine.Contains($env:NOTE_REVIEW_ROOT)
    })
    foreach($p in $list) {
      $window=Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue
      if($window.MainWindowTitle -like "*Daily-review-*") {
        $p.ProcessId
        if($env:NOTE_REVIEW_CLOSE -eq '1'){ $window.CloseMainWindow()|Out-Null }
      }
    }`], { windowsHide: true, encoding: "utf8", env: { ...process.env, NOTE_REVIEW_ROOT: folder,
      NOTE_REVIEW_CLOSE: close ? "1" : "0" } });
  return result.trim().split(/\s+/).filter(Boolean).length;
}
try {
  const channel = (await h.snapshot()).channels.find(r => !r.assistantId && !r.team).id;
  await h.command("doc.save", { title: "科学的春天", body: note });
  const root = await h.command("message.send", { channel, text: "请核对课堂记录的字数。" });
  const cwd = fileURLToPath(new URL("../", import.meta.url));
  app = await _electron.launch({ executablePath: binary, cwd,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder,"desktop")],
    env: { ...process.env, DAILY_WORKBENCH_DATA:h.folder, DAILY_WORKBENCH_PORT:new URL(h.base).port } });
  const page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(10000);
  await page.locator('#rail [data-id="chat"]').click();
  await page.locator('#side [data-id="' + channel + '"]').first().click();
  const origin = page.locator("#msg-" + root);
  await origin.hover();
  await origin.getByRole("button", { name: "在话题中回复", exact: true }).click();
  const form = page.locator("#threadForm");
  const click = label => form.getByRole("button", { name: label, exact: true }).click();
  await page.locator("#threadReply").fill("核对结果");
  await click("记事本核对");
  await click("授权并打开");
  await click("停止并撤权");
  assert.equal(await form.locator(".desktop-check").count(), 0);
  assert.equal(await page.locator("#threadReply").inputValue(), "核对结果");
  await click("记事本核对");
  await click("授权并打开");
  await form.getByRole("button", { name: "核对已保存副本" }).waitFor();
  await until(() => notepads(false), n => n > 0);
  await click("核对已保存副本");
  await form.getByRole("button", { name:"加入回复草稿" }).waitFor();
  if (shots) {
    mkdirSync(shots, { recursive:true });
    await page.screenshot({path:join(shots,"01-notepad.png")});
  }
  await click("加入回复草稿");
  const msg = await page.locator("#threadReply").inputValue();
  assert.ok(msg.includes("原稿 " + note.length + " 字") && !msg.includes(note));
  await click("回复");
  const read = async () => (await h.snapshot()).channels.find(c=>c.id===channel).messages;
  const replies = await until(read, messages => messages.some(m=>m.reply===root && m.body===msg));
  assert.equal(replies.length, 2);
  assert.equal((await h.snapshot()).tasks.length, 0);
  console.log("Windows Notepad · grant, stop, re-authorize, count only, reply in original thread OK");
} finally {
  try { notepads(true); } finally { await app?.close(); await h.close(); }
}
