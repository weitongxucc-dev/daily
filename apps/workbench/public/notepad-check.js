// One Windows review grant belongs to a single composer and version.
export function notepadCheck({ active, available, space, toast }) {
  const bridge = window.miraDeskReview;
  let pending;
  function stop() {
    const old = pending;
    if (!old) return;
    pending = undefined;
    clearTimeout(old.timer);
    old.panel.remove();
    if (old.started) bridge.revokeRead(old.token).catch(() => {});
  }
  function valid(job) {
    return pending === job && active()?.key === job.scope.key && available().some(doc =>
      doc.id === job.id && (doc.revision || 1) === job.revision);
  }
  function mount() {
    if (!pending) return;
    if (!valid(pending)) return stop();
    const form = document.getElementById(pending.scope.input)?.form;
    if (!form) return stop();
    if (!pending.panel.isConnected) form.prepend(pending.panel);
  }
  function start() {
    stop();
    const scope = active(), documents = available();
    if (!bridge || !scope || !documents.length) return toast("请先在资料库新建可编辑的文本资料。");
    const panel = document.createElement("section");
    panel.className = "web-source-review desktop-check";
    panel.setAttribute("aria-label", "记事本核对");
    const job = pending = { scope, panel };
    const add = (tag, body) => {
      const el = document.createElement(tag);
      el.textContent = body;
      panel.append(el);
      return el;
    };
    add("h3", "Windows 记事本 · 核对字数");
    const select = add("select", "");
    select.setAttribute("aria-label", "核对哪份文本");
    for (const d of documents) select.add(new Option(d.title + " · v" + (d.revision || 1), d.id));
    select.onchange = () => {
      job.id = select.value;
      job.revision = documents.find(d => d.id === job.id).revision || 1;
    };
    select.onchange();
    const status = add("p", "在记事本打开独立副本。2 分钟内可核对一次已保存的字数，不改原稿、不回传正文。");
    status.setAttribute("role", "status");
    const footer = add("footer", "");
    const cancel = document.createElement("button"), run = document.createElement("button");
    cancel.type = run.type = "button";
    cancel.className = "btn";
    run.className = "btn primary";
    cancel.textContent = "取消";
    run.textContent = "授权并打开";
    cancel.onclick = stop;
    footer.append(cancel, run);
    run.onclick = async () => {
      if (!valid(job)) return stop();
      run.disabled = true;
      try {
        if (job.summary) {
          const field = document.getElementById(scope.input);
          if (!field || field.disabled) return stop();
          field.value += (field.value ? "\n" : "") + job.summary;
          field.dispatchEvent(new Event("input", { bubbles: true }));
          stop();
          field.focus();
          return;
        }
        if (!job.token) {
          select.disabled = true;
          job.started = true;
          cancel.textContent = "停止并撤权";
          const grant = await bridge.grantRead(space(), job.id, scope.channel, scope.reply || "");
          if (!valid(job)) return bridge.revokeRead(grant.token);
          job.token = grant.token;
          job.timer = setTimeout(() => {
            if (pending === job) { stop(); toast("记事本授权已过期"); }
          }, Math.max(0, grant.until - Date.now()));
          status.textContent = "请在记事本保存副本后核对。授权至 " + new Date(grant.until).toLocaleTimeString("zh-CN");
          run.textContent = "核对已保存副本";
        } else {
          const result = await bridge.inspectRead(job.token);
          if (!valid(job)) return;
          clearTimeout(job.timer);
          job.started = false;
          const title = documents.find(d => d.id === job.id).title;
          job.summary = "记事本核对《" + title + "》v" + result.base + " · " +
            new Date(result.at).toLocaleString("zh-CN") + " · 原稿 " + result.original + " 字，副本 " + result.saved +
            " 字（不计空白），" + (result.changed ? "内容有变化" : "与原稿一致") + "。";
          status.textContent = job.summary;
          run.textContent = "加入回复草稿";
          cancel.textContent = "放弃结果";
        }
      } catch {
        if (pending === job) { stop(); toast("未能核对。请检查原稿是否变化、授权是否过期。"); }
      } finally { run.disabled = false; }
    };
    mount();
  }
  window.addEventListener("pagehide", stop);
  return { mount, stop, start };
}
