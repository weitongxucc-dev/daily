const { app, BrowserWindow, desktopCapturer, dialog, globalShortcut, ipcMain, screen, shell } = require("electron");
const { spawn } = require("node:child_process");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { readFileSync, renameSync, writeFileSync } = require("node:fs");
const { productName, version: build } = require("./package.json");
if (process.platform === "win32") {
  app.setAppUserModelId(require("./package.json").channel === "personal-pilot" ? "Daily.PersonalPilot" : "Daily.Workbench");
}
const defaults = require("./local-defaults.cjs");
const { matchesDesktopSender } = require("./desktop-ipc.cjs");
const { registerProviderSettings } = require("./provider-desktop.cjs");
const origin = "http://127.0.0.1:" + defaults.port;
let quitting = false;

function showMain(win) {
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

async function healthy() {
  try {
    const r = await fetch(origin + "/api/health", {
      signal: AbortSignal.timeout(700),
    });
    const info = await r.json();
    if (info.app !== defaults.appId) return false;
    return info.build === build && info.version === defaults.hostVersion
      ? "ready"
      : "older";
  } catch {
    return false;
  }
}
function createTurnIsland(main) {
  const url = origin + "/island.html";
  const settingsFile = path.join(defaults.data, "desktop-island.json");
  let enabled = true;
  try {
    enabled = JSON.parse(readFileSync(settingsFile, "utf8")).enabled !== false;
  } catch {}
  const win = new BrowserWindow({
    width: 408,
    height: 36,
    show: false,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    hasShadow: false,
    resizable: false,
    skipTaskbar: true,
    focusable: false,
    fullscreenable: false,
    movable: false,
    webPreferences: {
      preload: path.join(__dirname, "island-preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      navigateOnDragDrop: false,
      partition: "turn-island",
      backgroundThrottling: false,
    },
  });
  win.removeMenu();
  win.setAlwaysOnTop(true, "floating");
  if (process.platform === "darwin")
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  for (const event of ["will-navigate", "will-redirect", "will-frame-navigate"])
    win.webContents.on(event, (event) => event.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_, __, callback) => callback(false));
  win.webContents.session.setPermissionCheckHandler(() => false);

  const collapsedHeight = 36;
  let expanded = false, height = collapsedHeight, wantsInput = false;
  let ignoresMouse, outsideAt = 0, waitForExit = false, ready = false, pointerTimer;
  function place() {
    const { bounds, workArea } = screen.getPrimaryDisplay();
    const width = Math.min(408, workArea.width);
    win.setBounds({
      x: Math.round(bounds.x + (bounds.width - width) / 2),
      y: workArea.y,
      width,
      height: Math.min(height, workArea.height),
    });
  }
  function ignore(value) {
    if (ignoresMouse === value) return;
    ignoresMouse = value;
    win.setIgnoreMouseEvents(value, { forward: true });
  }
  function expand(value) {
    if (expanded === value) return;
    expanded = value;
    height = value ? 172 : collapsedHeight;
    outsideAt = 0;
    place();
    win.webContents.send("island:expanded", value);
  }
  function releaseInput() {
    if (!wantsInput) return;
    wantsInput = false;
    win.blur();
    win.setFocusable(false);
  }
  function checkPointer() {
    const { x, y } = screen.getCursorScreenPoint();
    const box = win.getBounds();
    const inset = Math.max(6, (box.width - 302) / 2);
    const capsule = x >= box.x + inset && x < box.x + box.width - inset &&
      y >= box.y && y < box.y + collapsedHeight;
    const panel = expanded && x >= box.x + 6 && x < box.x + box.width - 6 &&
      y >= box.y + collapsedHeight && y < box.y + box.height - 4;
    if (!capsule) waitForExit = false;
    if (!expanded && capsule && !waitForExit) expand(true);
    const inside = expanded && (capsule || panel);
    ignore(!inside);
    if (inside || wantsInput) outsideAt = 0;
    else if (expanded) {
      outsideAt ||= Date.now();
      if (Date.now() - outsideAt >= 180) expand(false);
    }
  }
  function collapse() {
    waitForExit = true;
    releaseInput();
    expand(false);
    ignore(true);
  }
  function updateVisibility() {
    if (!ready) return;
    clearInterval(pointerTimer);
    if (!enabled) {
      collapse();
      win.webContents.send("island:shown", false);
      win.hide();
      return;
    }
    place();
    ignore(true);
    win.showInactive();
    win.webContents.send("island:shown", true);
    pointerTimer = setInterval(checkPointer, 45);
  }
  const channels = [];
  function bind(channel, operation, { mainAllowed = false, invoke = false } = {}) {
    const desktopOnly = (event, ...args) => {
      if (matchesDesktopSender(event, win.webContents, url)) return operation(...args);
      if (mainAllowed && matchesDesktopSender(event, main.webContents, origin + "/"))
        return operation(...args);
    };
    channels.push({ channel, invoke, listener: desktopOnly });
    if (invoke) ipcMain.handle(channel, desktopOnly);
    else ipcMain.on(channel, desktopOnly);
  }
  bind("island:resize", (value) => {
    if (!expanded || !Number.isFinite(value)) return;
    const nextHeight = Math.min(490, Math.max(collapsedHeight, Math.ceil(value)));
    if (nextHeight === height) return;
    height = nextHeight;
    place();
  });
  bind("island:focus-input", (active) => {
    if (active === true && expanded && enabled) {
      wantsInput = true;
      win.setFocusable(true);
      win.focus();
    } else releaseInput();
  }, { invoke: true });
  win.on("blur", () => {
    if (!wantsInput) return;
    wantsInput = false;
    win.setFocusable(false);
    win.webContents.send("island:input-blurred");
  });
  let keyboardOpen = false;
  function islandShortcut(event, input) {
    if (!ready || !enabled || win.isDestroyed() || input.type !== "keyDown" || input.isAutoRepeat ||
        !input.alt || !input.shift || input.control || input.meta || input.code !== "KeyI") return;
    event.preventDefault();
    expand(true);
    wantsInput = keyboardOpen = true;
    win.setFocusable(true);
    win.focus();
    win.webContents.send("island:keyboard");
  }
  main.webContents.on("before-input-event", islandShortcut);
  win.once("closed", () => {
    if (!main.isDestroyed()) main.webContents.off("before-input-event", islandShortcut);
  });
  bind("island:collapse", () => {
    const restore = keyboardOpen;
    keyboardOpen = false;
    collapse();
    if (restore && !main.isDestroyed()) main.focus();
  });
  bind("island:visibility", (value) => {
    if (typeof value === "boolean" && value !== enabled) {
      const temp = settingsFile + "." + randomUUID();
      writeFileSync(temp, JSON.stringify({ enabled: value }), { flag: "wx", mode: 0o600 });
      renameSync(temp, settingsFile);
      enabled = value;
      updateVisibility();
    }
    return enabled;
  }, { mainAllowed: true, invoke: true });
  const validId = (value) => typeof value === "string" && /^[a-zA-Z0-9-]{1,80}$/.test(value);
  bind("island:open", (route) => {
    if (!validId(route?.space) || !validId(route?.id) ||
      !["session", "loop", "approval"].includes(route.view) ||
      (route.action !== undefined && (typeof route.action !== "string" || route.action.length > 1024)) ||
      (route.item !== undefined && !validId(route.item))) return;
    collapse();
    showMain(main);
    main.webContents.send("island:route", route);
  }, { invoke: true });
  bind("island:drop-error", (message) => {
    if (typeof message === "string")
      win.webContents.send("island:drop-status", { error: message.slice(0, 280) });
  });
  bind("island:drop-files", async (destination, paths) => {
    if (!enabled || !expanded || !validId(destination?.space) ||
      !Array.isArray(paths) || paths.length < 1 || paths.length > 8 ||
      !paths.every((file) => typeof file === "string" && path.isAbsolute(file)))
      throw Error("请选择接收位置，再拖入本地文件");
    const token = readFileSync(path.join(defaults.data, defaults.islandDropKeyFile), "utf8");
    const response = await fetch(origin + "/api/island/drop", {
      method: "POST",
      headers: { "content-type": "application/json", "x-daily-island-drop": token },
      body: JSON.stringify({ space: destination.space, loop: destination.loop, card: destination.card, paths }),
      signal: AbortSignal.timeout(10_000),
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error);
    win.webContents.send("island:drop-status", { count: result.docIds.length });
  }, { invoke: true });
  const displayEvents = ["display-added", "display-removed", "display-metrics-changed"];
  for (const event of displayEvents) screen.on(event, place);
  win.on("closed", () => {
    clearInterval(pointerTimer);
    for (const event of displayEvents) screen.off(event, place);
    for (const { channel, invoke, listener } of channels) {
      if (invoke) ipcMain.removeHandler(channel);
      else ipcMain.removeListener(channel, listener);
    }
  });
  main.on("closed", () => {
    if (!win.isDestroyed()) win.destroy();
  });
  return {
    hasInputFocus: () => wantsInput,
    async start() {
      place();
      await win.loadURL(url);
      ready = true;
      updateVisibility();
    },
  };
}

async function open() {
  const status = await healthy();
  if (status === "older")
    throw new Error(
      "本地端口上运行着其他版本的 Daily。请在当前任务结束后关闭旧宿主，再启动此版本。",
    );
  if (status !== "ready") {
    const proc = spawn(process.execPath, [path.join(__dirname, "host.mjs")], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    });
    proc.unref();
    for (let n = 0; n < 50 && (await healthy()) !== "ready"; n++)
      await new Promise((r) => setTimeout(r, 120));
    if ((await healthy()) !== "ready")
      throw new Error("本地宿主启动失败，请检查端口和数据目录。");
  }
  const win = new BrowserWindow({
    width: 1440,
    height: 910,
    minWidth: 700,
    minHeight: 530,
    title: productName,
    ...(process.platform === "win32" && app.isPackaged ? { icon: path.join(__dirname, "daily.ico") } : {}),
    ...(process.platform === "darwin" && {
      titleBarStyle: "hiddenInset",
      trafficLightPosition: { x: 14, y: 14 },
    }),
    ...(process.platform === "win32"
      ? {
          titleBarStyle: "hidden",
          titleBarOverlay: {
            color: "#f3f3f5",
            symbolColor: "#38393e",
            height: 32,
          },
        }
      : {}),
    backgroundColor: "#f3f3f5",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, "review-preload.cjs"),
    },
  });
  win.removeMenu();
  require("./web-pane.cjs").installWebPane(win, origin, ipcMain);
  require("./running-preview-desktop.cjs").installRunningPreview(win, origin, ipcMain);
  if (process.platform === "win32") {
    const { createWinReview } = await import("./win-review.mjs");
    const review = createWinReview(path.join(defaults.data, "manual-reviews"), {
      async readDoc(space, id, scope) {
        const res = await fetch(origin + "/api/state"),
          state = await res.json();
        const d = state.spaces
          ?.find((s) => s.id === space)
          ?.docs.find((d) => d.id === id);
        if (scope) {
          const room = state.spaces?.find(s => s.id === space)?.channels.find(r => r.id === scope.channel);
          if (!room || state.actorRole !== "owner" || d?.privateOwner || !d?.body?.trim() || d.deletedAt ||
              (scope.reply && !room.messages.some(m => m.id === scope.reply && !m.withdrawn && !m.deleted)))
            throw Error("对话或原文权限已变化");
        }
        if (!res.ok || !d || d.task || d.blob)
          throw Error("仅支持当前空间中可编辑的文本资料");
        return d;
      },
      async saveDoc(space, id, params) {
        const res = await fetch(origin + "/api/command", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            op: "doc.edit",
            requestId: require("node:crypto").randomUUID(),
            params: { space, id, ...params },
          }),
        });
        if (!res.ok) throw Error((await res.json()).error);
      },
    });
    win.webContents.on("did-start-loading", () => review.revokeRead());
    for (const operation of ["open", "preview", "confirm", "grantRead", "revokeRead", "inspectRead"])
      ipcMain.handle("desk-review:" + operation, (event, ...args) => {
        if (!matchesDesktopSender(event, win.webContents, origin + "/"))
          throw Error("系统审稿仅限本机桌面的主工作台");
        return review[operation](...args);
      });
  }
  win.webContents.setWindowOpenHandler(({ url, frameName }) => {
    const target = new URL(url);
    if (
      frameName === "deskBrowser" &&
      target.protocol === "https:" &&
      !target.username &&
      !target.password
    ) {
      shell.openExternal(target.href).catch(() => {});
      return { action: "deny" };
    }
    if (
      target.origin === origin &&
      (target.pathname === "/api/publication-copy" ||
        /^\/(?:p\/[a-z0-9-]+|pv\/[a-z0-9-]+\/[1-9][0-9]*)\/?$/.test(target.pathname))
    )
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          webPreferences: {
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
          },
        },
      };
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault();
  });
  const toggleKey = process.platform === "darwin" ? "Control+Shift+D" : "Control+Alt+D";
  const captureKey = "Control+Alt+Shift+D";
  let capturing = false;
  const trustedWorkbench = () => !win.isDestroyed() && win.webContents.getURL().split("#")[0] === origin + "/";
  const captureRegistered = globalShortcut.register(captureKey, async () => {
    if (capturing || !trustedWorkbench()) return;
    capturing = true;
    try {
      const target = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      const width = Math.round(target.size.width * target.scaleFactor);
      const height = Math.round(target.size.height * target.scaleFactor);
      const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width, height } });
      const source = sources.find((s) => s.display_id === String(target.id)) || (sources.length === 1 && sources[0]);
      if (!source || source.thumbnail.isEmpty()) throw Error("无法读取当前显示器，请检查系统的屏幕录制权限");
      if (!trustedWorkbench()) return;
      const image = source.thumbnail.toPNG();
      if (image.length > 32 * 1024 * 1024) throw Error("屏幕图像过大，请降低显示分辨率后重试");
      if (win.isMinimized()) win.restore();
      win.show(); win.focus();
      win.webContents.send("daily:screen-frame", image);
    } catch (error) {
      if (trustedWorkbench()) dialog.showMessageBox(win, { type: "warning", title: "现场截图", message: error.message });
    } finally { capturing = false; }
  });
  const toggleRegistered = globalShortcut.register(toggleKey, () => {
    if (win.isDestroyed()) return;
    if (win.isVisible() && win.isFocused()) win.hide();
    else showMain(win);
  });
  const { desktopTranscription } = await import("./local-asr.mjs");
  const configure = desktopTranscription(defaults.data, async kind => {
    const result = await dialog.showOpenDialog(win, kind === "model" ? {
      title: "选择本机 Faster Whisper 模型文件夹", properties: ["openDirectory"],
    } : {
      title: "仅选择你信任的 Python 解释器，自检时会在本机运行", properties: ["openFile"],
      ...(process.platform === "win32" && { filters: [{ name: "Python 解释器", extensions: ["exe"] }] }),
    });
    return result.canceled ? null : result.filePaths[0];
  });
  ipcMain.handle("daily:transcription", async (event, action, value) => {
    if (!matchesDesktopSender(event, win.webContents, origin + "/")) throw Error("请在本机桌面选择模型");
    try { return await configure(action, value); }
    catch (error) { return { error: error.code ? "转写设置无法保存，请检查本地目录权限" : error.message }; }
  });
  ipcMain.handle("daily:window-shortcut", (event) => {
    if (matchesDesktopSender(event, win.webContents, origin + "/"))
      return { key: toggleKey, registered: toggleRegistered, captureKey, captureRegistered };
  });
  registerProviderSettings(ipcMain, win, origin);
  win.once("closed", () => {
    if (toggleRegistered) globalShortcut.unregister(toggleKey);
    if (captureRegistered) globalShortcut.unregister(captureKey);
    ipcMain.removeHandler("daily:window-shortcut");
    ipcMain.removeHandler("daily:transcription");
  });
  const island = ["darwin", "win32"].includes(process.platform) ? createTurnIsland(win) : null;
  if (process.platform === "darwin") {
    win.on("close", (event) => {
      if (quitting) return;
      event.preventDefault();
      win.hide();
    });
    const activate = () => {
      if (!quitting && !island.hasInputFocus()) showMain(win);
    };
    app.on("activate", activate);
    win.once("closed", () => app.off("activate", activate));
  }
  await win.loadURL(origin);
  if (island) await island.start();
}
app.setName(productName);
app.on("before-quit", () => { quitting = true; });
app
  .whenReady()
  .then(open)
  .catch((e) => {
    dialog.showErrorBox(productName, e.message);
    app.quit();
  });
app.on("window-all-closed", () => app.quit());
