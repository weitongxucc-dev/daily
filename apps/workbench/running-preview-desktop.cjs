const { BrowserWindow, WebContentsView, session } = require("electron");
const { randomUUID } = require("node:crypto");
const { matchesDesktopSender } = require("./desktop-ipc.cjs");

const channel = "daily:running-preview";

exports.installRunningPreview = function (workbench, host, ipc) {
  let current, generation = 0, timer;
  let activeScope, retired = false;
  const scopeOf = scope => JSON.stringify([scope?.space, scope?.channel, scope?.thread, scope?.id]);

  function close() {
    generation++;
    clearTimeout(timer);
    const old = current;
    current = undefined;
    if (old?.docked) {
      if (!workbench.isDestroyed()) workbench.contentView.removeChildView(old.window);
      if (!old.window.webContents.isDestroyed()) old.window.webContents.close();
    } else if (old && !old.window.isDestroyed()) old.window.destroy();
  }
  async function status(scope) {
    try {
      const response = await fetch(host + "/api/command", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(2500),
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "runningPreview.status", requestId: randomUUID(), params: scope }),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      return result.id;
    } catch { return { state: "unavailable" }; }
  }
  function reason(state) {
    switch (state) {
      case "offline": return "本机服务已关闭或端口不可达。";
      case "changed": return "运行身份、版本或入口已变化，请重新登记。";
      case "stopped": return "宿主已停止此预览。";
      default: return "原话题或宿主不可达。";
    }
  }
  function report(record, state) {
    if (current !== record) return;
    close();
    if (!workbench.isDestroyed()) workbench.webContents.send(channel, { id: record.id, state });
  }
  function poll(record) {
    timer = setTimeout(async () => {
      const result = await status(record.scope);
      if (current !== record) return;
      if (result.state !== "available") report(record, result.state);
      else poll(record);
    }, 1000);
  }
  async function open(scope, docked) {
    close();
    const attempt = generation;
    const run = await status(scope);
    if (attempt !== generation || retired) throw Error("当前话题已变化。");
    if (run.state !== "available") throw Error(reason(run.state));
    const isolated = session.fromPartition("daily-running-preview-" + randomUUID());
    isolated.setPermissionRequestHandler((_contents, _permission, reply) => reply(false));
    isolated.setPermissionCheckHandler(() => false);
    isolated.on("will-download", event => event.preventDefault());
    await isolated.setProxy({ mode: "direct" });
    if (attempt !== generation || retired) throw Error("当前话题已变化。");
    const webPreferences = { session: isolated, contextIsolation: true, sandbox: true,
      nodeIntegration: false, webSecurity: true, webviewTag: false, navigateOnDragDrop: false };
    const preview = docked ? new WebContentsView({ webPreferences }) :
      new BrowserWindow({ width: 920, height: 690, show: false, autoHideMenuBar: true,
        title: "Daily · 运行服务预览", webPreferences });
    if (docked) {
      preview.setVisible(false);
      workbench.contentView.addChildView(preview);
    } else preview.removeMenu();
    const record = { id: run.id, scope, window: preview, key: scopeOf(scope), docked };
    current = record;
    const page = preview.webContents;
    function allowed(value) {
      try { const url = new URL(value); return url.origin === run.origin && !url.username && !url.password; }
      catch { return false; }
    }
    isolated.webRequest.onBeforeRequest((request, done) => {
      if (current !== record || !allowed(request.url)) return done({ cancel: true });
      if (request.resourceType !== "mainFrame" && ["HEAD", "GET"].includes(request.method)) return done({});
      // Recheck the registered run before navigation or a user submission.
      void status(scope).then(result => {
        done({ cancel: current !== record || result.state !== "available" });
        if (result.state !== "available") report(record, result.state);
      });
    });
    page.setWindowOpenHandler(() => ({ action: "deny" }));
    for (const type of ["will-navigate", "will-frame-navigate", "will-redirect"])
      page.on(type, (event, details) => {
        const url = typeof details === "string" ? details : details?.url || event.url;
        if (!allowed(url)) event.preventDefault();
      });
    page.on("page-title-updated", event => event.preventDefault());
    if (!docked) preview.once("closed", () => {
      if (current === record) { close(); workbench.webContents.send(channel, { id: run.id, state: "closed" }); }
    });
    page.on("render-process-gone", () => report(record, "unavailable"));
    try {
      await page.loadURL(run.url);
      if (current !== record) throw Error("预览已关闭或原话题已变化。");
      if (!docked) preview.show();
      poll(record);
      return run;
    } catch (error) {
      if (current === record) close();
      throw Error("运行页面未打开，请核对服务状态和入口。");
    }
  }

  ipc.handle(channel, async (event, action, scope) => {
    if (!matchesDesktopSender(event, workbench.webContents, host + "/"))
      throw Error("仅可在本机 Daily 桌面管理运行预览。");
    if (action === "context") {
      const key = scopeOf(scope);
      if (key !== activeScope) { activeScope = key; close(); }
      return;
    }
    if (action === "close") { close(); return; }
    if (scopeOf({ ...scope, id: undefined }) !== activeScope) throw Error("当前话题已变化。");
    if (action === "open" || action === "dock") return open(scope, action === "dock");
    const record = current;
    if (action === "place") {
      if (!record?.docked || record.key !== scopeOf(scope)) return;
      const { bounds } = scope;
      const [width, height] = workbench.getContentSize();
      if (!bounds || ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isInteger) ||
          bounds.x < 0 || bounds.y < 0 || bounds.width < 120 || bounds.height < 60 ||
          bounds.x + bounds.width > width || bounds.y + bounds.height > height) {
        record.window.setVisible(false);
        return;
      }
      record.window.setBounds(bounds);
      record.window.setVisible(true);
      return;
    }
    if (action !== "capture" || !record || record.key !== scopeOf(scope)) throw Error("请先打开当前运行预览。");
    const before = await status(scope);
    if (before.state !== "available" || current !== record) throw Error(reason(before.state));
    const image = await record.window.webContents.capturePage();
    const after = await status(scope);
    if (after.state !== "available" || current !== record || image.isEmpty()) throw Error("运行预览已经变化，请重新截取。");
    const reduced = image.getSize().width > 1200 ? image.resize({ width: 1200 }) : image;
    const bytes = reduced.toPNG();
    if (bytes.length > 1024 * 1024) throw Error("截图超过 1 MiB，请缩小预览窗口。");
    return "data:image/png;base64," + bytes.toString("base64");
  });
  workbench.webContents.on("did-start-loading", close);
  workbench.once("closed", () => { retired = true; close(); ipc.removeHandler(channel); });
};
