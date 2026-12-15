import { userError } from "./user-error.js";
import { engineIdentity, identityMark, modelIdentity, sourceIdentity } from "./model-identity.js";
import { portrait } from "./bot-portrait.js";

const sourceKey = row => [row?.providerId, row?.engine, row?.modelId];
const modelKey = row => JSON.stringify([...sourceKey(row), ...(row?.sourceRevision ? [row.sourceRevision] : [])]);
export const modelPreferenceId = row => JSON.stringify(sourceKey(row));
const preferencePrefix = "daily.chat-model:";
const preferenceKey = (context, bot) => preferencePrefix + JSON.stringify([...context.scope, bot.id]);
const modelPreferenceKey = (scope, kind) => "daily.model-" + kind + ":" + JSON.stringify(scope.slice(0, 2));
const referenceKey = row => JSON.stringify([modelKey(row), row?.effort || "", row?.source || ""]);
const effortNames = { low: "低", medium: "中", high: "高", xhigh: "很高", max: "最高", none: "关闭" };
const sourceNames = { provider: "供应商计费" };
const labelOption = (option, labels = {}) => labels[option] || option;
const eligible = bot => bot && bot.engine !== "local";

export function displayPreferences(scope, kind, storage = localStorage) {
  try {
    const saved = JSON.parse(storage.getItem(modelPreferenceKey(scope, kind)) || "[]");
    return new Set(Array.isArray(saved) ? saved.filter(value => typeof value === "string") : []);
  } catch { return new Set(); }
}

export function setDisplayPreference(scope, kind, id, value, storage = localStorage) {
  const saved = displayPreferences(scope, kind, storage);
  if (value) saved.add(id);
  else saved.delete(id);
  storage.setItem(modelPreferenceKey(scope, kind), JSON.stringify([...saved]));
}

export function modelEffortCapability(row) {
  if (row.efforts?.length) return "selectable";
  return row.effortCapability === "fixed" ? "fixed" : "unknown";
}

export function modelEffortLabel(row) {
  const capability = modelEffortCapability(row);
  if (capability === "selectable") return "推理可调 · " + row.efforts.map(value => labelOption(value, effortNames)).join("、");
  return capability === "fixed" ? "推理不可调" : "推理能力未提供";
}

export function modelPickerScope(actor, space, channel, topic = "", session = "") {
  return [actor, space, channel, topic, session];
}
export function modelReferenceFor(row, effort, source) {
  const { providerId, engine, modelId, sourceRevision } = row;
  return { providerId, engine, modelId,
    ...(sourceRevision && { sourceRevision }),
    ...(row.efforts?.includes(effort) && { effort }),
    ...(row.sources?.includes(source) && { source }),
  };
}
export function modelDisplay(catalog, ref) {
  if (!ref) return { label: "引擎默认" };
  const row = catalog.find(item => modelKey(item) === modelKey(ref));
  const changed = !row && catalog.some(item => item.providerId === ref.providerId && item.engine === ref.engine &&
    item.sourceRevision !== ref.sourceRevision);
  const invalid = changed ? "供应商端点或凭据已变更，请在新消息中重新选择模型。" :
    !row ? "模型或供应商已不可用，请重新选择。" : !row.available
    ? row.unavailableReason || "这个模型当前不可用。"
    : ref.effort && !row.efforts?.includes(ref.effort) ? "所选推理档位已不可用。"
    : ref.source && !row.sources?.includes(ref.source) ? "所选费用来源已不可用。" : "";
  return { row, label: row ? row.displayName + " · " + row.providerName : "已选模型", invalid };
}

export function verificationLabel(row) {
  return row.verification === "passed" ? "上次实测通过" : row.verification === "failed" ? "上次实测失败" : "未实测";
}

function make(tag, text, cls) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function modelBadge(control, mark, label, detail = "", size = "trigger") {
  control.innerHTML = identityMark(mark, size);
  control.append(make("span", label, "model-picker-name"));
  if (detail) control.append(make("span", " · " + detail, "model-picker-source"));
}
function button(text, click, cls = "btn") {
  const control = make("button", text, cls);
  control.type = "button";
  control.onclick = click;
  return control;
}

export function createChatModelPicker({ catalog, openSettings, engines = () => ({}),
  canManage = () => true, store = () => localStorage }) {
  const bindings = new Map(), focusBots = new Map(), once = new Map();
  let active;

  function get(context, bot) {
    if (!eligible(bot)) return null;
    if (context.get) return context.get(bot) || null;
    if (once.has(preferenceKey(context, bot))) return once.get(preferenceKey(context, bot));
    const scopes = [context.scope, ...(context.inherit || [])];
    for (const scope of scopes) {
      const key = preferenceKey({ scope }, bot);
      try {
        const value = JSON.parse(store().getItem(key));
        if (value) return value;
      } catch { /* Continue to the eligible default. */ }
    }
    return bot.modelSelection || null;
  }
  function save(context, bot, ref, mode) {
    if (context.set) return context.set(bot, ref);
    const key = preferenceKey(context, bot);
    if (mode === "once" && ref) { once.set(key, ref); return; }
    try {
      if (ref) store().setItem(key, JSON.stringify(ref));
      else store().removeItem(key);
    } catch { throw Error("无法保存这台设备的模型偏好。"); }
    once.delete(key);
  }
  function capture(context, selections = {}) {
    const pending = (context?.bots || []).flatMap(bot => {
      const key = preferenceKey(context, bot), ref = once.get(key);
      return ref && referenceKey(ref) === referenceKey(selections[bot.id]) ? [{ id: bot.id, key, ref }] : [];
    });
    return ids => {
      for (const { id, key, ref } of pending) {
        if (ids.includes(id) && once.get(key) === ref) once.delete(key);
      }
      updateBindings();
    };
  }
  function payload(context, bots = context?.bots || [], grouped = false) {
    if (!context) return {};
    const entries = bots.filter(eligible).map(bot => [bot.id, get(context, bot)]).filter(([, selection]) => selection);
    if (!entries.length) return {};
    return grouped ? { modelSelections: Object.fromEntries(entries) } : { modelSelection: entries[0][1] };
  }
  function currentBot(binding) {
    return binding.context.bots.find(bot => bot.id === focusBots.get(binding.key)) || binding.context.bots[0];
  }
  function engineStatus(engine) {
    return engines()[engine] === false ? "未检测到本机引擎" :
      engines()[engine] === true ? "本机可运行 · 登录状态未提供" : "运行状态未提供";
  }
  function effortView(bot, selection, row, unavailable) {
    if (!eligible(bot)) return ["不可调", "本地归档使用固定模板。"];
    if (unavailable) return ["不可用", unavailable];
    if (row && !row.efforts?.length) return row.effortCapability === "fixed" ? ["不可调", "供应商已声明固定推理方式。"] :
      ["未提供", "供应商未上报可选推理档位。"];
    const effort = selection?.effort || (!selection && bot.effort);
    if (effort) return [labelOption(effort, effortNames), "当前推理强度"];
    if (row) return ["供应商默认", "随模型使用供应商默认档位。"];
    return ["未提供", "此引擎未提供逐条消息可选的推理档位。"];
  }
  function refreshTrigger(binding) {
    const { context, controls } = binding;
    const bot = currentBot(binding);
    const selection = get(context, bot);
    const { row, label, invalid } = modelDisplay(catalog(), selection);
    const engine = engineIdentity(selection?.engine || bot.engine);
    const model = eligible(bot) ? selection ? label : bot.model || "引擎默认" : "固定模板";
    const [effort, effortDetail] = effortView(bot, selection, row, invalid);
    const source = sourceIdentity(row, selection), oneShot = selection && once.get(preferenceKey(context, bot)) === selection;
    const detail = [source.label, oneShot && "仅下一条"].filter(Boolean).join(" · ");
    modelBadge(controls.model, modelIdentity(row).mark, (row?.displayName || model) + (invalid ? " · 不可用" : ""), detail);
    const hidden = row && !context.set && displayPreferences(context.scope, "hidden", store()).has(modelPreferenceId(row));
    controls.model.title = [invalid, detail, hidden && "已从聊天候选隐藏", source.payer, modelIdentity(row).host,
      row && verificationLabel(row), context.label].filter(Boolean).join(" · ");
    controls.model.setAttribute("aria-description", controls.model.title);
    controls.model.setAttribute("aria-label", context.title || "选择模型 · " + bot.name);
    if (binding.portrait) binding.portrait.innerHTML = portrait(bot);
    if (controls.engine) {
      modelBadge(controls.engine, engine.mark, engine.label + (!selection && engines()[bot.engine] === false ? " · 未就绪" : ""));
      controls.engine.setAttribute("aria-label", "执行引擎 · " + engine.label);
      controls.engine.title = selection ? (invalid || "通过供应商直连") : engineStatus(bot.engine);
      controls.effort.textContent = "推理 · " + effort;
      controls.effort.setAttribute("aria-label", "推理强度 · " + effort);
      controls.effort.title = effortDetail;
    }
    for (const trigger of Object.values(controls)) {
      trigger.setAttribute("aria-expanded", String(active?.anchor === trigger));
      trigger.classList.toggle("model-picker-unavailable", !!invalid);
    }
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
    const container = anchor.closest("form, [data-participant], #main");
    const contentWidth = container?.getBoundingClientRect().width || document.documentElement.clientWidth;
    popup.classList.toggle("model-picker-split", contentWidth >= 540 && document.documentElement.clientWidth >= 800);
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
      if (!binding.controls.model.isConnected) bindings.delete(key);
      else refreshTrigger(binding);
    }
  }
  function mount(slot, context) {
    if (!slot || !context?.bots.length || (!context.compact && !context.bots.some(eligible))) return;
    const key = JSON.stringify(context.scope) + "-" + slot.id;
    const tool = mode => {
      const trigger = button("", () => open(key, mode), "btn model-picker-trigger model-picker-" + mode);
      trigger.setAttribute("aria-haspopup", "dialog");
      return trigger;
    };
    const controls = { model: tool("model") };
    const binding = { context, controls, key };
    slot.replaceChildren();
    if (context.compact) {
      slot.classList.add("model-picker-compact");
      if (context.bots.length > 1) {
        const picker = make("select", "", "model-picker-bot");
        picker.setAttribute("aria-label", "正在为哪位助手选模型");
        for (const bot of context.bots) picker.add(new Option(bot.name, bot.id));
        picker.value = currentBot(binding).id;
        picker.onchange = () => {
          if (active?.key === key) close();
          focusBots.set(key, picker.value);
          refreshTrigger(binding);
        };
        binding.picker = picker;
        binding.portrait = make("span", "", "model-picker-bot-portrait");
        binding.portrait.setAttribute("aria-hidden", "true");
        slot.append(binding.portrait, picker);
      }
      controls.engine = tool("engine");
      controls.effort = tool("effort");
      slot.append(controls.engine, controls.model, controls.effort);
    } else slot.append(controls.model);
    bindings.set(key, binding);
    if (active?.key === key && controls[active.mode]) {
      active.anchor = controls[active.mode];
      active.context = context;
      position();
    }
    updateBindings();
  }
  function finishRender() {
    if (active && !active.anchor.isConnected) close();
    if (active && active.catalogSnapshot !== JSON.stringify(catalog())) close(true);
    updateBindings();
  }
  function open(key, mode) {
    if (active?.key === key && active.mode === mode) return close(true);
    close();
    const binding = bindings.get(key);
    if (!binding) return;
    const { context, controls } = binding;
    const anchor = controls[mode];
    const bots = context.bots;
    const popup = make("section", "", "model-picker-popup");
    popup.setAttribute("popover", "manual");
    popup.setAttribute("role", "dialog");
    popup.tabIndex = -1;
    popup.setAttribute("aria-label", "模型选择");
    active = { key, anchor, popup, context, mode, catalogSnapshot: JSON.stringify(catalog()) };
    (anchor.closest("dialog") || document.body).append(popup);
    popup.showPopover();
    anchor.setAttribute("aria-expanded", "true");
    const head = make("p", context.label + " · 影响下次发送", "model-picker-scope");
    popup.append(head);
    const agent = make("select", "", "model-picker-assistant");
    agent.setAttribute("aria-label", "选择设置模型的助手");
    for (const bot of bots) agent.add(new Option(bot.name, bot.id));
    agent.value = currentBot(binding).id;
    if (bots.length > 1) popup.append(agent);
    let bot = bots[0], picked, chosenRow, options, filter = "", selectionScope = "fixed";
    const current = make("p", "", "model-picker-current");
    const engineDetail = make("p", "", "model-picker-scope");
    const effortDetail = make("p", "", "model-picker-scope");
    current.setAttribute("aria-live", "polite");
    const search = make("input", "", "model-picker-search");
    search.type = "search";
    search.placeholder = "搜索模型、引擎或来源";
    search.autocomplete = "off";
    search.setAttribute("aria-label", "搜索模型");
    const results = make("div", "", "model-picker-results");
    results.setAttribute("role", "group");
    results.setAttribute("aria-label", "可选模型");
    const rail = make("nav", "", "model-picker-rail");
    rail.setAttribute("aria-label", "筛选模型来源");
    const browse = make("div", "", "model-picker-browse");
    browse.append(rail, results);
    const changeSummary = make("p", "", "model-picker-change");
    changeSummary.setAttribute("aria-live", "polite");
    const fields = make("div", "", "model-picker-options");
    const status = make("p", "", "model-picker-error");
    status.setAttribute("role", "alert");
    const actions = make("div", "", "model-picker-actions");
    const use = button("确认选择", () => apply(picked), "btn primary");
    const reset = button(context.resetLabel || "恢复助手默认", () => apply(null));
    const cancelOnce = button("清除仅下一条", () => {
      once.delete(preferenceKey(active.context, bot));
      updateBindings();
      close(true);
    });
    const scopeChoice = make("div", "", "model-picker-occurrence");
    scopeChoice.setAttribute("role", "group");
    scopeChoice.setAttribute("aria-label", "模型选择作用范围");
    const fixedLabel = context.scope[3] ? "固定在此话题" : context.scope[4] ? "固定在此会话" : "固定在此对话";
    const scopeButtons = Object.entries({ fixed: fixedLabel, once: "仅下一条" }).map(([value, text]) => {
      const control = button(text, () => setScope(value), "btn model-picker-scope-choice");
      control.dataset.occurrence = value;
      return control;
    });
    scopeChoice.append(...scopeButtons);
    function setScope(value) {
      selectionScope = value;
      for (const control of scopeButtons) {
        const selected = control.dataset.occurrence === value;
        control.setAttribute("aria-pressed", String(selected));
        control.classList.toggle("primary", selected);
      }
    }
    if (mode === "engine") popup.append(engineDetail);
    popup.append(current, scopeChoice, search, browse, fields, effortDetail, changeSummary, status, actions);

    function apply(ref) {
      try {
        if (ref && modelDisplay(catalog(), ref).invalid) throw Error(modelDisplay(catalog(), ref).invalid);
        save(active.context, bot, ref, selectionScope);
        const latest = bindings.get(key);
        if (latest?.picker) latest.picker.value = bot.id;
        updateBindings();
        close(true);
      } catch (error) { status.textContent = userError(error); }
    }
    function describeChange() {
      const selected = get(active.context, bot);
      const previous = modelDisplay(catalog(), selected).row;
      const source = sourceIdentity(chosenRow, picked);
      const priorSource = sourceIdentity(previous, selected);
      const changed = chosenRow && (chosenRow.providerId !== previous?.providerId || chosenRow.engine !== (previous?.engine || bot.engine) ||
        source.payer !== priorSource.payer);
      changeSummary.textContent = changed ? `将从${[priorSource.label || engineIdentity(bot.engine).label, priorSource.payer].filter(Boolean).join(" · ")}切换到${source.label || "所选来源"}。${source.payer || "费用归属未提供"}。` : "";
    }
    const focusResults = index => [...results.querySelectorAll("button[data-model]:not([disabled])")][index]?.focus();
    function updateOptions() {
      fields.replaceChildren();
      options = {};
      const invalid = modelDisplay(catalog(), picked).invalid;
      const [, detail] = effortView(bot, picked, chosenRow, invalid);
      effortDetail.textContent = invalid || (chosenRow?.efforts?.length && mode !== "effort") ? "" : detail;
      for (const [name, values, label, labels] of [
        ["effort", chosenRow?.efforts, "推理强度", effortNames],
        ["source", chosenRow?.sources, "费用来源", sourceNames],
      ]) {
        if (!values?.length || (name === "source" && values.length === 1)) continue;
        const field = make("label", label), select = make("select");
        select.add(new Option("供应商默认", ""));
        for (const value of values) select.add(new Option(labelOption(value, labels), value));
        select.value = picked?.[name] || "";
        field.append(select);
        fields.append(field);
        options[name] = select;
        select.onchange = () => {
          picked = modelReferenceFor(chosenRow, options.effort?.value,
            options.source?.value || (chosenRow.sources?.length === 1 ? chosenRow.sources[0] : ""));
          describeChange();
        };
      }
      describeChange();
    }
    function draw() {
      const term = search.value.trim().toLocaleLowerCase();
      const rows = visibleOptions();
      const starred = displayPreferences(context.scope, "favorites", store());
      const engines = [...new Set([bot.engine, ...rows.map(row => row.engine)])];
      rail.replaceChildren();
      for (const [value, label, mark] of [["", "全部", ""], ["starred", "收藏", ""], ...engines.map(value => {
        const engine = engineIdentity(value);
        return [value, engine.label, engine.mark];
      })]) {
        const tab = button("", () => { filter = value; search.value = ""; draw(); search.focus(); }, "model-picker-filter");
        if (value === "starred") tab.append(make("span", "☆", "model-picker-rail-star"), make("span", label));
        else if (mark) modelBadge(tab, mark, label);
        else tab.textContent = label;
        tab.setAttribute("aria-pressed", String(filter === value));
        rail.append(tab);
      }
      rail.hidden = !rows.length;
      if (!rows.length) rail.replaceChildren();
      const match = rows.filter(row => (!filter || (filter === "starred" ? starred.has(modelPreferenceId(row)) : row.engine === filter)) &&
        [row.displayName, row.modelId, row.providerName, engineIdentity(row.engine).label, row.providerHost,
          sourceIdentity(row).scope].some(value => typeof value === "string" && value.toLocaleLowerCase().includes(term)));
      const selectedKey = modelKey(get(active.context, bot));
      match.sort((left, right) => Number(modelKey(right) === selectedKey) - Number(modelKey(left) === selectedKey) ||
        Number(starred.has(modelPreferenceId(right))) - Number(starred.has(modelPreferenceId(left))));
      results.replaceChildren();
      for (const row of match) {
        const option = button("", () => {
          const sameModel = modelKey(row) === modelKey(picked);
          chosenRow = row;
          picked = modelReferenceFor(row, sameModel ? picked.effort : undefined,
            (sameModel ? picked.source : "") || (row.sources?.length === 1 ? row.sources[0] : ""));
          updateOptions();
          for (const element of results.querySelectorAll("[data-model]")) {
            element.setAttribute("aria-pressed", String(element === option));
            element.querySelector(".model-picker-check").textContent = element === option ? "✓" : "";
          }
          use.disabled = false;
          position();
        }, "model-picker-option");
        option.dataset.model = "";
        option.disabled = !row.available;
        option.setAttribute("aria-pressed", String(modelKey(row) === modelKey(picked)));
        const check = make("span", modelKey(row) === modelKey(picked) ? "✓" : "", "model-picker-check");
        check.setAttribute("aria-hidden", "true");
        const title = make("span", "", "model-picker-row-title");
        modelBadge(title, modelIdentity(row).mark, row.displayName, "", "row");
        const source = sourceIdentity(row, modelKey(row) === modelKey(picked) ? picked : undefined);
        option.append(title, check, make("small", [source.label, modelIdentity(row).host, source.payer, modelEffortLabel(row), verificationLabel(row),
          !row.available && (row.unavailableReason || "不可用")].filter(Boolean).join(" · ")));
        const key = modelPreferenceId(row), isStarred = starred.has(key);
        const item = make("div", "", "model-picker-row");
        const star = button(isStarred ? "★" : "☆", () => {
          try {
            setDisplayPreference(context.scope, "favorites", key, !isStarred, store());
            draw();
            const currentStar = [...results.querySelectorAll("[data-favorite]")].find(node => node.dataset.favorite === key);
            (currentStar || search).focus({ preventScroll: true });
          } catch { status.textContent = "无法保存收藏。"; }
        }, "model-picker-favorite");
        star.dataset.favorite = key;
        star.setAttribute("aria-label", `${isStarred ? "取消收藏" : "收藏"} · ${row.providerName} · ${row.displayName}`);
        star.setAttribute("aria-pressed", String(isStarred));
        star.disabled = !row.available && !isStarred;
        item.append(option, star);
        results.append(item);
      }
      if (!eligible(bot)) results.append(make("p", "此助手的权限仅允许本地归档。"));
      else {
        if (rows.length < catalog().length && canManage()) results.append(button("管理隐藏型号", () => {
          close(true);
          openSettings("directory");
        }, "btn model-picker-settings"));
        if ((term || filter) && !match.length) results.append(make("p", filter === "starred" ? "这里还没有可见收藏。" : "没有匹配的模型。"),
          button("清空搜索", () => { search.value = ""; filter = ""; draw(); search.focus(); }));
        if (!rows.some(row => row.available) && !catalog().some(row => row.available)) {
          if (canManage()) results.append(button("打开供应商设置", () => {
            close(true);
            (context.openSettings || openSettings)();
          }, "btn model-picker-settings"));
          else results.append(make("p", "当前没有可用的托管模型。请联系空间管理员。"));
        }
      }
      position();
    }
    function visibleOptions() {
      if (!eligible(bot)) return [];
      if (context.set) return catalog();
      const hidden = displayPreferences(context.scope, "hidden", store());
      return catalog().filter(row => !hidden.has(modelPreferenceId(row)));
    }
    function pickAssistant() {
      bot = bots.find(item => item.id === agent.value) || bots[0];
      focusBots.set(key, bot.id);
      const latest = bindings.get(key);
      if (latest?.picker) latest.picker.value = bot.id;
      updateBindings();
      picked = get(active.context, bot);
      const view = modelDisplay(catalog(), picked);
      chosenRow = view.invalid ? undefined : view.row;
      const rows = visibleOptions();
      const hiddenCurrent = view.row && !rows.some(row => modelKey(row) === modelKey(view.row));
      if (hiddenCurrent) chosenRow = undefined;
      const available = rows.some(row => row.available);
      const hasOnce = eligible(bot) && !context.set && once.has(preferenceKey(active.context, bot));
      search.hidden = !rows.length;
      actions.replaceChildren(...(eligible(bot) && picked ? [reset] : []), ...(hasOnce ? [cancelOnce] : []), ...(available ? [use] : []));
      if (available && !context.set) {
        if (!scopeChoice.isConnected) current.after(scopeChoice);
        setScope(hasOnce ? "once" : "fixed");
      } else scopeChoice.remove();
      if (mode === "engine" && !filter && catalog().some(row => row.engine === bot.engine)) filter = bot.engine;
      engineDetail.textContent = "助手默认引擎 · " + engineIdentity(bot.engine).label + " · " + engineStatus(bot.engine) +
        "。选择已授权的直连模型可覆盖此引擎。";
      current.textContent = "当前使用 · " + (eligible(bot) ? view.label : "本地归档") +
        (hiddenCurrent ? " · 已从聊天候选隐藏" : "") +
        (picked?.effort ? " · " + labelOption(picked.effort, effortNames) : "") +
        (picked?.source ? " · " + labelOption(picked.source, sourceNames) : "");
      status.textContent = view.invalid || "";
      use.disabled = !chosenRow;
      updateOptions();
      draw();
    }
    agent.onchange = pickAssistant;
    search.oninput = () => { if (search.value.trim()) filter = ""; draw(); };
    popup.addEventListener("keydown", event => {
      if (event.isComposing) return;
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
    const firstFocus = mode === "effort" ? fields.querySelector("select") : null;
    (firstFocus || (search.hidden ? popup : search)).focus({ preventScroll: true });
    position();
  }

  document.addEventListener("pointerdown", event => {
    if (active && !active.popup.contains(event.target) && !active.anchor.contains(event.target)) close();
  }, true);
  window.addEventListener("resize", position);
  function clear(pairedScope) {
    close();
    focusBots.clear();
    if (!pairedScope) return;
    try {
      const storage = store();
      const prefix = preferencePrefix + JSON.stringify(pairedScope).slice(0, -1) + ",";
      storage.removeItem(modelPreferenceKey(pairedScope, "favorites"));
      storage.removeItem(modelPreferenceKey(pairedScope, "hidden"));
      for (const key of once.keys()) if (key.startsWith(prefix)) once.delete(key);
      for (let index = storage.length - 1; index >= 0; index--) {
        const key = storage.key(index);
        if (key?.startsWith(prefix)) storage.removeItem(key);
      }
    } catch { /* The next snapshot still controls access to the selector and its catalog. */ }
  }
  return { mount, finishRender, payload, selection: get, close, clear, capture };
}

export function modelReceipt(catalog, selections, bot) {
  return Object.entries(selections || {}).map(([id, ref]) => {
    const selected = modelDisplay(catalog, ref);
    return [bot(id)?.name || "助手", selected.label, ref.effort && labelOption(ref.effort, effortNames),
      ref.source && labelOption(ref.source, sourceNames)]
      .filter(Boolean).join(" · ");
  });
}
