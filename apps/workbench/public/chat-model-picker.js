const modelKey = row => JSON.stringify([row?.providerId, row?.engine, row?.modelId]);
const preferenceKey = (context, bot) => "daily.chat-model:" + JSON.stringify([...context.scope, bot.id]);
const effortNames = { low: "低", medium: "中", high: "高", xhigh: "很高", max: "最高", none: "关闭" };
const sourceNames = { provider: "供应商计费" };
const engineNames = { openai: "托管模型", codex: "Codex", claude: "Claude", kimi: "Kimi" };
const labelOption = (option, labels = {}) => labels[option] || option;
const eligible = bot => bot && bot.engine !== "local";

export function modelPickerScope(actor, space, channel, topic = "", session = "") {
  return [actor, space, channel, topic, session];
}
export function modelReferenceFor(row, effort, source) {
  const { providerId, engine, modelId } = row;
  return { providerId, engine, modelId,
    ...(row.efforts?.includes(effort) && { effort }),
    ...(row.sources?.includes(source) && { source }),
  };
}
export function modelDisplay(catalog, ref) {
  if (!ref) return { label: "引擎默认" };
  const row = catalog.find(item => modelKey(item) === modelKey(ref));
  const invalid = !row ? "模型或供应商已不可用，请重新选择。" : !row.available
    ? row.unavailableReason || "这个模型当前不可用。"
    : ref.effort && !row.efforts?.includes(ref.effort) ? "所选推理档位已不可用。"
    : ref.source && !row.sources?.includes(ref.source) ? "所选费用来源已不可用。" : "";
  return { row, label: row ? row.displayName + " · " + row.providerName : "已选模型", invalid };
}

function make(tag, text, cls) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function button(text, click, cls = "btn") {
  const control = make("button", text, cls);
  control.type = "button";
  control.onclick = click;
  return control;
}

export function createChatModelPicker({ catalog, openSettings, store = () => localStorage }) {
  const bindings = new Map();
  let active;

  function get(context, bot) {
    if (!eligible(bot)) return null;
    if (context.get) return context.get(bot) || null;
    try {
      return JSON.parse(store().getItem(preferenceKey(context, bot))) || bot.modelSelection || null;
    } catch { return bot.modelSelection || null; }
  }
  function save(context, bot, ref) {
    if (context.set) return context.set(bot, ref);
    const key = preferenceKey(context, bot);
    try {
      if (ref) store().setItem(key, JSON.stringify(ref));
      else store().removeItem(key);
    } catch { throw Error("无法保存这台设备的模型偏好。"); }
  }
  function payload(context, bots = context?.bots || [], grouped = false) {
    if (!context) return {};
    const entries = bots.filter(eligible).map(bot => [bot.id, get(context, bot)]).filter(([, selection]) => selection);
    if (!entries.length) return {};
    return grouped ? { modelSelections: Object.fromEntries(entries) } : { modelSelection: entries[0][1] };
  }
  function summary(context, bots = context?.bots || []) {
    return bots.map(bot => {
      const selection = get(context, bot);
      if (!eligible(bot)) return { name: bot.name, label: "本地归档" };
      const { label, invalid } = modelDisplay(catalog(), selection);
      return { name: bot.name, label: label + (!selection && bot.model ? " · " + bot.model : ""), invalid };
    });
  }

  function refreshTrigger(binding) {
    const { context, trigger } = binding;
    const [first, ...rest] = summary(context, context.bots.filter(eligible));
    if (!first) return;
    const invalid = [first, ...rest].find(item => item.invalid);
    trigger.textContent = rest.length ? "助手模型" + (invalid ? " · 有失效" : "") :
      first.label + (first.invalid ? " · 不可用" : "");
    trigger.title = invalid?.invalid || context.label;
    trigger.setAttribute("aria-label", context.title || (rest.length ? "选择助手模型" : "选择模型 · " + first.name));
    trigger.setAttribute("aria-expanded", String(active?.anchor === trigger));
    trigger.classList.toggle("model-picker-unavailable", !!invalid);
  }
  function close(restore = false) {
    if (!active) return;
    const { popup, anchor } = active;
    active = undefined;
    popup.hidePopover?.();
    popup.remove();
    anchor.setAttribute("aria-expanded", "false");
    if (restore && anchor.isConnected) anchor.focus({ preventScroll: true });
  }
  function position() {
    if (!active?.anchor.isConnected) return;
    const { anchor, popup } = active;
    const bounds = anchor.getBoundingClientRect();
    const width = popup.offsetWidth, height = popup.offsetHeight;
    const viewportWidth = document.documentElement.clientWidth, viewportHeight = document.documentElement.clientHeight;
    const left = Math.max(8, Math.min(bounds.left, viewportWidth - width - 8));
    const top = bounds.top >= height + 14 ? bounds.top - height - 6 :
      Math.max(8, Math.min(bounds.bottom + 6, viewportHeight - height - 8));
    Object.assign(popup.style, { left: left + "px", top: top + "px" });
  }
  function updateBindings() {
    for (const [key, binding] of bindings) {
      if (!binding.trigger.isConnected) bindings.delete(key);
      else refreshTrigger(binding);
    }
  }
  function mount(slot, context) {
    if (!slot || !context?.bots.some(eligible)) return;
    const key = JSON.stringify(context.scope) + "-" + slot.id;
    const trigger = button("", () => open(key), "btn model-picker-trigger");
    trigger.setAttribute("aria-haspopup", "dialog");
    slot.replaceChildren(trigger);
    const binding = { context, trigger };
    bindings.set(key, binding);
    if (active?.key === key) {
      active.anchor = trigger;
      active.context = context;
      position();
    }
    updateBindings();
  }
  function finishRender() {
    if (active && !active.anchor.isConnected) close();
    updateBindings();
  }
  function open(key) {
    if (active?.key === key) return close(true);
    close();
    const binding = bindings.get(key);
    if (!binding) return;
    const { context, trigger: anchor } = binding;
    const bots = context.bots.filter(eligible);
    const popup = make("section", "", "model-picker-popup");
    popup.setAttribute("popover", "manual");
    popup.setAttribute("role", "dialog");
    popup.setAttribute("aria-label", "模型选择");
    active = { key, anchor, popup, context };
    (anchor.closest("dialog") || document.body).append(popup);
    popup.showPopover();
    anchor.setAttribute("aria-expanded", "true");
    const head = make("p", context.label, "model-picker-scope");
    popup.append(head);
    const agent = make("select", "", "model-picker-assistant");
    agent.setAttribute("aria-label", "选择设置模型的助手");
    for (const bot of bots) agent.add(new Option(bot.name, bot.id));
    if (bots.length > 1) popup.append(agent);
    let bot = bots[0], picked, chosenRow, options;
    const current = make("p", "", "model-picker-current");
    current.setAttribute("aria-live", "polite");
    const search = make("input", "", "model-picker-search");
    search.type = "search";
    search.placeholder = "搜索模型或供应商";
    search.autocomplete = "off";
    search.setAttribute("aria-label", "搜索模型");
    const results = make("div", "", "model-picker-results");
    results.setAttribute("role", "group");
    results.setAttribute("aria-label", "可选模型");
    const fields = make("div", "", "model-picker-options");
    const status = make("p", "", "model-picker-error");
    status.setAttribute("role", "alert");
    const actions = make("div", "", "model-picker-actions");
    const use = button("确认选择", () => apply(picked), "btn primary");
    const reset = button(context.resetLabel || "恢复助手默认", () => apply(null));
    actions.append(reset, use);
    popup.append(current, search, results, fields, status, actions);

    function apply(ref) {
      try {
        if (ref && modelDisplay(catalog(), ref).invalid) throw Error(modelDisplay(catalog(), ref).invalid);
        save(active.context, bot, ref);
        updateBindings();
        close(true);
      } catch (error) { status.textContent = error.message; }
    }
    const focusResults = index => [...results.querySelectorAll("button[data-model]:not([disabled])")][index]?.focus();
    function updateOptions() {
      fields.replaceChildren();
      options = {};
      for (const [name, values, label, labels] of [
        ["effort", chosenRow?.efforts, "推理强度", effortNames],
        ["source", chosenRow?.sources, "费用来源", sourceNames],
      ]) {
        if (!values?.length) continue;
        const field = make("label", label), select = make("select");
        select.add(new Option("供应商默认", ""));
        for (const value of values) select.add(new Option(labelOption(value, labels), value));
        select.value = picked?.[name] || "";
        field.append(select);
        fields.append(field);
        options[name] = select;
        select.onchange = () => {
          picked = modelReferenceFor(chosenRow, options.effort?.value, options.source?.value);
        };
      }
    }
    function draw() {
      const rows = catalog(), term = search.value.trim().toLocaleLowerCase();
      const match = rows.filter(row => [row.displayName, row.modelId, row.providerName, row.engine]
        .some(value => value.toLocaleLowerCase().includes(term)));
      results.replaceChildren();
      for (const row of match) {
        const option = button("", () => {
          const sameModel = modelKey(row) === modelKey(picked);
          chosenRow = row;
          picked = modelReferenceFor(row, sameModel ? picked.effort : undefined, sameModel ? picked.source : undefined);
          updateOptions();
          for (const element of results.querySelectorAll("[data-model]"))
            element.setAttribute("aria-pressed", String(element === option));
          use.disabled = false;
          position();
        }, "model-picker-option");
        option.dataset.model = "";
        option.disabled = !row.available;
        option.setAttribute("aria-pressed", String(modelKey(row) === modelKey(picked)));
        option.append(make("span", row.displayName), make("small", row.providerName + " · " + labelOption(row.engine, engineNames) +
          (!row.available ? " · " + (row.unavailableReason || "不可用") : "")));
        results.append(option);
      }
      if (!rows.some(row => row.available))
        results.append(button("打开供应商设置", () => { close(); openSettings(); }, "btn model-picker-settings"));
      else if (!match.length) results.append(make("p", "没有匹配的模型。"));
      position();
    }
    function pickAssistant() {
      bot = bots.find(item => item.id === agent.value) || bots[0];
      picked = get(active.context, bot);
      const view = modelDisplay(catalog(), picked);
      chosenRow = view.invalid ? undefined : view.row;
      current.textContent = "当前使用 · " + view.label +
        (picked?.effort ? " · " + labelOption(picked.effort, effortNames) : "") +
        (picked?.source ? " · " + labelOption(picked.source, sourceNames) : "");
      status.textContent = view.invalid || "";
      use.disabled = !chosenRow;
      updateOptions();
      draw();
    }
    agent.onchange = pickAssistant;
    search.oninput = draw;
    popup.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        return close(true);
      }
      if (event.target === search && ["ArrowDown", "Enter"].includes(event.key) && !event.isComposing) {
        event.preventDefault();
        focusResults(0);
      } else if (event.target.matches("[data-model]") && ["ArrowDown", "ArrowUp"].includes(event.key)) {
        event.preventDefault();
        const items = [...results.querySelectorAll("[data-model]:not([disabled])")];
        const next = items.indexOf(event.target) + (event.key === "ArrowDown" ? 1 : -1);
        if (next < 0) search.focus();
        else items[next]?.focus();
      }
    });
    popup.addEventListener("focusout", event => {
      if (active?.popup === popup && event.relatedTarget && !popup.contains(event.relatedTarget) &&
          event.relatedTarget !== active.anchor) close();
    });
    pickAssistant();
    search.focus({ preventScroll: true });
    position();
  }

  document.addEventListener("pointerdown", event => {
    if (active && !active.popup.contains(event.target) && !active.anchor.contains(event.target)) close();
  }, true);
  window.addEventListener("resize", position);
  return { mount, finishRender, payload, selection: get };
}

export function modelReceipt(catalog, selections, bot) {
  return Object.entries(selections || {}).map(([id, ref]) => {
    const selected = modelDisplay(catalog, ref);
    return [bot(id)?.name || "助手", selected.label, ref.effort && labelOption(ref.effort, effortNames),
      ref.source && labelOption(ref.source, sourceNames)]
      .filter(Boolean).join(" · ");
  });
}
