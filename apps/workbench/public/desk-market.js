import { portrait } from "./bot-portrait.js";
import { roles, teams, catalogRoles, installedRole } from "./market-catalog.js";
import { directoryRows } from "./market-connectors.js";
import { allowedFieldActions, fieldPermissions } from "./assistant-profile.js";
import { toolCatalog } from "./tool-catalog.js";
import { engineIdentity, identityMark, modelIdentity, sourceIdentity } from "./model-identity.js";

const engines = {
  codex: "Codex",
  claude: "Claude Code",
  kimi: "Kimi Code",
  local: "本地归档",
};
const categories = [
  [
    "communication",
    "沟通与会议",
    "slack-official feishu zoom ms365-work dingtalk wecom",
  ],
  [
    "email",
    "邮箱与日历",
    "gmail ms365 qq-mail email-imap google-calendar netease-mail",
  ],
  [
    "docs",
    "文档与网盘",
    "notion google-drive dropbox deepl tencent-docs airtable",
  ],
  [
    "project",
    "项目管理",
    "atlassian linear asana clickup feishu-project monday",
  ],
  [
    "engineering",
    "开发与运维",
    "github playwright context7 chrome-devtools gitlab sentry",
  ],
  ["design", "设计", "figma canva adobe excalidraw webflow miro"],
  [
    "search",
    "搜索与网页",
    "exa baidu-search tavily firecrawl-oauth fetch zhihu",
  ],
  ["data", "数据库", "supabase neon sqlite prisma planetscale clickhouse"],
  ["crm", "销售与客服", "salesforce hubspot apollo pipedrive clay intercom"],
  [
    "marketing",
    "营销与分析",
    "semrush dataforseo amplitude mixpanel buffer klaviyo",
  ],
  ["payments", "支付与电商", "stripe shopify alipay paypal airwallex square"],
  [
    "finance",
    "财务与行情",
    "akshare alpha-vantage crypto-com ramp brex expensify",
  ],
  ["research", "论文与研究", "consensus alphaxiv elicit scite dovetail"],
  [
    "travel",
    "地图与出行",
    "amap baidu-maps caiyun-weather tencent-maps kiwi 12306",
  ],
  [
    "utilities",
    "实用工具",
    "memory filesystem zapier make minimax sequential-thinking",
  ],
];
const recategorize = {
  shopify: "payments",
  fetch: "search",
  git: "engineering",
  calendly: "email",
  producthunt: "search",
};
const directory = directoryRows.map(
  ([id, name, group, description, auth, url]) => ({
    id,
    name,
    group:
      recategorize[id] ||
      { files: "docs", "cn-ecosystem": "travel" }[group] ||
      group,
    description,
    auth,
    url,
  }),
);
const findRole = (id) => roles.find((r) => r.id === id);
const roleShelf = [...new Set([...teams.flatMap(t => t.roleIds), ...roles.map(r => r.id)])].map(findRole);
const isMatch = (query, ...fields) =>
  fields
    .join(" ")
    .toLocaleLowerCase()
    .includes(query.trim().toLocaleLowerCase());
const builtin = [
  {
    id: "computer-use",
    name: "Computer Use",
    sub: "Windows 系统审稿",
    summary: "在桌面打开文本资料，用系统记事本编辑和比对草稿。",
    foot: "查看 Windows 审稿方式",
    glyph: "out",
  },
  {
    id: "web-data",
    name: "全网数据",
    sub: "未接入",
    summary: "社媒、电商和地图查询需要相应平台的账户与额度。",
    foot: "用量和价格",
    glyph: "globe",
  },
];
const shortNames = {
  "slack-official": "Slack",
  ms365: "Outlook",
  "ms365-work": "Microsoft Teams 与 SharePoint",
  feishu: "飞书 Feishu",
  dingtalk: "钉钉 DingTalk",
  wecom: "企业微信 WeCom",
};
const glyphs = {
  "slack-official": "✣",
  feishu: "◢",
  zoom: "▰",
  "ms365-work": "T",
  dingtalk: "ϟ",
  wecom: "◎",
  gmail: "M",
  ms365: "O",
  "qq-mail": "✉",
  "google-drive": "△",
  notion: "N",
  github: "GH",
  figma: "F",
};
const skillDefaults = [
  ["资料审校", "核对资料中的事实、日期和数字，标记来源与待确认的问题。"],
  ["会议纪要", "从会议资料提取决定、负责人和下一步，保留不同意见。"],
  ["多语言审校", "核对译文与原文的含义、术语和语气，列出需要确认的差异。"],
];

export function createMarketPages(ctx) {
  const { S, state, esc, icon, button, modal, cmd, render, toast, modelInfo } = ctx;
  const pages = new Map();
  function viewState() {
    const key = S().id + ":" + state().actorId;
    if (!pages.has(key))
      pages.set(key, {
        members: "teams",
        profileTab: "settings",
        notebook: "work",
        memberQuery: "",
        teamQuery: "",
        fold: false,
        pluginTab: "connectors",
        pluginQuery: "",
        expanded: new Set(),
      });
    return pages.get(key);
  }
  const manage = () => ["owner", "admin"].includes(state().actorRole);
  const labelFor = (c) => shortNames[c.id] || c.name;
  const b = (label, op, id = "", cls = "mk-button") =>
    button(label, op, id, cls);
  const gl = (key) => icon(key);
  function tabButton(op, key, name, count, active, panel) {
    return (
      '<button type="button" role="tab" id="mk-tab-' +
      key +
      '" aria-controls="' +
      panel +
      '" aria-selected="' +
      active +
      '" tabindex="' +
      (active ? "0" : "-1") +
      '" data-act="' +
      op +
      '" data-id="' +
      key +
      '" class="' +
      (active ? "selected" : "") +
      '">' +
      esc(name) +
      " <small>" +
      count +
      "</small></button>"
    );
  }
  document.addEventListener("keydown", (event) => {
    const current = event.target.closest?.(".mk-page [role=tab]");
    if (
      !current ||
      !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
    )
      return;
    event.preventDefault();
    const tabs = [...current.parentNode.querySelectorAll("[role=tab]")];
    const offset = event.key === "ArrowLeft" ? -1 : 1;
    const index =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? tabs.length - 1
          : (tabs.indexOf(current) + offset + tabs.length) % tabs.length;
    const next = tabs[index];
    next.click();
    document.getElementById(next.id)?.focus();
  });
  function avatar(profile, size = "") {
    return portrait(profile, size ? "mk-face big" : "mk-face");
  }
  function search(id, value, label, hint = label) {
    return (
      '<search class="mk-search" aria-label="' +
      esc(label) +
      '">' +
      gl("search") +
      '<input type="search" id="' +
      id +
      '" name="' +
      id +
      '" aria-label="' +
      esc(label) +
      '" placeholder="' +
      esc(hint) +
      '" value="' +
      esc(value) +
      '" autocomplete="off" autocapitalize="none" spellcheck="false"></search>'
    );
  }
  function sideRow(title, desc, glyph, op, id = "", selected = false) {
    return b(
      '<span class="mk-side-glyph">' +
        gl(glyph) +
        '</span><span class="mk-copy"><strong>' +
        esc(title) +
        "</strong><small>" +
        esc(desc) +
        "</small></span>",
      op,
      id,
      "mk-side-row" + (selected ? " selected" : ""),
    );
  }
  function roster() {
    const v = viewState(),
      s = S();
    const agents = s.assistants.filter((a) =>
      isMatch(v.memberQuery, a.name, a.role),
    );
    const people = (s.members || []).filter((m) =>
      isMatch(v.memberQuery, m.name),
    );
    return (
      '<button class="mk-fold" type="button" data-act="market.fold" aria-expanded="' +
      !v.fold +
      '">' +
      (v.fold ? "›" : "⌄") +
      " 助手 " +
      agents.length +
      "</button>" +
      (!v.fold
        ? agents
            .map((a) =>
              b(
                avatar(a, "big") +
                  '<span class="mk-copy"><strong>' +
                  esc(a.name) +
                  "</strong><small>" +
                  esc(a.role) +
                  "</small></span>",
                "market.assistant",
                a.id,
                "mk-side-row" + (v.members === a.id ? " selected" : ""),
              ),
            )
            .join("")
        : "") +
      (people.length
        ? '<h3 class="mk-roster-label">成员 ' +
          people.length +
          "</h3>" +
          people
            .map((m) =>
              sideRow(
                m.name,
                { admin: "管理员", member: "协作者", viewer: "访客" }[m.role] ||
                  "",
                "user",
                "market.person",
                m.id,
              ),
            )
            .join("")
        : "")
    );
  }
  function side(view) {
    if (view !== "members") return "";
    const v = viewState();
    return (
      ctx.sideHead("成员", "") +
      '<div class="mk-sidebar">' +
      search("mkMemberSearch", v.memberQuery, "搜索助手和成员") +
      sideRow(
        "现在",
        "谁在做什么",
        "bolt",
        "market.members",
        "now",
        v.members === "now",
      ) +
      sideRow(
        "助手市场",
        teams.length + " 个助手团 · " + roles.length + " 个助手",
        "grid",
        "market.members",
        "teams",
        ["teams", "roles"].includes(v.members),
      ) +
      (state().actorRole !== "viewer" ? sideRow("新建协作群", "选助手、定总控、邀请同事", "members", "crew-create") : "") +
      (manage()
        ? sideRow("新建助手", "自定义模型与能力", "plus", "agent")
        : "") +
      (state().localClient
        ? sideRow("邀请同事", "设置成员身份并配对设备", "agents", "ops.members")
        : "") +
      '<div id="mkRoster">' +
      roster() +
      "</div></div>"
    );
  }
  function installButton(kind, id) {
    const list = catalogRoles(kind, id);
    if (list.every((r) => installedRole(S(), r)))
      return '<span class="mk-installed">' + gl("check") + "已添加</span>";
    return manage()
      ? b("添加", "market.install", kind + ":" + id, "mk-add")
      : "";
  }
  function teamCard(team) {
    return (
      '<article class="mk-team"><header>' +
      b(esc(team.name), "market.team", team.id, "mk-title-link") +
      "<small>" +
      team.roleIds.length +
      " 个助手</small></header><p>" +
      esc(team.description) +
      '</p><div class="mk-team-roles">' +
      team.roleIds
        .map((key) => {
          const role = findRole(key);
          return b(
            avatar(role) +
              "<strong>" +
              esc(role.name) +
              "</strong><span>" +
              esc(role.role) +
              "</span>" +
              (installedRole(S(), role) ? "<small>已有</small>" : ""),
            "market.role",
            key,
            "mk-role-line",
          );
        })
        .join("") +
      "</div><footer>" +
      (state().actorRole !== "viewer" && team.roleIds.every(key => installedRole(S(),findRole(key)))
        ? b("用这个团队建群", "crew-create", team.id, "btn") : "<small>空间助手团</small>") +
      installButton("team", team.id) +
      "</footer></article>"
    );
  }
  function roleCard(role) {
    return (
      '<article class="mk-team mk-role-card"><header>' +
      avatar(role) +
      " " +
      b(esc(role.name), "market.role", role.id, "mk-title-link") +
      "</header><p>" +
      esc(role.role) +
      "</p><footer>" +
      installButton("role", role.id) +
      "</footer></article>"
    );
  }
  function offers() {
    const v = viewState();
    const cards =
      v.members === "roles"
        ? roleShelf
            .filter((r) => isMatch(v.teamQuery, r.name, r.role,
              ...teams.filter(t => t.roleIds.includes(r.id)).map(t => t.name)))
            .map(roleCard)
        : teams
            .filter((t) =>
              isMatch(
                v.teamQuery,
                t.name,
                t.description,
                ...t.roleIds.map((k) => findRole(k).name),
              ),
            )
            .map(teamCard);
    return cards.join("") || '<p class="mk-empty">没有匹配的助手或团队</p>';
  }
  function memberMain() {
    const v = viewState();
    if (v.members === "now") {
      const tasks = S().tasks.filter((t) =>
        ["queued", "running", "waiting", "review", "paused"].includes(t.status),
      );
      return (
        '<section class="mk-page scrollarea"><h1>现在</h1><h2>谁在做什么</h2>' +
        (tasks.length
          ? tasks
              .map((t) =>
                sideRow(
                  t.title,
                  S().assistants.find((a) => a.id === t.assistant)?.name || "",
                  "tasks",
                  "task",
                  t.id,
                ),
              )
              .join("")
          : '<p class="mk-empty">还没有正在跟进的工作</p>') +
        "</section>"
      );
    }
    const a = S().assistants.find((a) => a.id === v.members);
    if (a) {
      const room = S().channels.find((c) => c.assistantId === a.id);
      const tasks = S().tasks.filter((t) => t.assistant === a.id && t.versions?.length);
      const history = [...(a.profileHistory || [])].reverse();
      const notes = [
        ["work", "做过的", tasks.length], ["lessons", "学到的", a.lessons ? 1 : 0],
        ["background", "背景", a.memory ? 1 : 0], ["changes", "配置记录", history.length],
      ];
      const tabs = (op, rows, selected, panel) => '<div role="tablist" class="mk-switch" aria-label="' +
        (op === "market.profile" ? "助手页面" : "助手笔记") + '">' +
        rows.map(([key, title, count]) => tabButton(op, key, title, count ?? "", key === selected, panel)).join("") + '</div>';
      const stages = { ready:"待启动", running:"执行中", queued:"已排队", waiting:"等待答复", failed:"执行失败", paused:"已暂停", review:"待验收", accepted:"已验收", archived:"已归档" };
      let feed;
      if (v.notebook === "work") feed = tasks.map((t) =>
        sideRow(t.title, [stages[t.status] || t.status, t.versions?.length ? "第 " + t.versions.length + " 稿" : ""].filter(Boolean).join(" · "), "tasks", "task", t.id)).join("");
      else if (v.notebook === "changes") feed = history.map((e) => {
        const who = e.actorId === "owner" ? "空间所有者" : S().members?.find((m) => m.id === e.actorId)?.name || "历史成员";
        return '<p><strong>v' + Number(e.revision) + ' · ' + esc(e.fields.join("、")) +
          '</strong><br><small>' + esc(who + " · " + new Date(e.at).toLocaleString()) + '</small></p>';
      }).join("");
      else {
        const body = v.notebook === "lessons" ? a.lessons : a.memory;
        feed = body ? '<p class="mk-notetext">' + esc(body) + '</p>' : "";
      }
      const settingRow = (label, value, mark) => '<div><dt>' + esc(label) + '</dt><dd>' +
        (mark === undefined ? esc(value) : '<span class="model-provider-identity">' + identityMark(mark) + esc(value) + '</span>') + '</dd></div>';
      const execution = engineIdentity(a.modelSelection?.engine || a.engine);
      const selected = a.modelSelection && modelInfo?.(a.modelSelection);
      const origin = sourceIdentity(selected?.row, a.modelSelection);
      const permissions = Object.entries(fieldPermissions).map(([key, name]) =>
        settingRow(name, allowedFieldActions(a).includes(key) ? "允许" : "关闭")).join("");
      const tools = toolCatalog.filter((tool) => S().toolbox?.[tool.id]?.assistants.includes(a.id));
      const skills = (S().skills || []).filter((skill) => a.skillIds?.includes(skill.id)).map((skill) => skill.versions.at(-1).name);
      const chosen = v.profileTab;
      return (
        '<section class="mk-page scrollarea mk-bot"><header class="mk-profile">' +
        avatar(a, "big") +
        "<h1>" +
        esc(a.name) +
        "</h1>" +
        '<div class="mk-controls">' +
        (room ? b("发私信", "room", room.id) : "") +
        (manage() ? b("编辑助手", "agent", a.id) : "") +
        "</div></header>" + tabs("market.profile", [["settings","设置"],["activity","动态"]], chosen, "mkProfilePanel") +
        '<section role="tabpanel" id="mkProfilePanel" aria-labelledby="mk-tab-' + chosen + '">' +
        (chosen === "settings" ?
          '<h2>职责</h2><p class="mk-notetext">' + esc(a.role) + '</p><div class="mk-bot-settings">' +
          '<section><h2>模型与能力</h2><dl>' + settingRow("执行引擎", execution.label, execution.mark) +
          (a.engine === "local" ? "" : a.modelSelection
            ? settingRow("默认模型", (selected?.row?.displayName || "已选模型") + (selected?.invalid ? " · 不可用" : ""), modelIdentity(selected?.row).mark) +
              (a.modelSelection.effort ? settingRow("推理强度", a.modelSelection.effort) : "") +
              (origin.label ? settingRow("费用来源", [origin.label, origin.payer].filter(Boolean).join(" · ")) : "")
            : settingRow("模型", a.model || "引擎默认") + settingRow("推理强度", a.effort || "引擎默认")) +
          settingRow("技能", skills.join("、") || "未选择技能") + settingRow("已绑定的资料工具", tools.map((tool) => tool.name).join("、") || "未绑定") +
          '</dl></section><section><h2>现场操作权限</h2><dl>' + permissions + '</dl>' +
          (a.engine === "local" ? '<p>本地归档仅整理资料。切换到智能引擎后使用这些授权。</p>' : "") + '</section></div>' :
          '<h2>笔记</h2>' + tabs("market.notebook", notes, v.notebook, "mkNotebook") +
          '<div id="mkNotebook" role="tabpanel" aria-labelledby="mk-tab-' + v.notebook + '">' +
          (feed || '<p class="mk-empty">暂无可见记录</p>') + "</div>") + "</section></section>"
      );
    }
    return (
      '<section class="mk-page scrollarea"><h1>助手市场</h1><div class="mk-topbar"><div class="mk-switch" role="tablist" aria-label="助手市场">' +
      tabButton(
        "market.members",
        "teams",
        "助手团",
        teams.length,
        v.members !== "roles",
        "mkOffers",
      ) +
      tabButton(
        "market.members",
        "roles",
        "单个助手",
        roles.length,
        v.members === "roles",
        "mkOffers",
      ) +
      "</div>" +
      search("mkTeamSearch", v.teamQuery, "搜索助手、团队") +
      "</div>" +
      (manage()
        ? '<div class="mk-build">没有找到想要的助手吗？ ' +
          b("自己建一个", "agent", "", "mk-link") +
          "</div>"
        : "") +
      '<div class="mk-team-grid" role="tabpanel" aria-labelledby="mk-tab-' +
      (v.members === "roles" ? "roles" : "teams") +
      '" id="mkOffers">' +
      offers() +
      "</div></section>"
    );
  }
  function brand(c) {
    const text =
      glyphs[c.id] ||
      Array.from(labelFor(c))
        .slice(0, /^[A-Za-z]/.test(labelFor(c)) ? 2 : 1)
        .join("");
    return (
      '<span aria-hidden="true" class="mk-brand mk-brand-' +
      esc(c.id) +
      '">' +
      esc(text) +
      "</span>"
    );
  }
  const supported = c => c.auth === "open" && c.url;
  const capability = c => c.id === "slack-official" || /slack/i.test(c.name)
    ? "通过匿名只读 MCP 网关查询 Slack，不能发送消息或修改频道。"
    : "仅可通过匿名只读 MCP 服务查询，不能写入或发送。";
  function connectorCard(c) {
    const linked = (S().connectors || []).find(
      (x) => (x.url === c.url && c.url) || x.name === labelFor(c),
    );
    return (
      '<article class="mk-connector">' +
      brand(c) +
      b(
        "<strong>" +
          esc(labelFor(c)) +
          "</strong><small>" +
          esc(capability(c)) +
          "</small><small>" + esc(linked ? "已配置 · 可检查只读工具" :
            c.auth === "open" && c.url ? "可配置只读服务" : "需提供允许匿名只读访问的 MCP 服务地址") +
          "</small>",
        "market.connector",
        c.id,
        "mk-copy mk-card-link",
      ) +
      (linked && state().localClient
        ? b("浏览工具", "ext.list", linked.id)
        : b(state().localClient ? "配置" : "详情", "market.connector", c.id)) +
      "</article>"
    );
  }
  function section(title, items, count = items.length, extra = "") {
    return (
      '<section class="mk-group"><header><h3>' +
      esc(title) +
      " <small>" +
      count +
      "</small></h3>" +
      extra +
      '</header><div class="mk-plugin-grid">' +
      items.join("") +
      "</div></section>"
    );
  }
  function connectors(v) {
    const q = v.pluginQuery, mode = v.accessFilter || "all";
    const enabled = key => mode === "all" || mode === key;
    const tabs = '<div class="mk-tabs" aria-label="接入状态">' +
      [["all","全部"],["saved","已配置"],["setup","需配置"],["compatible","仅兼容"],["builtin","内置"]]
        .map(([key,label])=>b(label,"market.access",key,mode === key ? "mk-link active" : "mk-link")
          .replace("<button ", '<button aria-pressed="' + (key === mode) + '" ')).join("") + "</div>";
    const built = builtin
      .filter((x) => enabled("builtin") && isMatch(q, x.name, x.summary))
      .map(
        (x) =>
          '<article class="mk-built"><div><span class="mk-brand">' +
          gl(x.glyph) +
          '</span><div class="mk-copy"><strong>' +
          x.name +
          " <small>内置</small></strong><small>" +
          x.sub +
          "</small><small>" +
          x.summary +
          "</small></div></div>" +
          b(x.foot + "　›", "market.builtin", x.id, "mk-foot") +
          "</article>",
      );
    const saved = (state().localClient ? S().connectors || [] : [])
      .filter((x) => enabled("saved") && isMatch(q, x.name, x.url))
      .map(
        (x) =>
          '<article class="mk-connector"><div class="mk-copy"><strong>' +
          esc(x.name) +
          "</strong><small>" +
          esc(x.url) +
          "</small></div>" +
          b("浏览工具", "ext.list", x.id) +
          b("移除", "ext.remove", x.id) +
          "</article>",
      );
    const groups = categories
      .map(([group, label, order]) => {
        const ids = order.split(" ");
        const list = directory
          .filter(
            (c) =>
              c.group === group && enabled(supported(c) ? "setup" : "compatible") &&
              isMatch(q, label, labelFor(c), c.description, c.name),
          )
          .sort((a, b) => {
            const rank = (c) => (ids.includes(c.id) ? ids.indexOf(c.id) : 100);
            return (
              rank(a) - rank(b) ||
              labelFor(a).localeCompare(labelFor(b), "zh-CN")
            );
          });
        if (!list.length) return "";
        const expanded = v.expanded.has(group);
        const more =
          !q && list.length > 6
            ? b(
                expanded ? "收起" : "全部 " + list.length + " ›",
                "market.expand",
                group,
                "mk-link",
              )
            : "";
        return section(
          label,
          (q || expanded ? list : list.slice(0, 6)).map(connectorCard),
          list.length,
          more,
        );
      })
      .join("");
    return tabs + (
      (saved.length ? section("已配置的服务", saved) : "") +
        (built.length ? section("内置", built) : "") +
        (groups
          ? '<div class="mk-dir-heading"><h2>可查阅的接入方式 <small>' +
            directory.filter((c) => enabled(supported(c) ? "setup" : "compatible") &&
              isMatch(
                q,
                c.name,
                labelFor(c),
                c.description,
                categories.find(([g]) => g === c.group)?.[1],
              ),
            ).length +
            "</small></h2></div>" +
            groups
          : "") || '<p class="mk-empty">没有匹配的连接器</p>'
    );
  }
  function otherPlugins(v) {
    const q = v.pluginQuery;
    if (v.pluginTab === "skills") {
      const skills = (S().skills || [])
        .map((s) => ({ id: s.id, ...s.versions.at(-1) }))
        .filter((s) => isMatch(q, s.name, s.body));
      const presets = skillDefaults.filter(
        ([name, body]) =>
          isMatch(q, name, body) &&
          !(S().skills || []).some((s) => s.versions.at(-1).name === name),
      );
      return (
        (manage()
          ? '<div class="mk-controls">' +
            b("新建或导入技能", "rules.edit") +
            "</div>"
          : "") +
        section(
          "空间技能",
          skills.map(
            (s) =>
              '<article class="mk-connector"><div class="mk-copy"><strong>' +
              esc(s.name) +
              "</strong><small>v" +
              s.version +
              "</small></div>" +
              b("详情", "rules.detail", s.id) +
              (manage() ? b("分配助手", "rules.bind", s.id) : "") +
              "</article>",
          ),
        ) +
        (presets.length
          ? section(
              "可以添加",
              presets.map(
                ([name, body]) =>
                  '<article class="mk-connector"><div class="mk-copy"><strong>' +
                  esc(name) +
                  "</strong><small>" +
                  esc(body) +
                  "</small></div>" +
                  (manage() ? b("添加", "market.skill", name) : "") +
                  "</article>",
              ),
            )
          : "")
      );
    }
    if (v.pluginTab === "cli") {
      const list = Object.entries(engines).filter(
        ([key, name]) => key !== "local" && isMatch(q, key, name),
      );
      return section(
        "本机引擎",
        list.map(
          ([id, name]) =>
            '<article class="mk-connector"><span class="mk-brand">›_</span><div class="mk-copy"><strong>' +
            name +
            "</strong><small>" +
            (state().engines[id] ? "已检测到客户端" : "未检测到客户端") +
            "</small></div>" +
            b("详情", "market.engine", id) +
            "</article>",
        ),
      );
    }
    const tools = toolCatalog.filter((t) =>
      isMatch(q, t.name, t.description, "文档处理"),
    );
    const canInstallPack =
      manage() && toolCatalog.some((t) => !S().toolbox?.[t.id]);
    return tools.length
      ? section(
          "文档处理工具包",
          tools.map((t) => {
            const installed = S().toolbox?.[t.id];
            return (
              '<article class="mk-connector"><span class="mk-brand">' +
              gl("docs") +
              '</span><div class="mk-copy"><strong>' +
              esc(t.name) +
              "</strong><small>" +
              esc(t.description) +
              "</small></div>" +
              (manage()
                ? b(installed ? "管理" : "安装", "market.tool", t.id)
                : "") +
              "</article>"
            );
          }),
          tools.length,
          canInstallPack ? b("安装整包", "market.pack") : "",
        )
      : '<p class="mk-empty">没有匹配的工具</p>';
  }
  function pluginMain() {
    const v = viewState(),
      skillNames = new Set([
        ...(S().skills || []).map((s) => s.versions.at(-1).name),
        ...skillDefaults.map(([name]) => name),
      ]);
    return (
      '<section class="mk-page mk-plugins scrollarea"><div class="mk-plugin-body"><h1>插件</h1><div class="mk-topbar">' +
      search(
        "mkPluginSearch",
        v.pluginQuery,
        "搜索插件",
        "搜索，例如 Zoom、邮箱、日历、飞书",
      ) +
      (state().localClient ? b("手动添加　⌄", "market.manual") : "") +
      '</div><div class="mk-tabs" role="tablist" aria-label="插件的种类">' +
      [
        ["connectors", "连接器", directory.length + builtin.length],
        ["skills", "技能", skillNames.size],
        ["cli", "命令行", 3],
        ["packs", "插件包", 1],
      ]
        .map(([key, name, n]) =>
          tabButton(
            "market.pluginTab",
            key,
            name,
            n,
            key === v.pluginTab,
            "mkDirectory",
          ),
        )
        .join("") +
      '</div><div role="tabpanel" aria-labelledby="mk-tab-' +
      v.pluginTab +
      '" id="mkDirectory">' +
      (v.pluginTab === "connectors" ? connectors(v) : otherPlugins(v)) +
      "</div></div></section>"
    );
  }
  function main(view) {
    return view === "members"
      ? memberMain()
      : view === "plugins"
        ? pluginMain()
        : "";
  }
  function setupConnector(c) {
    const authNote =
      {
        oauth: "原服务使用 OAuth 授权。",
        apikey: "原服务要求 API 凭据。",
        local: "需要本地提供方。",
      }[c.auth] || "";
    const canConnect = state().localClient;
    const value = c.auth === "open" ? c.url : "";
    const notes =
      authNote +
      (authNote
        ? " 本版支持已配置的匿名只读 MCP 网关。"
        : " 可连接兼容的只读 MCP 服务。");
    modal(
      labelFor(c),
      "<p>" +
        esc(capability(c)) +
        "</p><p>" +
        esc(notes) +
        "</p>" +
        (canConnect
          ? '<label for="mkEndpoint">Streamable HTTP 地址</label><input id="mkEndpoint" name="url" type="url" autocomplete="off" autocapitalize="none" spellcheck="false" required value="' +
            esc(value) +
            '" placeholder="https://…/mcp">'
          : ""),
      canConnect
        ? async (f) => {
            await cmd("connector.add", {
              name: labelFor(c),
              url: f.get("url"),
            });
            toast("已保存 MCP 服务配置");
          }
        : null,
      "保存配置",
    );
  }
  async function act(op, id) {
    if (!op.startsWith("market.")) return;
    const v = viewState();
    switch (op) {
      case "market.members":
      case "market.assistant":
        v.members = id;
        v.profileTab = "settings";
        v.notebook = "work";
        render();
        return;
      case "market.profile":
        v.profileTab = id;
        render();
        return;
      case "market.notebook":
        v.notebook = id;
        render();
        return;
      case "market.person": {
        const m = S().members?.find((x) => x.id === id);
        if (m)
          modal(
            m.name,
            "<p>" +
              esc(
                { member: "协作者", viewer: "访客", admin: "管理员" }[m.role] ||
                  m.role,
              ) +
              "</p>",
          );
        return;
      }
      case "market.fold":
        v.fold = !v.fold;
        render();
        return;
      case "market.team": {
        const team = teams.find((t) => t.id === id);
        if (team) modal(team.name, teamCard(team));
        return;
      }
      case "market.role": {
        const role = findRole(id);
        if (role) modal(role.name, roleCard(role));
        return;
      }
      case "market.install": {
        const [kind, key] = id.split(":"),
          list = catalogRoles(kind, key),
          pending = list.filter((r) => !installedRole(S(), r));
        if (!manage() || !pending.length) return;
        const title = (kind === "team" ? teams : roles).find(
          (x) => x.id === key,
        ).name;
        const space = S().id;
        const available = Object.entries(engines).filter(
          ([key]) => state().engines[key],
        );
        modal(
          "添加" + title,
          "<p>将加入此空间：" +
            pending.map((r) => esc(r.name)).join("、") +
            '</p><p>本地归档只整理材料。分析需要可用模型，派卡和提交提案还需单独授权。</p><label for="mkEngine">助手引擎</label><select name="engine" id="mkEngine">' +
            available
              .map(([k, n]) => '<option value="' + k + '">' + n + "</option>")
              .join("") +
            "</select>",
          async (f) => {
            await cmd("assistant.installMarket", {
              space,
              kind,
              id: key,
              engine: f.get("engine"),
            });
            toast("助手已加入空间");
          },
          "添加到空间",
        );
        return;
      }
      case "market.pluginTab":
        v.pluginTab = id;
        render();
        return;
      case "market.access":
        v.accessFilter = id;
        render();
        return;
      case "market.expand":
        if (v.expanded.has(id)) v.expanded.delete(id);
        else v.expanded.add(id);
        render();
        return;
      case "market.connector": {
        const c = directory.find((c) => c.id === id);
        if (c) setupConnector(c);
        return;
      }
      case "market.builtin": {
        const x = builtin.find((x) => x.id === id);
        if (x)
          modal(
            x.name,
            "<p>" +
              x.summary +
              "</p><p>" +
              (id === "web-data"
                ? "此版本没有该平台的授权和计费服务。"
                : "在 Windows 桌面资料库打开文本，选择系统记事本审稿，保存后可比对与提交新版本。通用浏览器和系统控制尚未接入。") +
              "</p>",
          );
        return;
      }
      case "market.manual":
        modal(
          "手动添加",
          '<div class="mk-controls">' +
            b("添加 MCP 服务", "ext.add") +
            b("新建或导入技能", "rules.edit") +
            "</div>",
        );
        return;
      case "market.engine":
        modal(
          engines[id],
          "<p>" +
            (state().engines[id]
              ? "宿主已检测到该客户端。"
              : "宿主尚未检测到该客户端。") +
            " 选择或编辑助手时可设置引擎、模型与推理档位。登录由相应的本机客户端处理。</p>",
        );
        return;
      case "market.pack":
        if (manage()) {
          await cmd("tool.installPack", { pack: "documents" });
          toast("文档处理工具包已安装");
        }
        return;
      case "market.tool":
        if (!S().toolbox?.[id]) {
          await cmd("tool.install", { tool: id });
          toast("已安装");
          return;
        }
        modal(
          toolCatalog.find((t) => t.id === id).name,
          '<div class="mk-controls">' +
            b("试用", "tool.try", id) +
            b("配置助手", "tool.bind", id) +
            b("卸载", "tool.remove", id) +
            "</div>",
        );
        return;
      case "market.skill": {
        const preset = skillDefaults.find(([name]) => name === id);
        if (preset && manage()) {
          await cmd("skill.create", { name: preset[0], body: preset[1] });
          toast("已添加工作技能");
        }
        return;
      }
    }
  }
  function input(target) {
    const v = viewState();
    if (target.id === "mkTeamSearch") {
      v.teamQuery = target.value;
      document.getElementById("mkOffers").innerHTML = offers();
      return true;
    }
    if (target.id === "mkMemberSearch") {
      v.memberQuery = target.value;
      document.getElementById("mkRoster").innerHTML = roster();
      return true;
    }
    if (target.id === "mkPluginSearch") {
      v.pluginQuery = target.value;
      document.getElementById("mkDirectory").innerHTML =
        v.pluginTab === "connectors" ? connectors(v) : otherPlugins(v);
      return true;
    }
    return false;
  }
  return { side, main, act, input };
}
