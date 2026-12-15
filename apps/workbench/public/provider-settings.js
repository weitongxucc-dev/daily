import { identityMark, modelIdentity, providerIdentity, sourceIdentity } from "./model-identity.js";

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
  async function open(active) {
    const openedSpace = space().id;
    const rows = await call("list");
    if (!available() || space().id !== openedSpace) return;
    if (!active) return section("模型供应商", action("新增供应商", "new") +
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
      action("手填模型", "model", p.id) + (p.models.length ? action("实测模型", "probe", p.id) : "") + "</div>" +
      (p.models.length ? '<ul aria-label="已配置模型">' + p.models.map(m => "<li>" + identity(p, m.name, modelIdentity({ ...p, modelId: m.id }).mark) +
        '<small>' + esc([m.name !== m.id && m.id, p.name, providerSource(p).scope, providerSource(p).payer,
          !m.probe ? "未实测" : m.probe.code === "ok" ? "实测通过" : "实测失败"].filter(Boolean).join(" · ")) +
        time(m.probe) + "</small></li>").join("") + "</ul>" : "") + problem +
      btn("返回供应商列表", "ops.providers"));
  }
  async function act(name, id) {
    if (name === "ops.providers") return open();
    const op = name.slice("ops.providers-".length);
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
