import { userError } from "./user-error.js";
const bridge = window.dailyIsland;
const capsule = document.getElementById("capsule");
const headline = document.getElementById("headline");
const pending = document.getElementById("pending");
const panel = document.getElementById("panel");
const items = document.getElementById("items");
const material = document.getElementById("material");
const destination = document.getElementById("destination");
const dropZone = document.getElementById("drop-zone");
const feedback = document.getElementById("feedback");
const statusNames = {
  write: "待审批 · 本机写入", approval: "待审批 · 企业图谱", question: "等你回复", collect: "待补采集卡",
  handoff: "待本人操作", receipt: "待核对回执",
  running: "推进中", done: "刚完成", failed: "执行异常",
};
let latest, itemSignature, destinationSignature, inFlight, polling, pointerPressed = false;
const handled = new Set();

function node(tag, content, className) {
  const el = document.createElement(tag);
  el.textContent = content;
  if (className) el.className = className;
  return el;
}
function button(text, action, className) {
  const el = node("button", text, className);
  el.type = "button";
  el.addEventListener("click", action);
  return el;
}
function tell(message, error = false) {
  feedback.textContent = message;
  feedback.dataset.error = String(error);
  feedback.hidden = false;
  resize();
}
function resize() {
  if (!panel.hidden)
    bridge?.resize(45 + panel.scrollHeight + Math.max(0, items.scrollHeight - items.clientHeight));
}
async function post(path, body, retry = false) {
  const send = () => fetch("/api/island/" + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  let result;
  try {
    result = await send();
  } catch (error) {
    if (!retry) throw error;
    result = await send();
  }
  const data = await result.json();
  if (!result.ok) throw Error(data.error);
  return data;
}
async function reply(item, response, controls) {
  for (const control of controls.elements || controls.querySelectorAll("button"))
    control.disabled = true;
  try {
    await post("respond", {
      ...item.targetRoute,
      id: item.id,
      taskId: item.kind === "question" ? item.targetRoute.id : undefined,
      kind: item.kind,
      response,
      requestId: crypto.randomUUID(),
    }, true);
    handled.add(item.key || item.id);
    if (controls.contains(document.activeElement)) document.activeElement.blur();
    tell(item.kind === "approval" ? "已处理审批" : "已答复，助手将继续处理。");
    renderPanel();
    await refresh();
  } catch (error) {
    tell(userError(error), true);
  } finally {
    for (const control of controls.elements || controls.querySelectorAll("button"))
      control.disabled = false;
  }
}
function makeItem(item) {
  const row = node("article", "", "item");
  row.dataset.kind = item.kind;
  row.dataset.key = item.key || item.id;
  const meta = node("div", "", "item-meta");
  meta.append(node("span", item.botName), node("span", statusNames[item.kind]));
  row.append(meta, node("h2", item.title), node("p", item.summary, "summary"));
  const choices = item.canQuickReply && item.options.length;
  if (choices) {
    const controls = node("div", "", "controls");
    item.options.forEach((option, index) => {
      const value = item.kind === "approval" ? ["allow", "deny"][index] : option;
      controls.append(button(option, () => reply(item, value, controls), "option"));
    });
    row.append(controls);
  } else if (item.canQuickReply) {
    const form = node("form", "", "controls");
    const input = node("input", "");
    input.placeholder = "输入一句话…";
    input.setAttribute("aria-label", "回复 " + item.title);
    input.maxLength = 280;
    input.required = true;
    const submit = node("button", "发送", "action");
    submit.type = "submit";
    form.append(input, submit);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (input.value.trim()) void reply(item, input.value, form);
    });
    row.append(form);
  }
  const label = item.kind === "write" ? "核对写入" : item.targetRoute.action ? "回原话题" :
    item.kind === "question" && !item.canQuickReply ? "去窗口回答" : "进窗口查看";
  row.append(button(label, () => bridge?.open(item.targetRoute), "link"));
  return row;
}
function renderPanel() {
  if (panel.hidden || !latest) return;
  const visible = latest.items.filter((item) => !handled.has(item.key || item.id));
  const nextItems = JSON.stringify(visible);
  if (itemSignature !== nextItems) {
    const focused = document.activeElement.closest(".item");
    const stable = focused && document.activeElement.matches("input, select, button") &&
      visible.some(item => (item.key || item.id) === focused.dataset.key);
    if (!stable) {
      itemSignature = nextItems;
      items.replaceChildren(...(visible.length ? visible.map(makeItem) : [node("p", "暂无待处理或运行中的任务", "empty")]));
    } else {
      const allowed = new Set(visible.map(item => item.key || item.id));
      for (const item of items.querySelectorAll(".item"))
        if (!allowed.has(item.dataset.key)) item.remove();
    }
  }
  const nextDestinations = JSON.stringify(latest.destinations);
  if (destinationSignature !== nextDestinations) {
    destinationSignature = nextDestinations;
    const previous = destination.value;
    const options = latest.destinations.map(({ label, ...route }) => {
      const option = node("option", label);
      option.value = JSON.stringify(route);
      return option;
    });
    destination.replaceChildren(...options);
    if (options.some((option) => option.value === previous)) destination.value = previous;
    else {
      const preferred = latest.primary?.targetRoute;
      const index = latest.destinations.findIndex((target) => target.space === preferred?.space &&
        target.loop === preferred?.id && target.card === preferred?.item);
      if (index >= 0) destination.selectedIndex = index;
    }
  }
  updateDestination();
  resize();
}
let saving = false;
function updateDestination() {
  const ready = !!latest && !!destination.value;
  material.querySelector("button").disabled = saving || !ready;
  material.elements.text.placeholder = ready ? "写条备忘…" : latest ? "暂无可保存的位置" : "连接恢复后可保存";
  destination.disabled = !ready || saving;
}
updateDestination();
function refresh() {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const response = await fetch("/api/island", { signal: AbortSignal.timeout(2500) });
      if (!response.ok) throw Error();
      latest = await response.json();
      for (const id of handled)
        if (!latest.items.some((item) => (item.key || item.id) === id)) handled.delete(id);
      capsule.dataset.state = latest.status;
      headline.textContent = latest.label;
      pending.hidden = !latest.pendingCount;
      pending.textContent = latest.pendingCount;
      pending.setAttribute("aria-label", latest.pendingCount + " 项待处理");
      renderPanel();
    } catch {
      capsule.dataset.state = "offline";
      headline.textContent = "正在重新连接 Daily…";
      pending.hidden = true;
      latest = undefined;
      destinationSignature = undefined;
      destination.replaceChildren();
      itemSignature = undefined;
      items.replaceChildren();
    } finally {
      updateDestination();
      inFlight = null;
    }
  })();
  return inFlight;
}

let keyboardMode = false;
bridge?.onKeyboard?.(() => {
  keyboardMode = true;
  (items.querySelector("button:enabled,input:enabled") || document.getElementById("hide")).focus();
});
capsule.addEventListener("click", () => {
  if (!panel.hidden) document.getElementById("hide").focus();
});
bridge?.onExpanded((expanded) => {
  capsule.setAttribute("aria-expanded", String(expanded));
  if (!expanded) keyboardMode = false;
  panel.hidden = !expanded;
  if (expanded) {
    renderPanel();
    resize();
    void refresh();
  } else if (panel.contains(document.activeElement)) document.activeElement.blur();
});
bridge?.onDropStatus(({ error, count }) => {
  tell(error || "已添加 " + count + " 个文件", Boolean(error));
  if (!error) void refresh();
});
bridge?.onInputBlurred(() => {
  keyboardMode = false;
  pointerPressed = false;
  if (panel.contains(document.activeElement)) document.activeElement.blur();
});
document.getElementById("hide").addEventListener("click", async () => {
  try { await bridge?.visible(false); }
  catch (error) { tell(userError(error), true); }
});
document.addEventListener("pointerdown", (event) => {
  pointerPressed = true;
  if (event.target.matches("input, select")) {
    const input = event.target;
    void bridge?.focusInput(true).then(() => {
      if (!panel.hidden && input.isConnected) input.focus();
    });
  }
});
function releaseEditor() {
  setTimeout(() => {
    if (!keyboardMode && !pointerPressed && !document.activeElement.matches("input, select")) {
      void bridge?.focusInput(false);
      renderPanel();
    }
  }, 0);
}
for (const event of ["pointerup", "pointercancel"])
  window.addEventListener(event, () => {
    pointerPressed = false;
    releaseEditor();
  });
panel.addEventListener("focusout", releaseEditor);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !event.isComposing) bridge?.collapse();
});
material.addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = material.elements.text;
  if (!latest || saving || !destination.value || !input.value.trim()) return;
  saving = true;
  const submit = material.querySelector("button");
  submit.disabled = true;
  try {
    await post("drop", { ...JSON.parse(destination.value), text: input.value });
    input.value = "";
    input.blur();
    tell("已保存备忘");
    await refresh();
  } catch (error) {
    tell(userError(error), true);
  } finally {
    saving = false; updateDestination();
  }
});
document.addEventListener("dragover", (event) => {
  event.preventDefault();
  const canDrop = Boolean(destination.value && event.target.closest("#drop-zone") &&
    Array.from(event.dataTransfer.types).includes("Files"));
  event.dataTransfer.dropEffect = canDrop ? "copy" : "none";
  dropZone.classList.toggle("active", canDrop);
});
dropZone.addEventListener("dragleave", () => dropZone.classList.remove("active"));
document.addEventListener("drop", (event) => {
  event.preventDefault();
  dropZone.classList.remove("active");
});
bridge?.onShown((shown) => {
  clearInterval(polling);
  if (shown) {
    void refresh();
    polling = setInterval(refresh, 2500);
  }
});
