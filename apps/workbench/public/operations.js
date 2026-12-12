import { settingsNavigation } from "./settings-search.js";
import { providerSettings } from "./provider-settings.js";
const roles = {
  viewer: "访客",
  member: "协作者",
  admin: "管理员",
  owner: "所有者",
};
const dt = (ms) => {
  const date = new Date(ms);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};
export function operationsUI({
  state,
  run,
  space,
  esc,
  btn,
  modal,
  cmd,
  load,
  toast,
  field,
  select,
  head,
  empty,
  date,
  goTask,
}) {
  const local = () => state().localClient;
  const manages = () => ["owner", "admin"].includes(state().actorRole);
  const memberName = (id) =>
    id === "owner"
      ? "本机所有者"
      : space().members?.find((m) => m.id === id)?.name || "已移除成员";
  async function post(path, params) {
    const r = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(params),
    });
    const data = await r.json();
    if (!r.ok) throw Error(data.error);
    return data;
  }
  const navigation = settingsNavigation({ state, space, modal, run, home: settings, esc, btn, toast });
  const section = navigation.section;
  const providers = providerSettings({ state, space, section, esc, btn, field, select, load });
  async function settings(query = navigation.currentQuery()) {
    const s = space(),
      role = state().actorRole;
    const island = local() && window.dailyIslandSettings;
    const islandEnabled = island ? await island.visible() : undefined;
    modal(
      "工作空间设置",
      '<div class="op-summary"><b>' +
        esc(s.name) +
        "</b><small>" +
        esc(roles[role] || role) +
        " · " +
        esc(state().timezone || "本机时间") +
        "</small><p>" +
        esc(s.description || "") +
        "</p></div>" +
        '<div class="op-nav" id="settingsLinks">' +
        (manages() ? btn("空间名称与说明", "ops.profile") : "") +
        btn("空间成员", "ops.members") +
        btn("用量与费用估算","usage.open") +
        btn("空间与组网", "mesh.settings") + btn("跨空间连接", "cross.settings") +
        btn("MCP 工具目录","tool.catalog") +
        (local() && window.dailyDesktopKeys?.transcription ? btn("本地转写设置", "asr.setup") : "") +
        (local() ? btn("配对与设备", "ops.devices") : "") +
        btn("邀请码与有效期", "license.open") +
        btn("外观与引擎", "appearance") +
        (providers.available() ? btn("模型供应商", "ops.providers") : "") +
        btn("键盘快捷键", "key-help") +
        (typeof islandEnabled === "boolean"
          ? btn(islandEnabled ? "隐藏灵动岛" : "显示灵动岛", "ops.island-toggle", islandEnabled ? "off" : "on")
          : "") +
        '</div>',
    );
    navigation.mount(query, true);
  }
  function reflectPermissions(container) {
    if (!state() || state().localClient) return;
    const role = state().actorRole;
    const guest = role === "viewer",
      admin = role === "admin" || role === "owner";
    const localActions = [
      "repository",
      "detachRepo",
      "ops.member",
      "ops.remove",
      "ops.devices",
      "ops.invite",
      "ops.revoke",
    ];
    const managesContent = [
      "agent",
      "channel",
      "publish",
      "revoke",
      "ops.profile",
      "ops.schedule",
      "ops.pause",
      "ops.resume",
      "ops.delete",
      "ops.run",
    ];
    const writes = [
      "assign",
      "convert",
      "reply",
      "pin",
      "fork",
      "branch",
      "restore",
      "accept",
      "pause",
      "resume",
      "archive",
      "prioritize",
      "revise",
      "answer",
      "import",
      "newdoc",
      "session-up",
      "session-down",
      "session-recall",
      "session-jump",
      "session-hold",
      "session-model",
      "mail.react",
      "mail.forward",
      "human-step",
    ];
    for (const b of container.querySelectorAll("button[data-act]")) {
      const action = b.dataset.act;
      if (
        localActions.includes(action) ||
        (!admin &&
          (managesContent.includes(action) ||
            action.startsWith("skill.") ||
            action.startsWith("release."))) ||
        (guest && writes.includes(action))
      ) {
        b.disabled = true;
        b.title = "当前成员没有此操作权限";
      }
    }
    if (guest)
      for (const form of container.querySelectorAll("#composer,#noteform")) {
        form.innerHTML = "<small>当前以访客身份浏览空间。</small>";
      }
  }
  function members() {
    const s = space();
    section(
      "空间成员",
      '<div class="op-line"><b>本机所有者</b><span>所有者</span></div>' +
        (s.members || [])
          .map(
            (m) =>
              '<div class="op-line"><b>' +
              esc(m.name) +
              "</b><span>" +
              roles[m.role] +
              "</span>" +
              (local()
                ? btn("编辑", "ops.member", m.id) +
                  btn("移除", "ops.remove", m.id)
                : "") +
              "</div>",
          )
          .join("") +
        (local()
          ? "<footer>" +
            btn("添加成员", "ops.member", "", "btn primary") +
            "</footer>"
          : ""),
    );
  }
  function member(id) {
    const m = (space().members || []).find((m) => m.id === id);
    const choices = [
      ["viewer", "浏览频道、文件与任务进展"],
      ["member", "发送消息、派单、答复和验收"],
      ["admin", "另可管理助手、频道、自动化与发布"],
    ];
    section(
      m ? "编辑成员" : "添加成员",
      field("显示名称", "name", m?.name || "") +
        '<fieldset class="op-roles"><legend>空间权限</legend>' +
        choices
          .map(
            ([key, label]) =>
              '<label><input type="radio" name="role" value="' +
              key +
              '" ' +
              ((m?.role || "member") === key ? "checked" : "") +
              "><span><b>" +
              roles[key] +
              "</b><small>" +
              label +
              "</small></span></label>",
          )
          .join("") +
        "</fieldset>",
      async (f) => {
        await cmd("member.save", {
          id,
          name: f.get("name"),
          role: f.get("role"),
        });
        members();
      },
    );
  }
  async function devices() {
    const s = space(),
      response = await fetch("/api/devices?space=" + s.id),
      data = await response.json();
    if (!response.ok) throw Error(data.error);
    section(
      "配对与设备",
      "<h3 data-device-list>已连接设备</h3>" +
        (data.devices.length
          ? data.devices
              .map(
                (d) =>
                  '<div class="op-line"><div><b>' +
                  esc(d.label) +
                  "</b><small>" +
                  esc(memberName(d.member)) +
                  " · 有效至 " +
                  date(d.expires) +
                  "</small></div>" +
                  btn("撤销访问", "ops.revoke", d.id) +
                  "</div>",
              )
              .join("")
          : "<p>当前空间没有已配对的设备。</p>") +
        (data.enabled
          ? "<footer>" +
            btn("配对新设备", "ops.invite", "", "btn primary") +
            "</footer>"
          : "<p data-pairing-requirements>局域网 HTTPS 未启用。在宿主配置 TLS 证书和局域网地址后，可在这里签发配对码。</p>"),
    );
  }
  function scheduleView() {
    const s = space();
    return (
      head(
        "自动化",
        "触发时间以宿主时区 " + (state().timezone || "本地时间") + " 为准",
        manages() ? btn("创建定时任务", "ops.schedule", "", "btn primary") : "",
      ) +
      '<div class="scrollarea listing">' +
      (s.schedules.length
        ? s.schedules
            .map((j) => {
              const history = j.runs?.length ?? (j.lastTask ? 1 : 0),
                a = s.assistants.find((a) => a.id === j.assistant),
                r = s.channels.find((r) => r.id === j.channel);
              return (
                '<article class="op-schedule"><div class="cardtop"><b>' +
                esc(a?.name) +
                '</b><span class="status ' +
                (j.active ? "running" : "paused") +
                '">' +
                (j.active ? "已启用" : "未启用") +
                "</span></div><h3>" +
                esc(j.prompt) +
                "</h3><small>" +
                esc(r?.name) +
                " · " +
                esc(
                  j.cron
                    ? "Cron " + j.cron
                    : j.minutes
                      ? "每 " + j.minutes + " 分钟"
                      : "单次",
                ) +
                (j.active ? " · 下次 " + date(j.at) : "") +
                '</small><div class="actions">' +
                btn("运行记录 (" + history + ")", "ops.history", j.id) +
                (manages()
                  ? btn("立即执行", "ops.run", j.id) +
                    btn("编辑", "ops.schedule", j.id) +
                    btn(
                      j.active ? "暂停" : "启用",
                      j.active ? "ops.pause" : "ops.resume",
                      j.id,
                    ) +
                    btn("删除", "ops.delete", j.id)
                  : "") +
                "</div></article>"
              );
            })
            .join("")
        : empty(
            "clock",
            "还没有定时任务",
            "可在指定时间、按分钟间隔或按 Cron 周期派单。",
          )) +
      "</div>"
    );
  }
  function schedule(id, preset) {
    const s = space(),
      existing = s.schedules.find((j) => j.id === id),
      job = existing || preset;
    const initial = job?.cron ? "cron" : job?.minutes ? "interval" : "once";
    modal(
      existing ? "编辑自动化" : "创建自动化",
      field("任务要求", "prompt", job?.prompt || "", true) +
        select("运行条件", "condition", [
          ["always", "每次到点执行"],
          ["pending-evidence", "仅当空间有待补的现场证据"],
        ], job?.condition || "always") +
        select(
          "执行助手",
          "assistant",
          s.assistants.map((a) => [a.id, a.name]),
          job?.assistant,
        ) +
        select(
          "回传频道",
          "channel",
          s.channels.map((c) => [c.id, c.name]),
          job?.channel,
        ) +
        select(
          "触发方式",
          "mode",
          [
            ["once", "指定时间"],
            ["interval", "固定间隔"],
            ["cron", "Cron"],
          ],
          initial,
        ) +
        '<label data-when="at">起始时间<input type="datetime-local" name="at" value="' +
        dt(Math.max(Date.now() + 300000, job?.at || 0)) +
        '"></label>' +
        '<label data-when="interval">间隔（分钟）<input type="number" name="minutes" min="1" max="525600" value="' +
        (job?.minutes || 60) +
        '"></label>' +
        '<label data-when="cron">Cron（分 时 日 月 周）<input name="cron" value="' +
        esc(job?.cron || "0 9 * * 1-5") +
        '"><small>例如工作日 09:00，使用宿主时区 ' +
        esc(state().timezone || "本地时间") +
        "。</small></label>",
      (f) => {
        const mode = f.get("mode");
        return cmd(existing ? "schedule.edit" : "schedule.create", {
          id,
          channel: f.get("channel"),
          assistant: f.get("assistant"),
          prompt: f.get("prompt"),
          condition: f.get("condition"),
          cron: mode === "cron" ? f.get("cron") : "",
          minutes: mode === "interval" ? Number(f.get("minutes")) : 0,
          at: mode === "cron" ? undefined : new Date(f.get("at")).toISOString(),
        });
      },
    );
    const form = document.getElementById("modalForm"),
      mode = form.elements.mode;
    function change() {
      for (const el of form.querySelectorAll("[data-when]")) {
        const visible =
          el.dataset.when === mode.value ||
          (el.dataset.when === "at" && mode.value !== "cron");
        el.hidden = !visible;
        el.querySelector("input").disabled = !visible;
        el.querySelector("input").required = visible;
      }
    }
    mode.onchange = change;
    change();
  }
  async function act(name, id) {
    if (name === "ops.providers" || name.startsWith("ops.providers-")) return providers.act(name, id);
    const s = space(),
      job = s.schedules.find((j) => j.id === id);
    switch (name) {
      case "ops.search-back":
        return settings(navigation.currentQuery());
      case "ops.settings":
        return settings();
      case "ops.island": {
        const visible = await window.dailyIslandSettings.visible();
        return section("灵动岛", btn(visible ? "隐藏灵动岛" : "显示灵动岛",
          "ops.island-toggle", visible ? "off" : "on"));
      }
      case "ops.island-toggle":
        await window.dailyIslandSettings.visible(id === "on");
        return settings();
      case "ops.profile":
        return section(
          "空间名称与说明",
          field("空间名称", "name", s.name) +
            '<label>空间说明<textarea name="description" maxlength="1000">' +
            esc(s.description || "") +
            "</textarea></label>",
          async (f) => {
            await cmd("space.profile", Object.fromEntries(f));
            settings();
          },
        );
      case "ops.members":
        return members();
      case "ops.member":
        return member(id);
      case "ops.remove":
        return section(
          "移除 " + memberName(id),
          "成员的设备将失去此空间的访问权。",
          async () => {
            await cmd("member.remove", { id });
            members();
          },
          "移除成员",
        );
      case "ops.devices":
        return devices();
      case "ops.revoke":
        return section(
          "撤销设备访问",
          "设备需要重新配对才能访问空间。",
          async () => {
            await post("/api/devices/revoke", { space: s.id, id });
            await devices();
          },
          "撤销访问",
        );
      case "ops.invite":
        return section(
          "配对新设备",
          field("设备名称", "label") +
            select("以哪个成员访问", "member", [
              ["owner", "本机所有者"],
              ...(s.members || []).map((m) => [
                m.id,
                m.name + " · " + roles[m.role],
              ]),
            ]),
          async (f) => {
            const info = await post("/api/pairing", {
              space: s.id,
              ...Object.fromEntries(f),
            });
            section(
              "一次性配对码",
              '<p>在受信设备上打开以下地址，三分钟内输入配对码。</p><p class="op-code">' +
                esc(info.url) +
                '</p><code class="op-code">' +
                esc(info.code) +
                "</code>",
            );
          },
          "生成配对码",
        );
      case "ops.schedule":
        return schedule(id);
      case "ops.history": {
        const runs = job.runs?.length
          ? job.runs
          : job.lastTask
            ? [{ task: job.lastTask }]
            : [];
        return modal(
          "运行记录",
          (job.condition === "pending-evidence" && job.lastCheck
            ? "<p>最近检查 " + esc(date(job.lastCheck.at)) + " · 待采集 " +
              esc(job.lastCheck.count) + " 张" + (job.lastCheck.count ? "" : "，已静默跳过") + "</p>"
            : "") + (runs.length
            ? runs
                .map((run) => {
                  const t = s.tasks.find((t) => t.id === run.task);
                  return (
                    '<div class="op-line"><div><b>' +
                    esc(run.manual ? "手动触发" : "定时触发") +
                    "</b><small>" +
                    esc(run.at ? date(run.at) : "较早的记录") +
                    " · " +
                    esc(run.note || t?.events.at(-1)?.body || "") +
                    "</small></div>" +
                    btn("查看会话", "task", run.task) +
                    "</div>"
                  );
                })
                .join("")
            : "尚无执行会话。"),
        );
      }
      case "ops.run":
        return modal(
          "立即执行自动化",
          '<label>触发原因（可选）<textarea name="note" maxlength="200"></textarea></label>',
          async (f) => {
            const key = await cmd("schedule.run", { id, note: f.get("note") });
            if (key) goTask(key);
            else toast("当前没有待采集卡，本次未启动助手");
          },
          "立即执行",
        );
      case "ops.pause":
        return cmd("schedule.stop", { id });
      case "ops.resume":
        if (!job.minutes && !job.cron && job.at <= Date.now())
          return modal(
            "重新启用单次任务",
            '<label>执行时间<input type="datetime-local" name="at" required></label>',
            (f) =>
              cmd("schedule.resume", {
                id,
                at: new Date(f.get("at")).toISOString(),
              }),
            "启用",
          );
        return cmd("schedule.resume", { id });
      case "ops.delete":
        return modal(
          "删除自动化",
          "已生成的任务和交付记录将继续保留。",
          () => cmd("schedule.delete", { id }),
          "删除自动化",
        );
    }
  }
  return { act, scheduleView, schedule, settings, section, reflectPermissions };
}
