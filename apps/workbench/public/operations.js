import { settingsNavigation } from "./settings-search.js";
import { providerSettings } from "./provider-settings.js";
import { routineEditor, routineState, routineTime, routineTrigger } from "./routine-ui.js";
const roles = {
  viewer: "访客",
  member: "协作者",
  admin: "管理员",
  owner: "所有者",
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
  goRoutineOrigin,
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
        '<div class="op-nav" id="settingsLinks"><h3>空间与成员</h3>' +
        (manages() ? btn("空间名称与说明", "ops.profile") : "") +
        btn("空间成员", "ops.members") +
        btn("用量与费用估算","usage.open") +
        "<h3>连接与工具</h3>" + btn("空间与组网", "mesh.settings") + btn("跨空间连接", "cross.settings") +
        btn("MCP 工具目录","tool.catalog") +
        (local() && window.dailyDesktopKeys?.transcription ? btn("本地转写设置", "asr.setup") : "") +
        (local() ? btn("配对与设备", "ops.devices") : "") +
        btn("邀请码与有效期", "license.open") +
        "<h3>偏好与模型</h3>" + btn("外观 · 此设备", "appearance") +
        (local() ? btn("本机引擎", "engine.settings") : "") +
        (providers.available() ? btn("模型供应商", "ops.providers") : "") +
        btn("账号与空间角色", "ops.account") +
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
      "ops.revokeSchedule",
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
      "<p>配对让设备以所选成员身份访问此宿主的当前空间。访问取决于成员权限和宿主连接。文件与会话继续保存在宿主。</p>" +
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
  const schedule = routineEditor({ state, space, esc, btn, field, select, modal, cmd,
    async preview(plan) {
      const result = await post("/api/command", { op: "schedule.preview",
        requestId: crypto.randomUUID(), params: { ...plan, space: space().id } });
      return result.id;
    },
  });
  async function act(name, id) {
    if (name === "ops.providers" || name.startsWith("ops.providers-")) return providers.act(name, id);
    const s = space(),
      job = s.schedules.find((j) => j.id === id);
    switch (name) {
      case "ops.search-back":
        return settings(navigation.currentQuery());
      case "ops.settings":
        return settings();
      case "ops.account":
        return section("账号与空间角色", '<div class="op-line" data-account-identity><b>当前身份</b><span>' +
          esc(memberName(state().actorId)) + '</span></div><div class="op-line" data-account-role><b>当前空间角色</b><span>' +
          esc(s.name) + ' · ' + esc(roles[state().actorRole]) + '</span></div>' +
          '<p>同一身份在不同空间可有不同角色。用量与费用来源按当前空间和所选模型显示。</p>' +
          btn("查看当前空间用量", "usage.open"));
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
          "<p>给这台设备授权访问当前空间。生成的配对码三分钟内有效，可在设备列表撤销访问。</p>" +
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
      case "ops.scheduleReceipt":
      case "ops.history": {
        const selected = name === "ops.scheduleReceipt" && s.tasks.find(task => task.id === id);
        const plan = selected ? s.schedules.find(row => row.id === selected.schedule) : job;
        if (!plan || (selected && plan.lastTask !== selected.id && !plan.runs?.some(row => row.task === selected.id)))
          return toast("此计划或运行记录已不可查看。");
        const runs = plan.runs?.length ? plan.runs : plan.lastTask ? [{ task: plan.lastTask }] : [];
        const namesake = s.schedules.some(row => row.id !== plan.id && row.prompt === plan.prompt);
        modal("运行记录",
          '<div class="op-summary"><b>' + esc(plan.prompt) + '</b><small> · ' + esc(routineState(plan)) +
          (namesake ? ' · 编号 ' + esc(plan.id.slice(-8)) : '') + '</small></div>' +
          (plan.blocked ? "<p>" + esc(plan.blocked) + "</p>" : "") +
          (plan.condition === "pending-evidence" && plan.lastCheck
            ? "<p>最近检查 " + esc(date(plan.lastCheck.at)) + " · 待采集 " + esc(plan.lastCheck.count) + " 张</p>" : "") +
          (runs.length ? runs.map(run => {
            const task = s.tasks.find(row => row.id === run.task);
            const id = run.channel || task?.channel, origin = run.origin || task?.origin;
            const hasOrigin = s.channels.find(row => row.id === id)?.messages.some(row => row.id === origin && !row.withdrawn && !row.deleted);
            const status = task && ({
              queued: "已排队", running: "执行中", paused: "已暂停", waiting: "等待补充",
              failed: "失败", ready: "已回复", review: "已交付", accepted: "已验收", archived: "已归档",
            })[task.status];
            const pinned = selected && selected.id === run.task;
            return '<div class="op-line"' + (pinned ? ' data-current-receipt tabindex="-1" aria-current="true"' : '') +
              '><div><b>' + esc((run.manual ? "手动触发" : routineTrigger(run, task)) +
              " · " + (run.state === "skipped" ? "已跳过" : run.state === "blocked" ? "已阻止" : status || "已记录")) +
              "</b><small>" + esc(run.at ? routineTime(run.at, plan.timeZone || state().timezone) : "较早的记录") +
              "</small><small>" + esc([run.reason, run.note, task?.events?.at(-1)?.body].filter(Boolean).join(" · ")) +
              "</small></div>" + (hasOrigin ? btn("回到原对话", "ops.scheduleOrigin", id + ":" + origin) : "") +
              (task ? btn("查看会话", "task", run.task) : "") + "</div>";
          }).join("") : "尚无执行记录。"));
        if (selected) document.querySelector("#dialog [data-current-receipt]")?.focus();
        return;
      }
      case "ops.scheduleOrigin": {
        const [channel, origin] = id.split(":");
        if (s.channels.find(row => row.id === channel)?.messages.some(row => row.id === origin && !row.withdrawn && !row.deleted))
          return goRoutineOrigin(channel, origin);
        return toast("原消息已不在当前可见范围。");
      }
      case "ops.revokeSchedule":
        return modal("撤回定时授权", "<p>撤回后将停止后续执行，已收到的结果和运行记录会保留。</p>",
          () => cmd("schedule.revoke", { id }), "撤回授权");
      case "ops.run":
        return modal(
          "立即执行自动化",
          (job.authorization ? "<p>原定 " + esc(routineTime(job.at, job.timeZone || state().timezone)) +
            " · 剩余 " + Math.max(0, job.authorization.maxRuns - job.authorization.used) +
            " 次。成功启动将占用 1 次授权，可能产生模型费用。" +
            (job.authorization.maxRuns - job.authorization.used === 1 ? "这是最后一次，原计划将停止。" : "原定时间不变。") +
            "取消可保留当前安排。</p>" : "<p>现在手动运行一次，可能产生模型费用。原定时间不变。</p>") +
          '<label>触发原因（可选）<textarea name="note" maxlength="200"></textarea></label>',
          async (f) => {
            const key = await cmd("schedule.run", { id, note: f.get("note") });
            if (key) goTask(key);
            else toast(space().schedules.find(row => row.id === id)?.runs?.[0]?.reason || "当前没有待采集卡，本次未启动助手");
          },
          "立即执行",
        );
      case "ops.pause":
        return cmd("schedule.stop", { id });
      case "ops.resume":
        if (job.authorization && !job.minutes && !job.cron && job.at <= Date.now())
          return schedule(id);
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
  return { act, scheduleView, schedule, settings, section, reflectPermissions,
    openProvidersFromDraft: (anchor, refresh) => navigation.openFromDraft(() => providers.act("ops.providers"), anchor, refresh) };
}
