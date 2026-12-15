import { webReadTaskUI } from "./web-read-task-ui.js";

const blockers = 'dialog[open],[role="dialog"],#messageMenu:not([hidden]),#readerDock:not([hidden]),#dailyTrace,[data-web-review]';

export function webAddress(value, shorthand = false) {
  if (typeof value !== "string" || !value.trim()) return null;
  const raw = value.trim();
  try {
    const url = new URL(shorthand && !/^[a-z][a-z\d+.-]*:/i.test(raw) ? "https://" + raw : raw);
    return url.protocol === "https:" && !url.username && !url.password ? url : null;
  } catch { return null; }
}

function captureSource(payload, kind) {
  const url = webAddress(payload?.url);
  const text = typeof payload?.text === "string" ? payload.text.slice(0, 4000) : "";
  const when = Date.parse(payload?.capturedAt);
  if (payload?.kind !== kind || !url || !Number.isFinite(when) || (kind === "selection" && !text.trim())) return null;
  return { kind, url: url.href, title: typeof payload.title === "string" ? payload.title.slice(0, 240) : "",
    text, capturedAt: new Date(when).toISOString() };
}

function pngBlob(value) {
  const prefix = "data:image/png;base64,";
  if (typeof value !== "string" || !value.startsWith(prefix) || value.length > 3_000_000) return null;
  try {
    const bytes = Uint8Array.from(atob(value.slice(prefix.length)), char => char.charCodeAt(0));
    if (bytes.length < 24 || bytes.slice(0, 8).join(",") !== "137,80,78,71,13,10,26,10") return null;
    return new Blob([bytes], { type: "image/png" });
  } catch { return null; }
}

function installStyles() {
  if (document.getElementById("webSourcePaneStyle")) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.id = "webSourcePaneStyle";
  link.href = new URL("./web-source-pane.css", import.meta.url);
  document.head.append(link);
}

function visible(node) {
  return node && node.getClientRects().length && getComputedStyle(node).visibility !== "hidden";
}

export function createWebSourcePane({ bridge, identity, context, reveal, esc }) {
  const browse = bridge?.browse;
  const empty = () => ({ tabs: [], activeId: "", url: "", loading: false, error: false, back: false, forward: false });
  const root = () => document.getElementById("dailyWebPane");
  const field = () => document.getElementById("browserAddress");
  const slot = () => document.getElementById("webSlot");
  let state = empty(), scope, generation = 0, closed = Promise.resolve(), engaged = false;
  let opening = false, draft, pendingTab = false, notice = "", screenshot, capturing = false, dispatching = false;
  let topic, frame = 0, resizeTarget, lastBounds, contextKey, contextRevision = 0, tabRevision = 0;
  const resize = new ResizeObserver(schedule);
  const readTask = webReadTaskUI({
    browse, getTabs: () => state,
    getContext() {
      const { room, threadId } = topicContext();
      return scope && scope === identity() && room ? { threadId: threadId || "room:" + room, label: topic?.label || context()?.roomName,
        key: JSON.stringify([scope, room, threadId]) } : null;
    },
    changed: () => { fit(); schedule(); },
    notice: setNotice,
    deliver(result) {
      dispatching = true;
      fit();
      try { window.dispatchEvent(new CustomEvent("daily:web-sources", { detail: result.threadId.startsWith("room:") ? { sources: result.sources } : result })); }
      finally { dispatching = false; schedule(); }
    },
  });

  function syncScope() {
    const next = identity();
    if (next === scope) return;
    const destroy = scope && engaged;
    scope = next;
    readTask.close("revoke", false);
    generation++;
    engaged = opening = pendingTab = capturing = dispatching = false;
    discardScreenshot();
    draft = topic = undefined;
    notice = "";
    state = empty();
    if (destroy) {
      lastBounds = undefined;
      closed = closed.then(async () => {
        await browse("layout", null).catch(() => {});
        await browse("close");
      }).catch(() => {});
    }
  }

  function rememberTopic() {
    syncScope();
    const view = context();
    if (view?.thread && view.title) topic = { room: view.room, id: view.thread, label: view.title, showed: false };
  }

  function topicContext() {
    const view = context();
    if (topic) {
      if (!view || view.room !== topic.room || !view.hasRoot(topic.id) ||
          (view.thread && view.thread !== topic.id) || (topic.showed && !view.thread)) topic = undefined;
      else if (view.thread === topic.id) topic.showed = true;
    }
    const key = JSON.stringify([view?.room, topic?.id || view?.thread]);
    if (key !== contextKey) {
      contextKey = key;
      contextRevision++;
    }
    return { room: view?.room, threadId: topic?.id };
  }

  function canShow() {
    return !!(engaged && state.activeId && !state.error && !pendingTab && !screenshot && !dispatching &&
      !document.hidden && ![...document.querySelectorAll(blockers)].some(node => {
        if (!visible(node)) return false;
        // Keep the live source beside a docked review. Cover native content for
        // any modal, or when the narrow layout overlays the two surfaces.
        if (!node.matches(".web-source-review[data-web-review]")) return true;
        const frame = slot()?.getBoundingClientRect(), review = node.getBoundingClientRect();
        return !frame || (review.left < frame.right && review.right > frame.left &&
          review.top < frame.bottom && review.bottom > frame.top);
      }));
  }

  function fit() {
    if (!browse || !engaged) return;
    const node = slot();
    const box = canShow() && visible(node) && node.getBoundingClientRect();
    const bounds = box && box.width >= 80 && box.height >= 48 ? {
      x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height),
    } : null;
    const signature = JSON.stringify(bounds);
    if (signature === lastBounds) return;
    lastBounds = signature;
    void browse("layout", bounds).catch(() => {});
  }

  function schedule() {
    if (engaged && (!canShow() || !visible(slot()))) fit();
    if (!frame) frame = requestAnimationFrame(() => {
      frame = 0;
      paint();
      fit();
    });
  }

  const label = tab => tab.title || webAddress(tab.url)?.hostname || "网页";
  const button = (kind, title, content = title) => '<button type="button" data-web="' + kind + '" aria-label="' +
    esc(title) + '" title="' + esc(title) + '">' + esc(content) + '</button>';

  function tabsHTML() {
    return state.tabs.map(tab => {
      const active = !pendingTab && tab.id === state.activeId;
      const name = label(tab);
      return '<div class="web-tab-wrap" role="presentation" data-current="' + active + '">' +
        '<button type="button" role="tab" data-web-tab="' + esc(tab.id) + '" aria-selected="' + active +
        '" tabindex="' + (active ? "0" : "-1") + '" title="' + esc(name) + '">' +
        (tab.loading ? '<span aria-hidden="true" class="web-tab-loading"></span>' : "") +
        '<span>' + esc(name) + '</span></button><button type="button" class="web-tab-close" data-web-close="' +
        esc(tab.id) + '" aria-label="' + esc("关闭标签 " + name) + '" title="关闭标签">×</button></div>';
    }).join("") + (pendingTab ? '<div class="web-tab-wrap" role="presentation" data-current="true">' +
      '<button type="button" role="tab" aria-selected="true" data-web="pending">新标签页</button>' +
      '<button type="button" class="web-tab-close" data-web="cancel-tab" aria-label="关闭新标签页">×</button></div>' : "");
  }

  function assignText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  function paintScreenshot(host) {
    if (!screenshot) {
      if (host.firstChild) host.replaceChildren();
      return;
    }
    if (host.firstChild) return;
    host.innerHTML = '<section class="web-shot" aria-labelledby="dailyWebShotTitle"><header><div><h3 id="dailyWebShotTitle">截图预览</h3>' +
      '<p>截图保留在本机。需要时可复制到剪贴板。</p></div>' +
      button("copy-shot", "复制截图") + button("cancel-shot", "取消截图", "取消") +
      '</header><canvas aria-label="当前网页截图"></canvas></section>';
    const pin = screenshot;
    const canvas = host.querySelector("canvas");
    canvas.width = pin.image.width;
    canvas.height = pin.image.height;
    canvas.getContext("2d").drawImage(pin.image, 0, 0);
    host.querySelector('[data-web="cancel-shot"]').focus({ preventScroll: true });
  }

  function paint() {
    syncScope();
    topicContext();
    const pane = root();
    if (!pane) {
      discardScreenshot();
      if (resizeTarget) { resize.disconnect(); resizeTarget = null; }
      return;
    }
    const input = field();
    const address = draft ?? (pendingTab ? "" : state.url);
    if (input.value !== address) input.value = address;
    const tabs = pane.querySelector("[role=tablist]");
    if (!browse || !tabs) return;
    const html = tabsHTML();
    if (tabs.webTabs !== html) {
      const from = tabs.contains(document.activeElement) && document.activeElement;
      const marker = from && (from.dataset.webTab ?? from.dataset.webClose ?? from.dataset.web);
      tabs.webTabs = html;
      tabs.innerHTML = html;
      if (marker) ([...tabs.querySelectorAll("button")].find(node =>
        (node.dataset.webTab ?? node.dataset.webClose ?? node.dataset.web) === marker) ||
        tabs.querySelector('[aria-selected="true"]') || pane.querySelector('[data-web="new-tab"]'))?.focus({ preventScroll: true });
    }
    const status = notice || (state.error && !pendingTab ? "网页加载失败，请检查网址后重试。" :
      (opening || (state.loading && !pendingTab) ? "正在打开网页…" : ""));
    assignText(pane.querySelector("#webStatus"), status);
    const destination = pane.querySelector("#webTopic");
    const roomName = context()?.roomName;
    const target = topic?.label || roomName;
    if (destination.hidden !== !target) destination.hidden = !target;
    assignText(destination, target ? (topic ? "取材到话题 · " : "取材到对话 · ") + target : "");
    destination.title = target || "";
    const site = webAddress(state.url)?.hostname;
    const identity = pane.querySelector("#webSite");
    assignText(identity, site ? "外网页面 · " + site : "外网页面");
    const current = Boolean(state.activeId && !pendingTab && !opening);
    for (const control of pane.querySelectorAll("[data-web-nav]")) {
      const kind = control.dataset.web;
      control.disabled = !current || (kind !== "reload" && !state[kind]);
    }
    for (const control of pane.querySelectorAll("[data-web-capture]"))
      control.disabled = !current || state.error || state.loading || capturing || !!screenshot;
    pane.querySelector('[data-web="read-task"]').disabled = !current || state.error || state.loading || capturing || !!screenshot;
    const display = pane.querySelector(".web-content");
    const idle = display.querySelector(".web-empty");
    const hideIdle = !!screenshot || (current && !state.error);
    if (idle.hidden !== hideIdle) idle.hidden = hideIdle;
    assignText(idle, pendingTab || !state.activeId ? "请输入以 https:// 开头的网址。" : state.error ? "当前网页无法显示。" : "");
    const shot = display.querySelector(".web-shot-host");
    if (shot.hidden !== !screenshot) shot.hidden = !screenshot;
    paintScreenshot(shot);
    let native = slot();
    if (state.activeId && !native) {
      native = document.createElement("div");
      native.id = "webSlot";
      display.prepend(native);
    }
    if (!state.activeId && native) { native.remove(); native = null; }
    if (native !== resizeTarget) {
      resize.disconnect();
      resizeTarget = native;
      if (native) resize.observe(native);
    }
  }

  function markup() {
    return '<section id="dailyWebPane" aria-label="右栏浏览器">' +
      (browse ? '<div class="web-tabs"><div role="tablist" aria-label="网页标签"></div>' + button("new-tab", "新建网页标签", "+") +
        '</div><form id="deskBrowserForm" novalidate>' + ["后退", "前进", "重新加载"].map((label, index) =>
          '<button type="button" data-web-nav data-web="' + ["back", "forward", "reload"][index] +
          '" aria-label="' + label + '" title="' + label + '" disabled>' + ["‹", "›", "↻"][index] + '</button>').join("") : '<form id="deskBrowserForm" novalidate>') +
      '<label><span class="web-visually-hidden">网页地址</span><input id="browserAddress" type="text" inputmode="url" spellcheck="false" ' +
      'autocomplete="off" placeholder="https://…" aria-describedby="webStatus"></label>' +
      '<button type="submit" class="web-go">' + (browse ? "打开" : "在系统浏览器打开") + '</button>' +
      (browse ? '<button type="submit" value="system" class="web-external" aria-label="在系统浏览器打开" title="在系统浏览器打开">↗</button>' : "") +
      '</form><p id="webStatus" role="status"></p>' + (browse ?
        '<div class="web-sources"><p id="webSite"></p><p id="webTopic" hidden></p>' +
        '<button type="button" data-web-capture data-web="selection" disabled>引用选段</button>' +
        '<button type="button" data-web-capture data-web="link" disabled>引用链接</button>' +
        '<button type="button" data-web-capture data-web="screenshot" disabled>截屏</button>' +
        '<button type="button" data-web="read-task" disabled>批准读取两页</button></div>' +
        '<div class="web-content"><p class="web-empty">请输入以 https:// 开头的网址。</p><div class="web-shot-host" hidden></div></div>' : "") +
      '</section>';
  }

  function setNotice(value) {
    notice = value;
    const status = root()?.querySelector("#webStatus");
    if (status) assignText(status, value);
  }
  function discardScreenshot() {
    screenshot?.image.close();
    screenshot = undefined;
  }

  async function open(value, newTab) {
    syncScope();
    const url = webAddress(value, true);
    if (!url) { setNotice("请输入不含账号密码的 HTTPS 网址。"); return; }
    const pin = generation;
    if (opening || !scope) return;
    opening = true;
    engaged = true;
    draft = url.href;
    setNotice("");
    discardScreenshot();
    paint();
    try {
      await closed;
      if (pin !== generation) return;
      await browse("open", { url: url.href, newTab: Boolean(newTab) });
    } catch {
      if (pin === generation) setNotice("无法打开网页，请核对网址。");
    } finally {
      if (pin === generation) {
        opening = false;
        paint();
        fit();
      }
    }
  }

  async function navigate(action, id) {
    syncScope();
    const pin = generation;
    discardScreenshot();
    pendingTab = false;
    draft = undefined;
    setNotice("");
    try { await browse(action, id); }
    catch { if (pin === generation) setNotice("网页状态已变化，请重试。"); }
    if (pin === generation) { paint(); fit(); }
  }

  async function capture(kind) {
    syncScope();
    const place = topicContext();
    const pin = generation, navigation = tabRevision, position = contextRevision;
    const id = state.activeId, url = state.url;
    if (!id || capturing || pendingTab || !canShow()) return;
    const valid = () => {
      syncScope();
      topicContext();
      return pin === generation && navigation === tabRevision && position === contextRevision &&
        id === state.activeId && url === state.url && !!root();
    };
    capturing = true;
    setNotice("");
    paint();
    try {
      const result = await browse("capture", { id, kind });
      if (!valid()) return;
      const source = captureSource(result, kind);
      if (!source) throw Error("capture");
      if (kind === "screenshot") {
        const blob = pngBlob(result.dataUrl);
        if (!blob) throw Error("capture");
        const image = await createImageBitmap(blob);
        if (!valid()) { image.close(); return; }
        screenshot = { blob, image };
        fit();
      } else {
        dispatching = true;
        fit();
        try {
          const { threadId } = place;
          window.dispatchEvent(new CustomEvent("daily:web-source", {
            detail: { ...source, ...(threadId && { threadId }) },
          }));
        } finally { dispatching = false; }
      }
    } catch (problem) {
      if (valid()) {
        const reason = String(problem?.message || "");
        if (reason.includes("4000 字")) setNotice("选段超过 4000 字，请缩小选区后重试。");
        else if (reason.includes("私人授权信息")) setNotice("这个网址含私人授权信息，请打开可分享的网址。");
        else if (reason.includes("2 MiB")) setNotice("截图超过 2 MiB，请缩小窗口再试。");
        else setNotice(kind === "selection" ? "请先在网页中选中文字，再引用选段。" : "当前网页无法取材，请重新加载后重试。");
      }
    } finally {
      if (pin === generation) {
        capturing = false;
        paint();
        fit();
      }
    }
  }

  async function copyShot() {
    const shot = screenshot;
    if (!shot) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": shot.blob })]);
      if (screenshot === shot) setNotice("已复制截图。");
    } catch {
      if (screenshot === shot) setNotice("无法写入剪贴板。");
    }
  }

  function blank(on) {
    pendingTab = on;
    draft = undefined;
    discardScreenshot();
    setNotice("");
    paint();
    fit();
    (on ? field() : root()?.querySelector('[aria-selected="true"],[data-web="new-tab"]'))?.focus({ preventScroll: true });
  }

  document.addEventListener("submit", event => {
    if (event.target.id !== "deskBrowserForm") return;
    event.preventDefault();
    const url = webAddress(field().value, true);
    if (!url) { setNotice("请输入不含账号密码的 HTTPS 网址。"); field().focus(); return; }
    if (browse && event.submitter?.value !== "system") {
      void open(url.href, pendingTab || !state.activeId);
      return;
    }
    const link = document.createElement("a");
    link.href = url.href;
    link.rel = "noopener noreferrer";
    link.target = "deskBrowser";
    link.dataset.external = "true";
    link.click();
  });

  document.addEventListener("input", event => {
    if (event.target.id === "browserAddress") {
      draft = event.target.value;
      if (notice) setNotice("");
    }
  });

  if (browse) {
    bridge.onBrowser(next => {
      readTask.status(next?.readTask);
      syncScope();
      if (!engaged || !next || !Array.isArray(next.tabs)) return;
      const changed = state.activeId !== next.activeId;
      if (changed || state.url !== next.url) tabRevision++;
      if (changed || (!pendingTab && (next.url !== state.url || opening) && document.activeElement !== field())) draft = undefined;
      if (opening && next.activeId) {
        pendingTab = false;
        draft = undefined;
      }
      state = next;
      if (changed) { discardScreenshot(); lastBounds = undefined; }
      paint();
      fit();
    });
    document.addEventListener("click", event => {
      const link = event.target.closest('a[target="deskBrowser"]');
      if (link && !link.dataset.external) {
        event.preventDefault();
        rememberTopic();
        reveal();
        void open(link.href, true);
        return;
      }
      const control = event.target.closest("#dailyWebPane button");
      if (!control) return;
      const { web, webTab, webClose } = control.dataset;
      if (webTab) return void navigate("switch", webTab);
      if (webClose) return void navigate("closeTab", webClose);
      if (web === "new-tab" || web === "cancel-tab") return blank(web === "new-tab");
      if (web === "read-task") return readTask.open(control);
      if (web === "cancel-shot") {
        discardScreenshot();
        paint();
        fit();
        root()?.querySelector('[data-web="screenshot"]')?.focus({ preventScroll: true });
      } else if (web === "copy-shot") void copyShot();
      else if (control.hasAttribute("data-web-nav")) void navigate(web);
      else if (control.hasAttribute("data-web-capture")) void capture(web);
    });
    document.addEventListener("keydown", event => {
      const button = event.target.closest('#dailyWebPane [role="tab"]');
      if (button && ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
        const tabs = [...button.closest("[role=tablist]").querySelectorAll('[role="tab"]')];
        const at = tabs.indexOf(button);
        const next = { ArrowLeft: (at + tabs.length - 1) % tabs.length, ArrowRight: (at + 1) % tabs.length,
          Home: 0, End: tabs.length - 1 }[event.key];
        event.preventDefault();
        tabs[next].focus({ preventScroll: true });
        tabs[next].click();
      }
      if (event.key === "Escape" && event.target.closest("#dailyWebPane")) {
        if (screenshot) {
          event.stopPropagation();
          root()?.querySelector('[data-web="cancel-shot"]')?.click();
        } else if (pendingTab) {
          event.stopPropagation();
          blank(false);
        }
      }
    }, true);
    window.addEventListener("daily:web-reopen", event => {
      if (!webAddress(event.detail?.url)) return;
      rememberTopic();
      reveal();
      void open(event.detail.url, true);
    });
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ["hidden", "open", "style", "class", "data-reading", "data-panel", "data-web-review"],
    });
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    document.addEventListener("visibilitychange", schedule);
    window.addEventListener("pagehide", () => { if (engaged) void browse("close").catch(() => {}); });
  }
  installStyles();
  return { markup, rememberTopic, prepare() { syncScope(); topicContext(); readTask.check(); schedule(); } };
}
