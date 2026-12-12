import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { host, until } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const shots = process.env.DAILY_REACTION_SHOTS || process.env.MIRADESK_TEST_SCREENSHOTS;
const cwd = fileURLToPath(new URL("../", import.meta.url));
const h = await host("reactions", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
let app, page;
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const shot = async name => {
  if (shots && page && !page.isClosed())
    await page.screenshot({ path: join(shots, "message-" + name + ".png"), animations: "disabled" });
};
try {
  app = await _electron.launch({
    cwd, executablePath: binary,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "desktop")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port },
  });
  if (binary) assert.equal(await app.evaluate(({ app }) => app.isPackaged), true);
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(10000);
  await page.setViewportSize({ width: 1500, height: 900 });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const main = page.locator("#main"), dialog = page.locator("#dialog");
  const timeline = id => main.locator("#msg-" + id);
  const dock = id => page.locator("#thread-msg-" + id);
  const messages = async () => (await h.snapshot()).channels[0].messages;
  const find = body => until(async () => (await messages()).find(m => m.body === body), Boolean);
  const likes = (row, pressed) => button(row, pressed ? "取消点赞" : "点赞");
  const chip = (row, emoji) => row.locator(".reaction").filter({ hasText: emoji + " 1" });
  async function hoverTools(row, selected = false) {
    await row.hover();
    const like = likes(row, selected);
    await like.waitFor();
    assert.equal(await like.getAttribute("aria-pressed"), String(selected));
    for (const name of ["引用回复", "转发", "更多"]) await button(row, name).waitFor();
    return like;
  }
  async function checkLike(id, selected) {
    const record = await until(async () => (await messages()).find(m => m.id === id),
      m => Boolean(m?.reactions?.["👍"]?.length) === selected);
    assert.deepEqual(record.reactions?.["👍"] || [], selected ? ["owner"] : []);
    for (const row of [timeline(id), dock(id)]) {
      await chip(row, "👍").waitFor({ state: selected ? "visible" : "hidden" });
      await hoverTools(row, selected);
    }
  }
  const rootText = "周末读书会定在周日下午两点，欢迎带上一本喜欢的书。";
  await main.locator("#draft").fill(rootText);
  await button(main, "发送").click();
  const root = await find(rootText);
  const source = timeline(root.id);
  const menu = page.locator("#messageMenu");
  const sourceLike = await hoverTools(source);
  await sourceLike.hover();
  const hoverReactions = page.locator("#messageMenu.emotes-only .reactionbar").filter({ hasText: "🎉" });
  await hoverReactions.waitFor({ timeout: 3000 });
  assert.equal(await page.getByRole("dialog").count(), 0);
  await shot("hover");
  await source.hover();
  await hoverReactions.waitFor({ state: "hidden" });
  await sourceLike.hover();
  const celebrate = button(hoverReactions, "🎉");
  await celebrate.waitFor({ timeout: 3000 });
  assert.equal(await celebrate.getAttribute("data-id"), root.id + ":🎉");
  await celebrate.click();
  await menu.waitFor({ state: "hidden" });
  await chip(source, "🎉").click();
  await chip(source, "🎉").waitFor({ state: "hidden" });
  await source.hover();
  await button(source, "引用回复").click();
  const childText = "我会带一本旅行随笔。";
  await main.locator("#draft").fill(childText);
  await button(main, "发送").click();
  const child = await find(childText);
  assert.equal(child.reply, root.id);
  await timeline(child.id).locator(".quote").filter({ hasText: rootText }).waitFor();

  await source.hover();
  await button(source, "在话题中回复").click();
  const right = dock(child.id);
  const like = await hoverTools(right);
  await like.click();
  await checkLike(child.id, true);
  await shot("thread-liked");
  const more = button(right, "更多");
  await more.click();
  await menu.waitFor();
  assert.equal(await menu.getAttribute("role"), "group");
  assert.equal(await page.locator("dialog[open], [role=dialog]:visible").count(), 0);
  const bounds = await menu.boundingBox();
  const viewport = page.viewportSize();
  assert.ok(bounds.width < viewport.width / 2 && bounds.height < viewport.height,
    "操作应以就近小菜单展示");
  // A small popup over a viewport-sized backdrop would still block the workspace.
  assert.ok(await page.locator("#rail").evaluate(rail => {
    const rect = rail.getBoundingClientRect();
    return rail.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
  }), "打开更多时左侧导航保持可点击");
  await shot("menu");
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  assert.ok(await more.evaluate(el => document.activeElement === el), "关闭菜单后焦点应回到更多");
  await more.click();
  await menu.locator(".reactionbar button").filter({ hasText: "🎉" }).click();
  await menu.waitFor({ state: "hidden" });
  for (const row of [right, timeline(child.id)]) await chip(row, "🎉").waitFor();
  await shot("two-reactions");

  await (await hoverTools(right, true)).click();
  await checkLike(child.id, false);
  await chip(right, "🎉").click();
  for (const row of [right, timeline(child.id)]) await chip(row, "🎉").waitFor({ state: "hidden" });
  await (await hoverTools(timeline(child.id))).click();
  await checkLike(child.id, true);
  await button(right, "转发").click();
  await dialog.getByText(childText, { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });

  // Reply to the child, not the thread root. Check the persisted target as well as the displayed quote.
  await right.hover();
  await button(right, "引用回复").click();
  const text = "可以把这本随笔借我一周吗？";
  await page.locator("#threadReply").fill(text);
  await shot("thread-quote");
  await button(page.locator("#threadForm"), "回复").click();
  const answer = await find(text);
  assert.equal(answer.reply, child.id);
  await dock(answer.id).waitFor();
  const quote = timeline(answer.id).locator(".quote").filter({ hasText: childText });
  await quote.click();
  await right.waitFor();
  await shot("thread-result");
  await page.reload();
  await chip(timeline(child.id), "👍").waitFor();
  const state = await h.snapshot();
  assert.equal(state.channels[0].messages.length, 3);
  assert.deepEqual(state.channels[0].messages.find(m => m.id === child.id).reactions, { "👍": ["owner"] });
  assert.equal(state.tasks.length, 0);
  assert.deepEqual(errors, []);
  console.log("PASS 主区和话题的悬停操作、双向点赞与撤销、叠加表情、取消转发、引用子消息及刷新恢复");
} catch (error) {
  await shot("failure");
  throw error;
} finally {
  try { await app?.close(); } finally { await h.close(); }
}
