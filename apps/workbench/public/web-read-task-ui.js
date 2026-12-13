function control(label, run, primary = false) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = primary ? "btn primary" : "btn";
  button.textContent = label;
  button.onclick = run;
  return button;
}

export function webReadTaskUI({ browse, getContext, getTabs, changed, notice, deliver }) {
  let current;
  const invoke = (action, data = {}) => browse("readTask", { action, ...data });
  const live = view => current === view && getContext()?.key === view.context.key;

  function close(action = "revoke", restore = true) {
    const view = current;
    if (!view) return;
    current = undefined;
    view.dialog.remove();
    if (action && view.offer?.id) void invoke(action, { id: view.offer.id }).catch(() => {});
    if (action || restore) changed();
    if (restore && view.trigger.isConnected) view.trigger.focus({ preventScroll: true });
  }
  function check() {
    if (current && !live(current)) close();
  }
  function fail(view, error) {
    if (!live(view)) return;
    view.pending = false;
    const detail = String(error?.message || "").split("Error: ").at(-1);
    const safe = /^(?:网页|授权|可见文字|请先|检测到登录|这个|当前|只允许|请选择)/.test(detail);
    view.status.textContent = safe ? detail : "网页读取未完成，请核对页面后重试。";
  }
  function status(snapshot) {
    const view = current;
    if (!view?.offer || snapshot?.id !== view.offer.id || !live(view)) return;
    if (["expired", "revoked", "handoff"].includes(snapshot.state)) {
      close(null);
      notice(snapshot.reason || "已将网页操作交还本人。");
    }
  }
  function busyButtons(view, paused = false) {
    view.actions.replaceChildren(
      control(paused ? "继续读取" : "暂停", () => paused ? void run(view, "resume") : void pause(view)),
      control("停止", () => { close("stop"); notice("已停止网页读取。"); }),
      control("撤销授权", () => { close("revoke"); notice("已撤销本次网页读取授权。"); }),
      control("交还本人", () => { close("handoff"); notice("请本人在网页中操作，之后重新申请读取。"); }),
    );
  }
  async function pause(view) {
    view.attempt++;
    try {
      await invoke("pause", { id: view.offer.id });
      if (live(view)) {
        view.pending = false;
        view.status.textContent = "读取已暂停。";
        busyButtons(view, true);
      }
    } catch (error) { fail(view, error); }
  }
  async function run(view, action) {
    if (!live(view) || view.pending) return;
    view.pending = true;
    const attempt = ++view.attempt;
    try {
      await invoke(action, { id: view.offer.id });
      if (!live(view) || attempt !== view.attempt) return;
      view.status.textContent = "正在读取两页可见文字…";
      busyButtons(view);
      const result = await invoke("run", { id: view.offer.id });
      if (!live(view) || attempt !== view.attempt) return;
      if (result?.threadId !== view.context.threadId || !Array.isArray(result.sources) || result.sources.length !== 2 ||
          result.sources.some(source => source.kind !== "selection" || typeof source.text !== "string" ||
            !source.text || source.text.length > 4000)) throw Error("网页读取结果与原话题不匹配。");
      close(null, false);
      deliver(result);
    } catch (error) {
      if (live(view) && attempt === view.attempt && view.pending) {
        fail(view, error);
        view.actions.replaceChildren(control("关闭", () => close()));
      }
    }
  }

  function open(trigger) {
    if (current) return;
    const context = getContext();
    const { tabs, activeId } = getTabs();
    if (!context?.threadId) return notice("请先在对话或话题中打开浏览器。");
    const main = tabs.find(tab => tab.id === activeId && !tab.loading && !tab.error && tab.url);
    const others = tabs.filter(tab => tab.id !== activeId && !tab.loading && !tab.error && tab.url);
    if (!main || !others.length) return notice("请先打开两张可分享的 HTTPS 网页。");
    const dialog = document.createElement("dialog");
    dialog.className = "web-read-task-dialog";
    dialog.setAttribute("aria-labelledby", "webTaskTitle");
    const heading = document.createElement("h2");
    heading.id = "webTaskTitle";
    heading.textContent = "批准网页读取";
    const scope = document.createElement("p");
    scope.textContent = "Windows · 只读两页的可见文字 · 一次授权，有效期 60 秒";
    const destination = document.createElement("p");
    destination.textContent = context.label ? "读取后回到原处核对草稿 · " + context.label : "读取后到原话题核对草稿";
    const choices = document.createElement("label"), second = document.createElement("select");
    choices.append("第二张网页");
    for (const tab of others) second.add(new Option(tab.title || tab.url, tab.id));
    choices.append(second);
    const targets = document.createElement("ul");
    const updateTargets = list => targets.replaceChildren(...list.map(target => {
      const item = document.createElement("li");
      item.textContent = (target.title || "网页") + " · " + target.url;
      item.style.overflowWrap = "anywhere";
      return item;
    }));
    const refresh = () => updateTargets([main, others.find(tab => tab.id === second.value)]);
    second.onchange = refresh;
    refresh();
    const status = document.createElement("p"), actions = document.createElement("footer");
    actions.className = "actions";
    status.setAttribute("role", "status");
    dialog.append(heading, scope, destination, choices, targets, status, actions);
    document.body.append(dialog);
    const view = { dialog, context, trigger, actions, status, attempt: 0, pending: false };
    current = view;
    dialog.oncancel = event => { event.preventDefault(); close(); };
    actions.append(control("取消", () => close()), control("核对授权范围", async () => {
      if (view.pending) return;
      view.pending = true;
      try {
        const offer = await invoke("offer", { tabIds: [main.id, second.value], threadId: context.threadId });
        if (!live(view)) {
          void invoke("revoke", { id: offer.id }).catch(() => {});
          return;
        }
        view.offer = offer;
        view.pending = false;
        second.disabled = true;
        updateTargets(offer.targets);
        status.textContent = "授权到期时间 " + new Date(offer.expiresAt).toLocaleTimeString("zh-CN");
        actions.replaceChildren(control("取消", () => close()),
          control("批准并读取", () => void run(view, "approve"), true));
      } catch (error) { fail(view, error); }
    }, true));
    dialog.showModal();
    changed();
  }
  return { open, check, close, status };
}
