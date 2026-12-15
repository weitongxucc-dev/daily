import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { host, until } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";

const binary = process.env.MIRADESK_TEST_EXE && resolve(process.env.MIRADESK_TEST_EXE);
const electron = binary || process.env.DAILY_TEST_SOURCE_ELECTRON;
assert.ok(electron, "设置 MIRADESK_TEST_EXE 或 DAILY_TEST_SOURCE_ELECTRON");
const cwd = fileURLToPath(new URL("../", import.meta.url));
const evidence = process.env.DAILY_CHAT_LAYOUT_SHOTS;
const baseline = process.argv.includes("--baseline");
const profile = mkdtempSync(join(tmpdir(), "daily-chat-layout-"));
if (evidence) mkdirSync(evidence, { recursive: true });
for (const name of Object.keys(process.env)) {
  if (!/^(systemroot|windir|comspec|pathext|path|programfiles(?:[(]x86[)])?|systemdrive|temp|tmp)$/i.test(name))
    delete process.env[name];
}
Object.assign(process.env, {
  USERPROFILE: profile, APPDATA: join(profile, "Roaming"), LOCALAPPDATA: join(profile, "Local"),
  DAILY_WORKBENCH_CLAUDE_SESSIONS_ROOT: join(profile, "empty-claude"),
  DAILY_WORKBENCH_CODEX_SESSIONS_ROOT: join(profile, "empty-codex"),
});
mkdirSync(process.env.DAILY_WORKBENCH_CLAUDE_SESSIONS_ROOT);
mkdirSync(process.env.DAILY_WORKBENCH_CODEX_SESSIONS_ROOT);

let h, app, page, stage = "启动隔离工作台";
const q = selector => page.locator(selector);
const byName = (scope, name) => scope.getByRole("button", { name, exact: true });
const roomButton = id => q('#side [data-act="room"][data-id="' + id + '"]');
const shot = async name => {
  if (page && evidence) await page.screenshot({ path: join(evidence, name + ".png"), animations: "disabled" });
};
function contrast(a, b) {
  const luminance = color => color.match(/[\d.]+/g).slice(0, 3).map(value => Number(value) / 255)
    .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
    .reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + .05) / (dark + .05);
}
const record = async (name, inspect = false) => {
  const dimensions = await page.evaluate(() => {
    const box = selector => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return { x: rect.x, right: rect.right, y: rect.y, bottom: rect.bottom, width: rect.width, height: rect.height,
        font: parseFloat(getComputedStyle(el).fontSize), scroll: el.scrollWidth, client: el.clientWidth };
    };
    return {
      viewport: [innerWidth, innerHeight], documentWidth: document.documentElement.scrollWidth,
      dpr: devicePixelRatio, appearance: getComputedStyle(document.documentElement).fontSize,
      side: box("#side"), room: box("#side .desk-room.selected"), nav: box('#rail [data-id="chat"]'),
      main: box("#main"), head: box("#main .panehead"), heading: box("#main h1"),
      headActions: box("#main .headright"), avatar: box(".timeline article.message > .avatar"),
      body: box("#main .timeline .message .markdownPreview"), draft: box("#draft"), hint: box("#composer [data-group-send]"),
      foot: box("#composer .composefoot"), send: box("#composer .send"), plan: box('#composer [data-act="team.preview"]'),
      inspector: box("#inspect"),
      foreground: getComputedStyle(document.querySelector("#composer [data-group-send]")).color,
      background: getComputedStyle(document.querySelector("#main")).backgroundColor,
      continuationGap: parseFloat(getComputedStyle(document.querySelector(
        ".timeline .message:has(+ .message-continuation)") || document.querySelector(".timeline .message")).marginBottom),
      clippedControls: [...document.querySelectorAll("#composer .composefoot :is(button, select)")].flatMap(el => {
        const rect = el.getBoundingClientRect(), composer = document.querySelector("#composer").getBoundingClientRect();
        return rect.width && (rect.left < composer.left || rect.right > composer.right || rect.bottom > composer.bottom)
          ? [el.ariaLabel || el.textContent.trim()] : [];
      }),
    };
  });
  console.log(name, JSON.stringify(dimensions));
  await shot(name);
  if (!baseline) {
    const { viewport, documentWidth, head, heading, main, nav, draft, hint, send, plan, foot, body, avatar, room, inspector } = dimensions;
    if (inspect) {
      assert.ok(inspector.width >= 240 && inspector.right <= viewport[0] + 1);
      assert.ok(documentWidth <= viewport[0] + 1, "右栏打开后页面横向溢出 " + name);
      return;
    }
    assert.ok(documentWidth <= viewport[0] + 1, "页面横向溢出 " + name);
    assert.ok(heading.width >= 130 && heading.scroll <= heading.client + 1 && head.height >= 56,
      "标题与操作区域冲突 " + name);
    assert.ok(draft.font === 16.25 && body.font === 16.25, "消息和输入字体不匹配 " + name);
    assert.ok(draft.height >= 50 && draft.height <= viewport[1] * .3 && avatar.width === 30 && avatar.height === 30);
    assert.equal(dimensions.continuationGap, 6);
    assert.ok(nav.height >= 40 && (room.height === 0 || room.height >= 54));
    assert.ok(send.width >= 40 && send.right <= main.right - 4 && send.bottom < viewport[1] - 3);
    assert.ok(Math.abs((plan.y + plan.bottom) / 2 - (send.y + send.bottom) / 2) <= 1 && hint.width >= 190 && hint.scroll <= hint.client + 1);
    assert.ok(foot.scroll <= foot.client + 1);
    assert.deepEqual(dimensions.clippedControls, []);
    assert.ok(contrast(dimensions.foreground, dimensions.background) >= 4.5);
  }
};

try {
  h = await host("phase3-chat-layout", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
  const space = await h.snapshot();
  const local = space.assistants.find(a => a.engine === "local");
  const name = "课堂观察材料同行复核与归档协作讨论组";
  const group = await h.command("team.create", { name, assistants: [local.id, space.assistants.find(a => a.id !== local.id).id],
    lead: local.id, members: [] });
  const first = await h.command("message.send", { channel: group, text: "周五核对课堂观察原稿。请保留甲组和乙组各自的观察时间，等原件收齐后再汇总。" });
  await h.command("message.send", { channel: group, reply: first, text: "甲组：上午 09:00 开始，09:12 记下第一条结果。" });
  await h.command("message.send", { channel: group, reply: first, text: "乙组：先核对同名原稿的日期。这个样本供界面回归使用。" });
  await h.command("message.send", { channel: group, text: "长标识 " + "ObserveMarch12".repeat(12) });
  const dm = (await h.snapshot()).channels.find(room => room.assistantId === local.id);
  assert.ok(dm);

  app = await _electron.launch({ cwd, executablePath: electron,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--disable-background-networking",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1", "--user-data-dir=" + join(profile, "electron")],
    env: { ...process.env, DAILY_WORKBENCH_PORT: new URL(h.base).port, DAILY_WORKBENCH_DATA: h.folder },
  });
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1360, height: 900 });
  await roomButton(group).click();
  await page.getByRole("heading", { name, exact: true }).waitFor();
  await q('[data-act="desk.theme"]:visible').press("Enter");
  await q('#dialog [data-id="125%"]').press("Enter");
  await page.keyboard.press("Escape");
  await page.locator("#draft").fill("请周五核对课堂观察。");
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    for (const [width, height] of [[1360, 900], [760, 840], [390, 844]]) {
      stage = theme + " " + width;
      await page.setViewportSize({ width, height });
      await page.evaluate(() => document.fonts.ready);
      await record("group-" + width + "-" + theme);
    }
  }

  stage = "键盘打开和关闭频道列表，保留收件人草稿";
  const sidebar = q('#main [data-act="sidebar"]');
  await sidebar.press("Enter");
  await roomButton(group).waitFor();
  if (!baseline) {
    assert.equal(await sidebar.getAttribute("aria-expanded"), "true");
    assert.equal(await page.evaluate(() => document.activeElement.id), "desk-chat");
  }
  await shot("group-390-dark-channel-drawer");
  await page.keyboard.press("Escape");
  assert.equal(await sidebar.evaluate(el => el === document.activeElement), true);
  if (!baseline) assert.equal(await sidebar.getAttribute("aria-expanded"), "false");
  await sidebar.press("Enter");
  await roomButton(dm.id).press("Enter");
  await q("#main .empty").getByText(/发条消息/).waitFor();
  assert.equal(await q("#draft").inputValue(), "");
  await shot("empty-dm-390-dark");
  const dmDraft = q("#draft");
  const beforeGreeting = (await h.snapshot()).tasks.length;
  await dmDraft.fill("你好");
  await dmDraft.press("Enter");
  await q("#main .message.direct.from-peer .botface").first().waitFor();
  assert.equal((await h.snapshot()).tasks.length, beforeGreeting);
  await shot("dm-390-dark");
  await sidebar.press("Enter");
  await roomButton(group).press("Enter");
  assert.equal(await q("#draft").inputValue(), "请周五核对课堂观察。");

  stage = "窄屏原话题和收件箱键盘入口";
  await q('#msg-' + first + ' .open-topic').press("Enter");
  await q("#threadReply").waitFor();
  await record("thread-390-dark", true);
  await byName(q("#inspect"), "关闭话题").press("Enter");
  const inbox = byName(q("#main .headright"), "收件箱");
  await inbox.press("Enter");
  await page.getByRole("heading", { name: "收件箱", exact: true }).waitFor();
  if (!baseline) assert.ok(await sidebar.isVisible());

  stage = "Shift+Enter 换行，Enter 只发群消息";
  await sidebar.press("Enter");
  await roomButton(group).press("Enter");
  const draft = q("#draft");
  await draft.press("End");
  await byName(q("#composer"), "@ 助手").press("Enter");
  await byName(q("#draftMentions"), "@" + local.name).press("Enter");
  await q("#composer [data-group-send]").getByText(new RegExp(local.name)).waitFor();
  await shot("group-390-dark-recipient");
  await byName(q("#composer"), "安排分工").press("Enter");
  await byName(q("#dialog"), "发送并开始协作").waitFor();
  await byName(q("#dialog"), "取消").press("Enter");
  assert.equal((await h.snapshot()).tasks.length, 0);
  await draft.fill("请周五核对课堂观察。");
  await draft.press("End");
  await draft.press("Shift+Enter");
  await page.keyboard.insertText("第二行说明");
  assert.match(await draft.inputValue(), /。\n第二行说明$/);
  const before = await h.snapshot();
  await draft.press("Enter");
  await until(async () => (await h.snapshot()).channels.find(c => c.id === group).messages.at(-1),
    last => last?.body === "请周五核对课堂观察。\n第二行说明");
  assert.equal((await h.snapshot()).tasks.length, before.tasks.length);
  await page.waitForFunction(() => document.querySelector("#draft")?.value === "");
  await draft.fill("保留键盘焦点");
  const send = byName(q("#composer"), "发送");
  await send.focus();
  const focus = await send.evaluate(el => ({
    outline: getComputedStyle(el).outlineWidth,
    color: getComputedStyle(el).color,
    background: getComputedStyle(el).backgroundColor,
  }));
  if (!baseline) {
    assert.ok(parseFloat(focus.outline) >= 2, JSON.stringify(focus));
    assert.ok(contrast(focus.color, focus.background) >= 3);
  }
  await shot("group-390-dark-keyboard");
  assert.deepEqual(errors, []);
} catch (error) {
  await shot("failed").catch(() => {});
  throw Error(stage, { cause: error });
} finally {
  try { await app?.close(); await h?.close(); }
  finally { rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 220 }); }
}
