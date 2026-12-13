const { randomUUID } = require("node:crypto");
const { WebContentsView, screen } = require("electron");
const { matchesDesktopSender } = require("./desktop-ipc.cjs");
const { createWebReadTask, viewportText } = require("./web-read-task.cjs");

const maxTabs = 8;
const maxText = 4000;
const maxUrl = 2048;
const maxPngBytes = 2 * 1024 * 1024;
const maxViewportPixels = 12_000_000;
const worldId = 1001;
const secretKey = /^(?:access|refresh|id|auth|oauth|session|security)?token$|^(?:auth|authorization|apikey|privatekey|password|passwd|pwd|secret|clientsecret|session|sessionid|sid|credential|signature|sig|assertion|samlresponse|oauthverifier|xamz\w+|xgoog\w+)$/i;
const secretValue = /(?:\beyJ[\w-]+\.[\w-]+\.[\w-]+\b|\bsk[-_](?:live[-_])?[\w-]{12,}\b)/i;
const inlineUrl = /https?:\/\/[^\s"'<>]+/gi;
const inlineSecret = /\b(?:password|passwd|token|api[ -]?key|credential)\s*[:=]\s*\S+|\bbearer\s+[a-z0-9._~+/=-]{8,}/i;

function httpsAddress(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url : null;
  } catch { return null; }
}

function sensitiveParams(params) {
  const keys = new Set();
  for (const [key, value] of params) {
    if (secretValue.test(key) || secretValue.test(value)) return true;
    if (!value) continue;
    const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (secretKey.test(normalized) || (normalized === "code" && value.length >= 20)) return true;
    keys.add(normalized);
  }
  return keys.has("code") && keys.has("state");
}

function isSensitive(url) {
  let fragment = url.hash.slice(1), path = url.pathname;
  try { fragment = decodeURIComponent(fragment); } catch {}
  try { path = decodeURIComponent(path); } catch {}
  const params = new URLSearchParams(fragment.includes("?") ? fragment.split("?").at(-1) : fragment);
  return sensitiveParams(url.searchParams) || sensitiveParams(params) || secretValue.test(path) ||
    secretValue.test(fragment);
}

function privateAddress(value) {
  const address = httpsAddress(value);
  return Boolean(address && isSensitive(address));
}

function peerPage(value, title = "") {
  const address = httpsAddress(value);
  if (!address) return { url: "", title: "", shareable: false };
  const secret = isSensitive(address);
  const short = address.href.length <= maxUrl;
  const text = title.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, " ").trim();
  const unsafeTitle = secretValue.test(text) || inlineSecret.test(text) ||
    [...text.matchAll(inlineUrl)].some(([value]) => {
      const url = httpsAddress(value);
      return !url || isSensitive(url);
    });
  // A private/signed route is not a reproducible source. State can display its
  // origin, and capture can tell the user to obtain a shareable URL.
  return {
    url: secret ? (address.origin.length <= maxUrl ? address.origin : "") : short ? address.href : "",
    title: !secret && !unsafeTitle && text.length <= 240 && text ? text :
      address.hostname.length <= 240 ? address.hostname : "网页",
    shareable: !secret && short,
  };
}

function navigationDetails(event, details, inPlace, main) {
  if (typeof details === "string") return { url: details, isSameDocument: inPlace, isMainFrame: main };
  return details || event;
}

exports.installWebPane = function(win, origin, ipc) {
  const tabs = new Map();
  const host = win.webContents;
  const channel = "daily:web-pane";
  let activeId = "", activeRevision = 0, layoutRevision = 0, bounds = null;

  const active = () => tabs.get(activeId);
  const present = tab => tabs.get(tab.id) === tab && !tab.page.isDestroyed();
  const loading = tab => tab.loading || tab.page.isLoadingMainFrame();
  const readTask = createWebReadTask({
    select(ids) {
      if (!ids.includes(activeId)) throw Error("请在选中的网页标签上申请读取。");
      return ids.map(id => {
        const tab = tabs.get(id);
        const page = tab && present(tab) && !loading(tab) && !tab.error && tab.viewport &&
          peerPage(tab.page.getURL(), tab.privateDocument ? "" : tab.page.getTitle());
        if (!page?.shareable || tab.privateDocument) throw Error("请先打开两页可分享的非登录网页。");
        return { id, tab, url: page.url, title: page.title, navigation: tab.navigation, viewport: tab.viewport };
      });
    },
    validate(targets) {
      if (!targets.some(row => row.id === activeId) || targets.some(row => !present(row.tab) || loading(row.tab) ||
          row.tab.error || row.tab.navigation !== row.navigation || row.tab.viewport !== row.viewport ||
          row.tab.page.getURL() !== row.url)) throw Error("网页已变化。");
    },
    async collect(target) {
      const result = await target.tab.page.executeJavaScriptInIsolatedWorld(worldId,
        [{ code: "(" + viewportText.toString() + ")()" }], false);
      if (result?.text && (secretValue.test(result.text) || inlineSecret.test(result.text) ||
          [...result.text.matchAll(inlineUrl)].some(([value]) => {
            const url = URL.parse(value);
            return url && (url.username || url.password || isSensitive(url));
          }))) return { private: true };
      return result;
    },
    changed: publish,
  });

  function info(tab) {
    const busy = loading(tab);
    const { title, url } = peerPage(tab.pendingUrl || tab.page.getURL() || tab.requestedUrl,
      busy || tab.error || tab.privateDocument ? "" : tab.page.getTitle());
    return { id: tab.id, title, url, loading: busy, error: tab.error };
  }
  function publish() {
    if (host.isDestroyed()) return;
    const tab = active();
    const selected = tab && present(tab) ? info(tab) : { url: "", loading: false, error: false };
    host.send(channel, {
      tabs: [...tabs.values()].filter(present).map(info),
      readTask: readTask.snapshot(),
      activeId, url: selected.url, loading: selected.loading, error: selected.error,
      back: tab && present(tab) ? tab.page.navigationHistory.canGoBack() : false,
      forward: tab && present(tab) ? tab.page.navigationHistory.canGoForward() : false,
    });
  }
  function applyLayout(tab) {
    if (!tab || !present(tab)) return;
    const visible = Boolean(bounds && tab.id === activeId);
    if (visible) {
      tab.view.setBounds(bounds);
      const viewport = bounds.width + "x" + bounds.height;
      if (tab.viewport && tab.viewport !== viewport) readTask.invalidate("网页视口大小已经变化。");
      tab.viewport = viewport;
    }
    tab.view.setVisible(visible);
  }
  function activate(id) {
    if (activeId !== id) {
      const old = active();
      activeId = id;
      activeRevision++;
      readTask.invalidate();
      applyLayout(old);
      applyLayout(active());
    }
  }
  function retire(tab) {
    tabs.delete(tab.id);
    win.contentView.removeChildView(tab.view);
    if (!tab.page.isDestroyed()) tab.page.close({ waitForBeforeUnload: false });
    // Each tab owns a memory-only partition. It is never reused after close.
    void Promise.allSettled([tab.session.clearStorageData(), tab.session.clearCache()]);
  }
  function closeAll() {
    activeId = "";
    activeRevision++;
    bounds = null;
    layoutRevision++;
    readTask.invalidate();
    for (const tab of tabs.values()) retire(tab);
    publish();
  }
  function closeTab(id) {
    const ids = [...tabs.keys()];
    const tab = tabs.get(id);
    if (!tab) return;
    if (activeId === id) activate(ids[ids.indexOf(id) + 1] || ids[ids.indexOf(id) - 1] || "");
    if (readTask.snapshot()?.targets.some(row => row.id === id)) readTask.invalidate();
    retire(tab);
    publish();
  }
  function fits(rect, [width, height]) {
    return rect.x >= 0 && rect.y >= 58 && rect.width >= 80 && rect.height >= 48 &&
      rect.x + rect.width <= width + 2 && rect.y + rect.height <= height + 2;
  }
  function relayout(rect) {
    let next = null;
    if (rect && ["x", "y", "width", "height"].every(key => Number.isFinite(rect[key]))) {
      const scale = host.getZoomFactor();
      const [x, y, width, height] = ["x", "y", "width", "height"].map(key => Math.round(rect[key] * scale));
      const proposed = { x, y, width, height };
      if (fits(proposed, win.getContentSize())) next = proposed;
    }
    if (next && bounds && ["x", "y", "width", "height"].every(key => next[key] === bounds[key])) return;
    if (!next && !bounds) return;
    bounds = next;
    layoutRevision++;
    applyLayout(active());
  }
  function screenshotRect() {
    if (!bounds || !win.isVisible() || win.isMinimized()) return null;
    const size = win.getContentSize();
    if (!fits(bounds, size)) return null;
    return { x: 0, y: 0, width: Math.min(bounds.width, size[0] - bounds.x),
      height: Math.min(bounds.height, size[1] - bounds.y) };
  }

  function navigated(tab) {
    tab.navigation++;
    if (readTask.snapshot()?.targets.some(row => row.id === tab.id)) readTask.invalidate();
  }
  function create() {
    if (tabs.size >= maxTabs) throw Error("已打开 8 个网页标签，请先关闭一个。");
    const id = randomUUID();
    const view = new WebContentsView({ webPreferences: {
      partition: "daily-web-" + id,
      sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
      navigateOnDragDrop: false, disableHtmlFullscreenWindowResize: true,
    } });
    const page = view.webContents, session = page.session;
    const tab = { id, view, page, session, navigation: 0, opening: 0, openingSequence: 0,
      loading: false, error: false, pendingUrl: "", requestedUrl: "", privateDocument: false };
    tabs.set(id, tab);
    session.setPermissionRequestHandler((_contents, _permission, done) => done(false));
    session.setPermissionCheckHandler(() => false);
    session.on("will-download", event => event.preventDefault());
    session.webRequest.onBeforeRequest((request, done) => done({ cancel: !httpsAddress(request.url) }));
    page.setWindowOpenHandler(() => ({ action: "deny" }));
    const rejectUnsafe = (event, value) => {
      const url = typeof value === "string" ? value : value?.url || event.url;
      if (!httpsAddress(url)) event.preventDefault();
    };
    for (const event of ["will-navigate", "will-frame-navigate"]) page.on(event, rejectUnsafe);
    page.on("will-redirect", (event, details, inPlace, main) => {
      const data = navigationDetails(event, details, inPlace, main);
      if (httpsAddress(data.url)) return;
      event.preventDefault();
      if (data.isMainFrame && present(tab)) {
        navigated(tab);
        tab.error = true;
        publish();
      }
    });

    page.on("did-start-navigation", (event, details, inPlace, main) => {
      const data = navigationDetails(event, details, inPlace, main);
      if (!present(tab)) return;
      navigated(tab);
      if (!data.isMainFrame) return;
      if (!data.isSameDocument) {
        tab.pendingUrl = data.url || "";
        if (httpsAddress(data.url)) tab.requestedUrl = data.url;
        tab.privateDocument = privateAddress(data.url);
        tab.loading = true;
        tab.error = false;
      }
      publish();
    });
    page.on("did-redirect-navigation", (event, details, inPlace, main) => {
      const data = navigationDetails(event, details, inPlace, main);
      if (!present(tab)) return;
      navigated(tab);
      if (!data.isMainFrame) return;
      tab.pendingUrl = data.url || "";
      tab.privateDocument ||= privateAddress(data.url);
      publish();
    });
    page.on("did-frame-navigate", () => { navigated(tab); });
    page.on("did-navigate", () => {
      navigated(tab);
      tab.pendingUrl = "";
      publish();
    });
    page.on("did-navigate-in-page", (event, details, main) => {
      const data = navigationDetails(event, details, true, main);
      if (!present(tab)) return;
      navigated(tab);
      if (!data.isMainFrame) return;
      tab.pendingUrl = "";
      tab.privateDocument ||= privateAddress(data.url);
      tab.loading = false;
      publish();
    });
    page.on("did-start-loading", publish);
    page.on("did-stop-loading", () => {
      if (!tab.opening) tab.loading = false;
      tab.pendingUrl = "";
      publish();
    });
    page.on("page-title-updated", publish);
    page.on("did-fail-load", (_event, code, _description, url, main) => {
      if (!present(tab) || !main || code === -3) return;
      if (tab.opening && tab.pendingUrl && url !== tab.pendingUrl) return;
      navigated(tab);
      tab.loading = false;
      tab.error = true;
      tab.pendingUrl = "";
      publish();
    });
    page.on("render-process-gone", () => {
      navigated(tab);
      tab.opening = 0;
      tab.loading = false;
      tab.error = true;
      tab.pendingUrl = "";
      publish();
    });
    page.once("destroyed", () => closeTab(id));
    view.setVisible(false);
    win.contentView.addChildView(view);
    return tab;
  }

  function open(tab, url) {
    navigated(tab);
    const token = ++tab.openingSequence;
    tab.opening = token;
    tab.loading = true;
    tab.error = false;
    tab.requestedUrl = url;
    tab.pendingUrl = url;
    publish();
    void tab.page.loadURL(url).catch(error => {
      if (present(tab) && tab.opening === token && error.code !== "ERR_ABORTED") tab.error = true;
    }).finally(() => {
      if (!present(tab) || tab.opening !== token) return;
      tab.opening = 0;
      tab.loading = false;
      tab.pendingUrl = "";
      publish();
    });
  }

  function historyAction(tab, action) {
    const { page } = tab;
    const history = page.navigationHistory;
    if (action === "back" && !history.canGoBack()) return;
    if (action === "forward" && !history.canGoForward()) return;
    if (action === "reload" && tab.error && tab.requestedUrl) return open(tab, tab.requestedUrl);
    navigated(tab);
    tab.loading = true;
    tab.error = false;
    publish();
    if (action === "back") history.goBack();
    if (action === "forward") history.goForward();
    if (action === "reload") page.reload();
  }

  async function capture(data) {
    if (!data || !["selection", "link", "screenshot"].includes(data.kind))
      throw Error("请选择选段、链接或截图。");
    const tab = active();
    if (!tab || data.id !== tab.id || !present(tab)) throw Error("只能取材当前网页标签。");
    if (loading(tab) || tab.error) throw Error("请等当前网页加载完成后再取材。");
    const { kind } = data;
    const page = tab.page, url = page.getURL(), metadata = peerPage(url, tab.privateDocument ? "" : page.getTitle());
    if (!metadata.shareable) throw Error("当前网址包含私人授权信息或过长，请先打开可分享的网址。");
    const selected = activeRevision, revision = tab.navigation, layout = layoutRevision;
    const changed = () => !present(tab) || activeId !== tab.id || activeRevision !== selected ||
      tab.navigation !== revision || loading(tab) || tab.error || page.getURL() !== url ||
      (kind === "screenshot" && layoutRevision !== layout);
    const result = { kind, title: metadata.title, url: metadata.url, text: "", capturedAt: new Date().toISOString() };
    async function readWhenCurrent(operation) {
      let value;
      try { value = await operation(); }
      catch {
        if (changed()) throw Error("网页已切换或导航，请重新取材。");
        throw Error("未能读取当前网页，请重试。");
      }
      if (changed()) throw Error("网页已切换或导航，请重新取材。");
      return value;
    }
    if (kind === "selection") {
      const selectedText = await readWhenCurrent(() => page.executeJavaScriptInIsolatedWorld(worldId, [{ code: `(() => {
          const selection = window.getSelection();
          const text = selection && !selection.isCollapsed ? selection.toString().trim() : "";
          return text.length > ${maxText} ? { tooLong: true } : { text };
      })()` }], false));
      if (selectedText.tooLong) throw Error("选段超过 4000 字，请缩小选区后重试。");
      if (!selectedText.text) throw Error("请先在当前网页选一段文字。");
      result.text = selectedText.text;
    } else if (kind === "screenshot") {
      const rect = screenshotRect();
      if (!rect) throw Error("请先显示当前网页再截图。");
      const scale = screen.getDisplayMatching(win.getBounds()).scaleFactor;
      if (Math.ceil(rect.width * scale) * Math.ceil(rect.height * scale) > maxViewportPixels)
        throw Error("可见网页范围过大，请缩小窗口后重试。");
      const image = await readWhenCurrent(() => page.capturePage(rect, { stayHidden: true }));
      const next = screenshotRect();
      if (!next || next.width !== rect.width || next.height !== rect.height ||
          screen.getDisplayMatching(win.getBounds()).scaleFactor !== scale)
        throw Error("网页可见范围已改变，请重新取材。");
      const size = image.getSize();
      if (image.isEmpty()) throw Error("未取得可见网页画面。");
      if (size.width * size.height > maxViewportPixels) throw Error("可见网页范围过大，请缩小窗口后重试。");
      const png = image.toPNG();
      if (png.length > maxPngBytes) throw Error("截图超过 2 MiB，请缩小窗口后重试。");
      if (png.readUInt32BE(16) * png.readUInt32BE(20) > maxViewportPixels)
        throw Error("可见网页范围过大，请缩小窗口后重试。");
      result.dataUrl = "data:image/png;base64," + png.toString("base64");
    }
    return result;
  }

  ipc.handle(channel, (event, action, data) => {
    if (!matchesDesktopSender(event, host, origin + "/")) throw Error("只允许主工作台操作网页。");
    switch (action) {
      case "close": return closeAll();
      case "layout": return relayout(data);
      case "open": {
        const raw = typeof data === "string" ? data : data?.url;
        const url = httpsAddress(raw);
        if (!url || url.href.length > maxUrl) throw Error("请输入长度合适且不含账号密码的 HTTPS 网址。");
        const tab = (data?.newTab === true ? null : active()) || create();
        activate(tab.id);
        return open(tab, url.href);
      }
      case "switch":
        if (!tabs.has(data)) throw Error("网页标签已关闭。");
        activate(data);
        return publish();
      case "closeTab": return closeTab(data);
      case "capture": return capture(data);
      case "readTask": return readTask.command(data);
      case "back":
      case "forward":
      case "reload":
        if (active()) return historyAction(active(), action);
        return;
    }
  });
  host.on("did-start-navigation", (event, details, inPlace, main) => {
    const data = navigationDetails(event, details, inPlace, main);
    if (data.isMainFrame && !data.isSameDocument) closeAll();
  });
  win.once("close", closeAll);
  win.once("closed", () => ipc.removeHandler(channel));
};
