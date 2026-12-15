import { identityMark, modelIdentity, providerIdentity, sourceIdentity } from "./model-identity.js";
import { displayPreferences, modelEffortCapability, modelEffortLabel, modelPreferenceId,
  setDisplayPreference, verificationLabel } from "./chat-model-picker.js";

export function providerSettings({ state, space, section, esc, btn, field, select, load }) {
  const available = () => state().localClient && state().actorRole === "owner" && window.dailyDesktopKeys?.providerSettings;
  const call = async (action, values = {}) => {
    if (!available()) throw Error("请在宿主电脑的桌面设置管理模型供应商");
    const result = await window.dailyDesktopKeys.providerSettings(action, { space: space().id, ...values });
    if (result.error) throw Error(result.error);
    return result.value;
  };
  const action = (label, operation, id) => btn(label, "ops.providers-" + operation, id);
  const problem = '<p data-form-error role="alert"></p>';
  const tokenCount = value => value === null || value === undefined ? "未知" : String(value);
  const providerSource = p => sourceIdentity({ providerAccess: p.access, sources: ["provider"] });
  const identity = (p, label, logo = providerIdentity(p).mark) => '<span class="model-provider-identity">' +
    identityMark(logo, "manage") + '<b>' + esc(label) + '</b></span>';
  const time = check => Number.isFinite(Date.parse(check?.at)) ?
    ' · <time datetime="' + esc(check.at) + '">' + esc(new Date(check.at).toLocaleString()) + '</time>' : "";
  function receipt(label, check, details = "") {
    const result = !check ? "未测试" : check.code === "ok" ? "通过" : check.message;
    return '<p><b>' + label + '</b> · ' + esc(result) + esc(details) + time(check) + "</p>";
  }
  function connection(check) {
    if (check?.code === "reachable")
      return '<p><b>连接</b> · 可达 · HTTP ' + esc(check.status) + ' · 未验证凭据或型号' + time(check) + '</p>';
    return receipt("连接", check);
  }
  async function openDirectory(initialSource) {
    const openedSpace = space().id;
    const providers = await call("list");
    if (!available() || openedSpace !== space().id) return;
    const scope = [state().actorId || "owner", openedSpace];
    const entries = providers.flatMap(provider => provider.models.map(model => ({
      provider, model, modelId: model.id, providerId: provider.id, engine: "openai", efforts: model.efforts,
      effortCapability: model.effortCapability,
      verification: !model.probe ? "untested" : model.probe.code === "ok" ? "passed" : "failed",
    })));
    section("模型目录", '<section class="model-directory" aria-label="跨供应商模型目录">' +
      '<p>收藏与聊天菜单显示仅保存在此设备的当前身份和空间。已选模型及已排队请求沿用原选择。</p>' +
      '<label>搜索目录<input type="search" data-directory-query placeholder="型号、来源或地址"></label>' +
      '<div class="model-directory-filters">' + select("供应商来源", "directorySource", [
        ["", "全部来源"], ...providers.map(p => [p.id, p.name]),
      ], initialSource || "") + select("推理能力", "directoryEffort", [
        ["", "全部能力"], ["selectable", "有可选档位"],
        ...(entries.some(row => modelEffortCapability(row) === "fixed") ? [["fixed", "明确不可调"]] : []), ["unknown", "未提供"],
      ], "") + select("聊天菜单", "directoryDisplay", [
        ["", "全部型号"], ["favorites", "已收藏"], ["visible", "菜单显示"], ["hidden", "菜单隐藏"],
      ], "") + '</div><p role="status" data-directory-count></p><ul aria-label="目录型号" data-directory-list></ul>' +
      '<p role="alert" data-directory-error></p>' +
      (initialSource ? action("返回来源设置", "detail", initialSource) : btn("返回供应商列表", "ops.providers")) + '</section>');
    const panel = document.querySelector(".model-directory");
    const query = panel.querySelector("[data-directory-query]"), results = panel.querySelector("[data-directory-list]");
    const source = panel.querySelector('[name="directorySource"]'), effort = panel.querySelector('[name="directoryEffort"]'),
      display = panel.querySelector('[name="directoryDisplay"]');
    const count = panel.querySelector("[data-directory-count]"), error = panel.querySelector("[data-directory-error]");
    const normalize = value => value.normalize("NFKC").trim().toLocaleLowerCase();
    function draw() {
      const term = normalize(query.value);
      const favorites = displayPreferences(scope, "favorites"), hidden = displayPreferences(scope, "hidden");
      const matches = entries.map((row, index) => ({ ...row, index, key: modelPreferenceId(row) })).filter(row => {
        const { provider, model, key } = row;
        const menu = display.value;
        return (!source.value || provider.id === source.value) && (!effort.value || modelEffortCapability(row) === effort.value) &&
          (!menu || (menu === "favorites" ? favorites.has(key) : hidden.has(key) === (menu === "hidden"))) &&
          normalize([model.name, model.id, provider.name, providerIdentity(provider).host].join(" ")).includes(term);
      });
      count.textContent = matches.length ? `显示 ${matches.length} 个型号，共 ${entries.length} 个` :
        entries.length ? "没有匹配型号。可清空搜索或调整筛选。" : "尚无型号。可到来源设置发现或手填模型。";
      results.innerHTML = matches.map(row => {
        const { provider, model, key, index } = row;
        const star = favorites.has(key), hide = hidden.has(key);
        const reachable = provider.checks?.connect?.code === "reachable";
        const sourceStatus = reachable ? "连接可达 · HTTP " + provider.checks.connect.status +
          ([401, 403].includes(provider.checks.connect.status) ? "（仅检查地址，未携带密钥）" : "") :
          provider.checks?.connect ? "连接检查未通过" : "连接未检查";
        const sourceInfo = providerSource(provider);
        const label = provider.name + " · " + model.name;
        return '<li data-directory-model><div class="model-directory-summary">' +
          identity(provider, model.name, modelIdentity({ ...provider, modelId: model.id }).mark) +
          '<small>' + esc([provider.name, providerIdentity(provider).host, sourceInfo.scope, sourceInfo.payer].filter(Boolean).join(" · ")) + '</small>' +
          (model.name !== model.id ? '<small>' + esc('模型 ID · ' + model.id) + '</small>' : '') +
          '<small>' + esc(sourceStatus) + '</small>' +
          '<small>' + esc([provider.unavailableReason || (hide ? "已隐藏 · 恢复显示后可选择" : "可选择"), verificationLabel(row)].join(" · ")) + time(model.probe) + '</small>' +
          '<small>' + esc(modelEffortLabel(row)) + '</small></div><div class="model-directory-actions">' +
          '<button type="button" class="btn model-picker-favorite" data-directory-pref="favorites" data-directory-index="' + index +
          '" aria-label="' + esc("收藏 · " + label) + '" aria-pressed="' + star + '">' + (star ? "★" : "☆") + '</button>' +
          '<button type="button" class="btn" data-directory-pref="hidden" data-directory-index="' + index +
          '" aria-label="' + esc("从聊天菜单隐藏 · " + label) + '" aria-pressed="' + hide + '">' +
          (hide ? "恢复菜单显示" : "从菜单隐藏") + '</button></div></li>';
      }).join("");
    }
    query.addEventListener("input", draw);
    for (const filter of [source, effort, display]) filter.addEventListener("change", draw);
    panel.addEventListener("click", event => {
      const control = event.target.closest("[data-directory-pref]");
      if (!control) return;
      const { directoryIndex: index, directoryPref: kind } = control.dataset;
      try {
        setDisplayPreference(scope, kind, modelPreferenceId(entries[index]), control.getAttribute("aria-pressed") !== "true");
        error.textContent = "";
        draw();
        (results.querySelector(`[data-directory-index="${index}"][data-directory-pref="${kind}"]`) || query).focus();
      } catch { error.textContent = "无法保存此设备的模型显示偏好。"; }
    });
    draw();
    query.focus();
  }
  async function open(active) {
    const openedSpace = space().id;
    const rows = await call("list");
    if (!available() || space().id !== openedSpace) return;
    if (!active) return section("模型供应商", '<div class="actions">' + action("新增供应商", "new") +
      action("打开模型目录", "directory") + '</div>' +
      (rows.map(p => '<div class="op-line"><span>' + identity(p, p.name) + "<small>" +
        esc([p.enabled ? "已启用" : "已停用", providerIdentity(p).host, providerSource(p).scope, p.models.length + " 个模型"].join(" · ")) + "</small></span>" +
        action("管理", "detail", p.id) + "</div>").join("") || "<p>尚未配置供应商</p>"));
    const p = rows.find(row => row.id === active);
    if (!p) return open();
    const checks = p.checks || {};
    const probe = checks.probe;
    const probeModel = probe?.configuredModel ? " · 配置 " + probe.configuredModel : "";
    const probeUsage = probe?.code === "ok" ? " · 实际 " + (probe.actualModel || "未知") +
      " · 输入 " + tokenCount(probe.input) + " / 输出 " + tokenCount(probe.output) : "";
    section(p.name, '<div class="op-summary">' + identity(p, p.endpoint) + '<small>OpenAI 兼容聊天 · ' +
      (p.enabled ? "已启用" : "已停用") + ' · ' + (p.access === "owner" ? "仅本机所有者" : "空间可写成员") +
      ' · <span data-provider-key>' + (p.hasCredential ? "凭据已保存" : "未录入凭据") + '</span></small></div>' +
      '<div class="actions">' + action("编辑配置", "edit", p.id) + action(p.hasCredential ? "更换凭据" : "录入凭据", "credential", p.id) +
      action(p.enabled ? "停用" : "启用", "toggle", p.id) + action("删除供应商", "remove", p.id) + "</div>" +
      '<div class="op-line"><span>' + connection(checks.connect) +
      receipt("模型枚举", checks.enumerate, checks.enumerate?.code === "ok" ? " · " + checks.enumerate.count + " 个模型" : "") +
      receipt("模型实测", probe, probeModel + probeUsage) + "</span></div>" +
      '<div class="actions">' + action("测试连接", "connect", p.id) + action("发现模型", "enumerate", p.id) +
      action("手填模型", "model", p.id) + (p.models.length ? action("实测模型", "probe", p.id) +
        action("在模型目录查看", "directory", p.id) : "") + "</div>" +
      (p.models.length ? '<ul aria-label="已配置模型">' + p.models.map(m => "<li>" + identity(p, m.name, modelIdentity({ ...p, modelId: m.id }).mark) +
        '<small>' + esc([m.name !== m.id && m.id, p.name, providerSource(p).scope, providerSource(p).payer,
          !m.probe ? "未实测" : m.probe.code === "ok" ? "实测通过" : "实测失败"].filter(Boolean).join(" · ")) +
        time(m.probe) + "</small></li>").join("") + "</ul>" : "") + problem +
      btn("返回供应商列表", "ops.providers"));
  }
  async function act(name, id) {
    if (name === "ops.providers") return open();
    const op = name.slice("ops.providers-".length);
    if (op === "directory") return openDirectory(id);
    if (op === "detail") return open(id);
    const rows = op === "new" ? [] : await call("list");
    const p = rows.find(row => row.id === id);
    if (op !== "new" && !p) throw Error("供应商不存在，请返回列表");
    if (op === "new" || op === "edit")
      return section(p ? "编辑模型供应商" : "新增模型供应商",
        field("供应商名称", "name", p?.name || "") +
        select("协议", "protocol", [["openai-chat", "OpenAI 兼容聊天"]], "openai-chat") +
        field("服务地址", "endpoint", p?.endpoint || "") +
        '<small>DeepSeek 可填写 https://api.deepseek.com。更改地址会清空凭据、型号目录和验证记录。原消息保留，发送新消息前请重新选模。</small>' +
        select("调用授权", "access", [["owner", "仅本机所有者"], ["members", "空间可写成员"]], p?.access || "owner") +
        problem, async f => { const saved = await call("save", { id, ...Object.fromEntries(f) }); await load(); await open(saved); }, "保存供应商");
    if (op === "model")
      return section("手填模型", field("模型 ID", "modelId") + '<label>显示名称（可选）<input name="displayName" maxlength="100"></label>' +
        problem, async f => { await call("model", { id, ...Object.fromEntries(f) }); await load(); await open(id); }, "保存模型");
    if (op === "probe")
      return section("实测模型", select("具体模型", "modelId", p.models.map(m => [m.id, m.name]), p.models[0]?.id) +
        '<small>发送一条最小测试消息，供应商可能计费。</small>' + problem,
        async f => { await call("probe", { id, modelId: f.get("modelId") }); await load(); await open(id); }, "发送实测");
    if (op === "remove")
      return section("删除供应商", "<p>删除「" + esc(p.name) + "」及本机凭据？使用它的会话需要在新消息中重新选择模型。</p>" + problem,
        async () => { await call("remove", { id }); await load(); await open(); }, "确认删除");
    const buttons = [...document.querySelectorAll('#dialog [data-act^="ops.providers"]')];
    buttons.forEach(button => { button.disabled = true; });
    try {
      await call(op === "toggle" ? "enable" : op, { id, enabled: !p.enabled });
      await load();
      await open(id);
    } finally { buttons.forEach(button => { button.disabled = false; }); }
  }
  return { available, act };
}
