import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { host } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const cwd = fileURLToPath(new URL("../", import.meta.url));
const h = await host("catalog-icons", "127.0.0.1", binary && join(dirname(binary), "resources/app/host.mjs"));
let app;
try {
  // Offline identity fixtures only. No credentials or active providers.
  await h.stop();
  const file = join(h.folder, "workspace.json");
  const data = JSON.parse(readFileSync(file, "utf8"));
  data.spaces[0].modelProviders = [
    ["DeepSeek", "api.deepseek.com", "deepseek-flash", "DeepSeek Flash"],
    ["Google", "generativelanguage.googleapis.com", "gemini-demo", "Gemini 示例"],
    ["Anthropic", "api.anthropic.com", "claude-demo", "Claude 示例"],
    ["自定义来源", "example.invalid", "deepseek-flash", "DeepSeek Flash"],
  ].map(([name, domain, model, label], i) => ({
    id: "offline-" + i, name, endpoint: "https://" + domain + "/v1", enabled: false, protocol: "openai-chat",
    access: "owner", checks: {}, generation: "offline-" + i, models: [{ id: model, name: label, efforts: [] }],
  }));
  writeFileSync(file, JSON.stringify(data));
  await h.start({ reusePort: true });
  app = await _electron.launch({ cwd, executablePath: binary,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "desktop")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  const page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(10000);
  await page.setViewportSize({ width: 1360, height: 900 });
  const dialog = page.locator("#dialog");
  await page.getByRole("button", {name:"工作空间设置",exact:true}).first().press("Enter");
  await dialog.getByRole("button", {name:"模型供应商",exact:true}).click();
  await dialog.getByRole("button", {name:"打开模型目录",exact:true}).click();
  const rows = dialog.locator("[data-directory-model]");
  await rows.first().waitFor();
  assert.equal(await rows.count(), 4);
  for (const [host, icon] of [["api.deepseek.com","deepseek"], ["generativelanguage.googleapis.com","gemini"], ["api.anthropic.com","claude"]]) {
    const image = rows.filter({ hasText: host }).locator(".model-identity img");
    assert.equal(await image.getAttribute("src"), "/model-icons/" + icon + ".svg");
    await image.evaluate(el => el.decode());
  }
  assert.equal(await rows.filter({hasText:"example.invalid"}).locator("img").count(), 0);
  for (const [width, height, theme] of [[1360,900,"light"],[760,800,"dark"],[390,844,"dark"]]) {
    await page.setViewportSize({width,height});
    await page.evaluate(t => {
      document.documentElement.dataset.theme = t;
      document.documentElement.style.fontSize = t === "light" ? "100%" : "125%";
    }, theme);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const metrics = await dialog.evaluate(el => ({
      width: el.clientWidth, over: el.scrollWidth - el.clientWidth,
      inside: [...el.querySelectorAll(".model-directory-actions button")].every(x => {
        const r = x.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth && r.height >= 24;
      }),
    }));
    console.log(width, theme, metrics);
    assert.ok(metrics.over <= 1 && metrics.inside);
    const shots = process.env.DAILY_PHASE3_SHOTS;
    if (shots) {
      mkdirSync(shots,{recursive:true});
      await page.screenshot({ path: join(shots, "marks-" + width + ".png") });
    }
  }
} finally {
  await app?.close();
  await h.close();
}
