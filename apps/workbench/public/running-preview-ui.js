import { userError } from "./user-error.js";
const statuses = {
  available: "运行中 · 本机可访问",
  offline: "服务已关闭或端口不可达",
  changed: "运行版本或入口已变化，请重新登记",
  stopped: "预览授权已停止",
  unavailable: "宿主或原话题已不可达",
  closed: "已关闭预览窗口",
};

export function runningPreviewUI({ bridge, active, modal, command, button, esc, toast, dismiss }) {
  let key, pending, shown, dock;
  function detach() {
    dock?.cleanup();
    dock = undefined;
  }
  function showDock(context, run) {
    detach();
    const scope = bind(context, run.id);
    const element = document.createElement("aside");
    element.id = "runPreviewDock";
    element.setAttribute("aria-label", "本机运行页");
    element.innerHTML = '<header><div><strong>' + esc(run.name) + '</strong><small>本机运行页 · 版本 ' +
      esc(run.version) + ' · 运行中</small></div>' +
      button("带回会话", "runningPreview.observe", run.id, "btn") +
      '<button type="button" aria-label="关闭运行侧栏" data-act="runningPreview.hide">×</button></header>' +
      '<div data-run-slot></div><footer>' + button("运行详情", "runningPreview.status", run.id, "textbtn") +
      button("独立窗口打开", "runningPreview.open", run.id, "textbtn") +
      button("停止预览授权", "runningPreview.stop", run.id, "textbtn") + '</footer>';
    document.body.append(element);
    const content = element.querySelector("[data-run-slot]");
    let frame, last;
    function fit() {
      if (!element.isConnected) return;
      const anchor = document.querySelector("#inspect")?.getBoundingClientRect();
      if (!anchor?.width || !same(context)) { detach(); void bridge.invoke("close"); return; }
      Object.assign(element.style, { top:anchor.top+"px", left:anchor.left+"px",
        width:anchor.width+"px", height:anchor.height+"px" });
      const rect = content.getBoundingClientRect();
      const busy = document.querySelector('dialog[open], [role="dialog"]:not([hidden]), #readerDock:not([hidden]), #dailyTrace, #messageMenu:not([hidden])');
      const bounds = busy ? null : { x:Math.ceil(rect.left), y:Math.ceil(rect.top),
        width:Math.floor(rect.width)-1, height:Math.floor(rect.height)-1 };
      if (last === JSON.stringify(bounds)) return;
      last = JSON.stringify(bounds);
      void bridge.invoke("place", { ...scope, bounds }).catch(() => {});
    }
    const change = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(fit); };
    const resize = new ResizeObserver(change);
    resize.observe(document.querySelector("#inspect"));
    resize.observe(content);
    const observer = new MutationObserver(change);
    observer.observe(document.body, { subtree:true, childList:true, attributes:true, attributeFilter:["open","hidden","class"] });
    window.addEventListener("resize",change);
    dock = { id:run.id, cleanup() {
      observer.disconnect();
      resize.disconnect();
      window.removeEventListener("resize",change);
      cancelAnimationFrame(frame);
      element.remove();
    }};
    change();
  }
  const label = (run, status) => '<p><b>' + esc(run.name) + '</b> · 本机运行页 · 版本 ' + esc(run.version) + '</p>' +
    '<p class="running-preview-address"><code>' + esc(run.url) + '</code></p>' +
    (status ? '<p role="status">' + esc(status) + '</p>' : '');
  const same = context => active()?.key === context.key;
  function contextChanged() {
    const context = active();
    if (key === context?.key) return;
    detach();
    const wasShowing = shown;
    shown = pending = undefined;
    key = context?.key;
    if (wasShowing) dismiss(wasShowing);
    void bridge?.invoke("context", context?.scope).catch(() => {});
  }
  function openModal(title, html, submit, action) {
    modal(title, html, submit, action);
    shown = document.getElementById("modalForm");
  }
  function bind(context, run) {
    if (!same(context)) throw Error("原话题已变化，请重新打开运行服务。");
    return { ...context.scope, ...(run && { id: run }) };
  }
  function confirmation(context, run, expected, actual) {
    pending = { context, run, expected, actual };
    openModal("带回会话 · 确认发送", '<p>回传到 · ' + esc(context.label) + '</p>' + label(run) +
      '<p class="running-preview-description"><b>预期</b><br>' + esc(expected) + '</p>' +
      '<p class="running-preview-description"><b>实测</b><br>' + esc(actual) + '</p>' +
      '<p data-run-shot-status>当前未附截图</p><canvas data-run-shot hidden aria-label="可选运行窗口截图"></canvas><div>' +
      button("附上当前预览截图", "runningPreview.capture", run.id, "textbtn") +
      button("移除截图", "runningPreview.unpin", run.id, "textbtn") + '</div><p data-form-error class="error"></p>',
    async () => {
      const draft = pending;
      if (!draft || draft.run.id !== run.id) throw Error("请重新核对验收观察。");
      await command("observe", { ...bind(context, run.id), expected, actual, screenshot: draft.screenshot });
      pending = undefined;
      toast("已发回原话题并登记运行验收观察。");
    }, "确认发送到原话题");
  }
  async function manage(id) {
    contextChanged();
    const context = active();
    if (!context) return toast("请在宿主电脑打开原话题。");
    const scope = bind(context, id);
    if (id) {
      const run = await command("status", scope);
      if (!same(context)) return;
      const link = run.state === "available" ? '<p>' +
        button("在右栏打开", "runningPreview.dock", id, "btn primary") + " " +
        button("在独立窗口打开", "runningPreview.open", id, "btn") + " " +
        button("带回会话", "runningPreview.observe", id, "btn") + '</p>' : '';
      const details = '<details><summary>端口和运行编号</summary><p class="running-preview-address">' +
        esc([run.port && "端口 " + run.port, "运行编号 " + (run.serviceRun || run.id)]
          .filter(Boolean).join(" · ")) + '</p></details>';
      openModal("管理运行服务", '<p>' + esc(context.label) + '</p>' + label(run, statuses[run.state]) + details + link +
        (run.state !== "stopped" ? '<p>' + button("停止预览授权", "runningPreview.stop", id, "btn") + '</p>' : '') +
        '<p>停止授权会关闭 Daily 预览。停止服务进程请回到启动它的工具。</p><p>' +
        button("查看本话题的运行记录", "runningPreview.list", "", "textbtn") + '</p>');
      return;
    }
    const runs = await command("list", scope);
    if (!same(context)) return;
    openModal("运行服务预览", '<p>' + esc(context.label) + '</p>' +
      '<p>在宿主上打开已授权的本机测试服务。配对设备可回看已发送的验收观察。</p>' +
      (runs.length ? '<ul>' + runs.map(run => '<li>' + label(run, run.stoppedAt ? statuses.stopped : '') +
        button("查看运行 " + esc(run.version), "runningPreview.status", run.id, "textbtn") + '</li>').join("") + '</ul>' : '') +
      '<label>本机服务端口<input name="port" type="number" inputmode="numeric" min="1024" max="65535" required></label>' +
      '<p data-form-error class="error"></p>', async form => {
      const id = await command("register", { ...bind(context), port: Number(form.get("port")) });
      if (same(context)) await manage(id);
    }, "登记并授权预览");
  }

  async function screenshot(id, remove = false) {
    const draft = pending, canvas = document.querySelector("[data-run-shot]");
    if (!draft || draft.run.id !== id || !canvas || !canvas.closest("dialog")?.open) return;
    const status = document.querySelector("[data-run-shot-status]");
    const revision = draft.shotRevision = (draft.shotRevision || 0) + 1;
    draft.screenshot = undefined;
    canvas.hidden = true;
    status.textContent = remove ? "当前未附截图" : "正在截取运行预览…";
    if (remove) return;
    try {
      const data = await bridge.invoke("capture", bind(draft.context, id));
      const png = new Blob([Uint8Array.from(atob(data.split(",")[1]), char => char.charCodeAt(0))], { type: "image/png" });
      const image = await createImageBitmap(png);
      try {
        if (pending !== draft || revision !== draft.shotRevision || !same(draft.context) || !canvas.isConnected) return;
        const ratio = Math.min(1, 440 / image.width);
        canvas.width = Math.round(image.width * ratio);
        canvas.height = Math.round(image.height * ratio);
        canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
        canvas.hidden = false;
        status.textContent = "本次将附上运行预览截图";
        draft.screenshot = data;
      } finally { image.close(); }
    } catch (error) { if (pending === draft && revision === draft.shotRevision) status.textContent = userError(error); }
  }

  async function act(action, id) {
    try {
      if (action === "list") return await manage();
      if (action === "status") return await manage(id);
      if (action === "capture" || action === "unpin") return await screenshot(id, action === "unpin");
      const context = active();
      if (!context) throw Error("请在宿主电脑打开原话题。");
      const scope = bind(context, id);
      if (action === "hide") {
        detach();
        await bridge.invoke("close");
      } else if (action === "dock") {
        const run = await bridge.invoke("dock", scope);
        if (same(context)) { dismiss(); showDock(context, run); }
      } else if (action === "open") {
        detach();
        await bridge.invoke("open", scope);
        if (same(context)) dismiss();
      } else if (action === "stop") {
        await command("stop", scope);
        detach();
        await bridge.invoke("close");
        if (same(context)) await manage(id);
      } else if (action === "observe") {
        const run = await command("status", scope);
        if (!same(context)) return;
        if (run.state !== "available") throw Error(statuses[run.state]);
        openModal("带回会话 · 验收观察", '<p>' + esc(context.label) + '</p>' + label(run) +
          '<label>预期<textarea name="expected" required rows="2" maxlength="2000"></textarea></label>' +
          '<label>实测<textarea name="actual" required rows="3" maxlength="4000"></textarea></label>', form => {
          bind(context, id);
          confirmation(context, run, form.get("expected").trim(), form.get("actual").trim());
        }, "核对回传内容");
      }
    } catch (error) { toast(userError(error)); }
  }

  if (bridge) {
    const style = document.createElement("link");
    style.rel = "stylesheet";
    style.href = new URL("./running-preview.css", import.meta.url);
    document.head.append(style);
    bridge.watch(({ state, id }) => { if (dock?.id === id) detach(); if (state !== "closed") toast(statuses[state] || statuses.unavailable); });
  }
  document.getElementById("dialog")?.addEventListener("close", event => {
    if (!event.currentTarget.open) shown = pending = undefined;
  });
  return { act, contextChanged };
}
