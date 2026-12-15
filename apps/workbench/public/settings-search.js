import { userError } from "./user-error.js";
import { canReleaseNetworkJob, canSetUpNetwork, networkAdmin, networkLinkActions } from "./space-network.js";

function addNetworkFields(add, state, space) {
  const network = space.network;
  if (!network) return;
  const section = "空间与组网";
  const field = (label, aliases, action, target) => add(section, "空间", label, aliases, action, target);
  field("刷新组网状态", "跨宿主 联网 在线 状态", "mesh.settings", '[data-act="mesh.refresh"]');
  if (!networkAdmin(state)) return;
  if (canSetUpNetwork(state, space)) {
    field("对端空间名片", "邀请空间 组网邀请 对端名片", "mesh.invite", '[name="peer"]');
    field("允许派单的成员", "组网派单 授权成员", "mesh.invite", '[name="member"]');
    field("来源空间邀请", "接受邀请 组网接收 项目委派", "mesh.accept", '[name="invitation"]');
    field("派出端初始执行授权", "允许指定成员派单", "mesh.invite", '[name="execute"]');
    field("派出端初始回传授权", "允许汇总回到来源话题", "mesh.invite", '[name="returns"]');
    field("接收端初始执行授权", "允许受托助手核对", "mesh.accept", '[name="execute"]');
    field("接收端初始回传授权", "允许逐单审批", "mesh.accept", '[name="returns"]');
  }
  function control(label, alias, action, id) {
    field(label, alias, "mesh.settings", '[data-act="' + action + '"][data-id="' + id + '"]');
  }
  for (const link of network.links) {
    for (const [label, action, id] of networkLinkActions(link)) {
      control(link.peer + " · " + label, label, action, id);
    }
    for (const job of link.jobs.filter(job => canReleaseNetworkJob(link, job))) {
      control(link.peer + " · " + job.ticket + " · 批准汇总回传", "批准回传", "mesh.release", link.id + ":" + job.id);
    }
  }
}

// Only register destinations backed by a control or a readable value in the workbench.
export function settingFields(state, space, hasIsland, hasProviders) {
  const fields = [];
  function add(section, scope, label, aliases, action, target, id = "") {
    fields.push({ section, scope, label, aliases, action, target, id });
  }
  const appearance = "外观", usage = "用量与费用估算", devices = "配对与设备";
  add(appearance, "此设备", "界面字号", "字体大小 文字大小 缩放 font size", "appearance", '[name="fontSize"]');
  add(appearance, "此设备", "外观主题", "深色 浅色 跟随系统 theme", "appearance", '[name="theme"]');
  add("账号与空间角色", "个人", "当前身份", "账号 登录 当前用户 account", "ops.account", "[data-account-identity]");
  add("账号与空间角色", "空间", "当前空间角色", "我的身份 所有者 访客 管理员", "ops.account", "[data-account-role]");
  if (["owner", "admin"].includes(state.actorRole)) {
    add("空间名称与说明", "空间", "空间名称", "工作区名字 workspace name", "ops.profile", '[name="name"]');
    add("空间名称与说明", "空间", "空间说明", "描述 简介 description", "ops.profile", '[name="description"]');
    for (const assistant of space.assistants.filter(a => a.engine !== "local")) {
      add("助手设置", "此空间的助手", assistant.name + " · 默认模型", "模型名称 模型设置 model " + assistant.engine,
        "agent", '[data-setting-field="assistant.defaultModel"]', assistant.id);
    }
  }
  add(usage, "空间", "用量摘要", "token 用量统计 费用 成本", "usage.open", "[data-usage-summary]");
  for (const [name, label, aliases] of [
    ["model", "模型", "model"], ["engine", "引擎", "engine"], ["task", "会话", "task"],
    ["from", "开始日期", "起始时间 from"], ["to", "结束日期", "截止时间 to"],
  ]) {
    add(usage, "个人", "按" + label + "筛选用量", aliases, "usage.filters", '[name="' + name + '"]');
  }
  add(usage, "空间", "导出用量 CSV", "下载 报表", "usage.open", '[data-act="usage.csv"]');
  add("收件箱", "个人", "收件箱关键词", "关键字 提醒 关注 通知", "mail.keywords", '[name="words"]');
  add("邀请码与有效期", "全局", "授权有效期", "到期时间 续期 激活状态", "license.open", ".license-details");
  add("空间成员", "空间", "成员列表", "身份 角色 权限", "ops.members", ".op-line");
  add("跨空间连接", "空间", "频道连接", "跨空间频道", "cross.settings", "[data-bridge-list]");
  add("MCP 工具目录", "空间", "内置工具", "插件 mcp", "tool.catalog", ".op-schedule");
  add("键盘快捷键", "全局", "键盘快捷键", "热键 快捷方式 shortcut", "key-help", "dl");
  addNetworkFields(add, state, space);
  if (state.localClient) {
    if (hasProviders && state.actorRole === "owner")
      add("模型供应商", "空间", "管理模型供应商", "DeepSeek API 密钥 模型目录 第三方 接入",
        "ops.providers", '[data-act="ops.providers-new"]');
    add("本机引擎", "此宿主", "本机引擎状态", "安装 检测 CLI", "engine.settings", "[data-engine-status]");
    add("邀请码与有效期", "全局", "兑换邀请码", "激活码", "license.open", '[name="code"]');
    add(usage, "空间", "模型费率", "价格 单价 定价", "usage.rates", '[data-act="usage.editRate"]');
    for (const [key, label] of [["input", "输入"], ["output", "输出"]]) {
      add(usage, "空间", label + "费率", label + "价格 每百万 token", "usage.editRate", '[name="' + key + '"]');
    }
    add(devices, "本机", "已连接设备", "配对状态 授权设备", "ops.devices", "[data-device-list]");
    if (hasIsland) {
      add(appearance, "本机", "显示灵动岛", "隐藏灵动岛 悬浮窗", "ops.island", '[data-act="ops.island-toggle"]');
    }
    if (state.pairingEnabled) {
      add(devices, "本机", "配对设备名称", "配对码 手机 平板 设备名", "ops.invite", '[name="label"]');
      add(devices, "本机", "配对成员身份", "配对码 手机成员", "ops.invite", '[name="member"]');
    } else {
      add(devices, "本机", "设备配对接入条件", "配对码 HTTPS 局域网", "ops.devices", "[data-pairing-requirements]");
    }
  }
  return fields;
}

export function matchSettings(fields, query) {
  const normalize = text => text.normalize("NFKC").toLowerCase().trim();
  const term = normalize(query);
  const words = term.split(/\s+/);
  return fields.filter(row => {
    const text = normalize([row.label, row.section, row.scope, row.aliases].join(" "));
    return words.every(word => text.includes(word));
  }).sort((a, b) => Number(normalize(b.label).includes(term)) -
    Number(normalize(a.label).includes(term)));
}

export function settingsNavigation({ state, space, modal, run, home, esc, btn, toast }) {
  const dialog = document.getElementById("dialog");
  const fields = () => settingFields(state(), space(), Boolean(window.dailyIslandSettings), Boolean(window.dailyDesktopKeys?.providerSettings));
  const currentQuery = () => dialog.open ? dialog.querySelector("#settingsQuery")?.value || "" : "";
  const key = row => JSON.stringify([row.action, row.id, row.target]);
  const scope = () => JSON.stringify([state().actorId, space().id]);
  let origin, draft;
  function restoreDraft() {
    if (!draft) return false;
    const { form, anchor, refresh, identity, role, scroll, contentScroll } = draft;
    draft = undefined;
    if (identity !== scope() || role !== state().actorRole) return false;
    dialog.querySelector("#dialogContent").replaceChildren(form);
    const fallback = refresh();
    const target = anchor?.isConnected ? anchor : fallback;
    target?.focus({ preventScroll: true });
    dialog.scrollTop = scroll;
    const content = form.querySelector(".assistant-content");
    if (content) {
      content.scrollTop = contentScroll;
      if (target && content.contains(target)) {
        const box = content.getBoundingClientRect(), control = target.getBoundingClientRect();
        if (control.top < box.top || control.bottom > box.bottom)
          target.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    }
    return true;
  }
  async function openFromDraft(open, anchor, refresh) {
    const form = dialog.querySelector("#modalForm");
    if (!form || !dialog.open || draft) return;
    draft = { form, anchor, refresh, identity: scope(), role: state().actorRole, scroll: dialog.scrollTop,
      contentScroll: form.querySelector(".assistant-content")?.scrollTop ?? 0 };
    try { await open(); }
    catch (error) {
      restoreDraft();
      toast(userError(error));
    }
  }
  async function openField(row, query) {
    if (!fields().some(field => key(field) === key(row))) return home(query);
    const opened = { key: key(row), query, scope: scope(), scroll: dialog.scrollTop };
    origin = opened;
    await run(row.action, row.id);
    if (origin !== opened || scope() !== opened.scope) return;
    const allowed = fields().some(field => key(field) === key(row));
    const target = allowed && dialog.querySelector(row.target);
    if (!target || target.matches(":disabled, [aria-disabled=true], [hidden]")) {
      toast("此设置已不可用，请重新选择。");
      return home(query);
    }
    if (!target.matches("input, select, textarea, button, a[href], [tabindex]")) target.tabIndex = -1;
    for (let node = target.parentElement; node && node !== dialog; node = node.parentElement)
      if (node.matches("details")) node.open = true;
    target.focus({ preventScroll: true });
    (target.closest("[data-setting-group]") || target).scrollIntoView({ block: "nearest" });
  }
  function mount(query, atHome, fromSettings = false) {
    const bar = document.createElement("div");
    bar.className = "settings-search";
    bar.innerHTML = (fromSettings ? btn("返回设置搜索", "ops.search-back", "", "textbtn") : "") +
      '<label>搜索设置<input id="settingsQuery" type="search" placeholder="字号、模型、用量、配对"></label>' +
      '<div id="settingsResults" class="op-nav" aria-label="匹配的设置"></div>';
    const anchor = dialog.querySelector(atHome ? ".op-summary" : "#modalForm > header");
    anchor.after(bar);
    const input = bar.querySelector("input"), results = bar.querySelector("#settingsResults");
    const sections = dialog.querySelector("#settingsLinks");
    let matches = [];
    function update() {
      const term = input.value.trim();
      matches = term ? matchSettings(fields(), term) : [];
      if (sections) sections.hidden = Boolean(term);
      results.innerHTML = matches.map((row, index) =>
        '<button type="button" class="btn" data-setting-result="' + index + '"><span>' +
        esc(row.label) + '</span><small>' + esc(row.scope + " · " + row.section) + '</small></button>'
      ).join("") || (term ? '<p role="status">没有匹配的设置</p><button type="button" class="btn" data-clear>清除搜索</button>' : "");
    }
    input.value = query;
    input.oninput = event => {
      // Searching does not edit the settings represented by the surrounding form.
      event.stopPropagation();
      update();
    };
    input.onfocus = update;
    results.onclick = e => {
      if (e.target.closest("[data-clear]")) {
        input.value = "";
        update();
        input.focus();
        return;
      }
      const choice = e.target.closest("[data-setting-result]");
      if (choice) openField(matches[Number(choice.dataset.settingResult)], input.value).catch(err => toast(userError(err)));
    };
    bar.onkeydown = event => {
      if (event.isComposing) return;
      const choices = [...results.querySelectorAll("button")];
      const index = choices.indexOf(event.target);
      if (event.key === "Enter" && event.target === input) {
        event.preventDefault();
        if (matches.length) choices[0].click();
      } else if (["ArrowUp", "ArrowDown"].includes(event.key) && choices.length &&
          (event.target === input || index >= 0)) {
        event.preventDefault();
        if (event.key === "ArrowUp" && index === 0) input.focus();
        else choices[event.key === "ArrowDown" ? Math.min(index + 1, choices.length - 1) :
          index < 0 ? choices.length - 1 : index - 1].focus();
      }
    };
    if (atHome) {
      update();
      const returning = origin?.scope === scope() && origin.query === query ? origin : null;
      origin = undefined;
      const index = returning ? matches.findIndex(row => key(row) === returning.key) : -1;
      const result = index >= 0 && results.querySelector(`[data-setting-result="${index}"]`);
      if (result) {
        result.focus({ preventScroll: true });
        dialog.scrollTop = returning.scroll;
      } else input.focus();
    } else if (fromSettings) {
      bar.dataset.section = "";
    }
  }
  dialog.addEventListener("cancel", event => {
    if (event.defaultPrevented) return;
    if (restoreDraft()) {
      event.preventDefault();
      return;
    }
    if (dialog.querySelector(".settings-search[data-section]")) {
      event.preventDefault();
      home(currentQuery());
    }
  });
  dialog.addEventListener("click", event => {
    if (!event.target.closest('[data-act="dismiss"]')) return;
    if (restoreDraft()) {
      event.stopPropagation();
      return;
    }
    if (!origin || !dialog.querySelector(".settings-search[data-section]")) return;
    event.stopPropagation();
    home(currentQuery()).catch(err => toast(userError(err)));
  });
  dialog.addEventListener("close", () => { if (!dialog.open) { origin = undefined; draft = undefined; } });
  function section(...args) {
    const query = currentQuery();
    const fromSettings = dialog.open && Boolean(dialog.querySelector("#settingsQuery"));
    modal(...args);
    if (draft) {
      const back = document.createElement("button");
      back.type = "button";
      back.className = "textbtn";
      back.textContent = "返回助手草稿";
      back.onclick = restoreDraft;
      dialog.querySelector("#modalForm > header").after(back);
    } else mount(query, false, fromSettings);
  }
  return { mount, section, currentQuery, openFromDraft };
}
