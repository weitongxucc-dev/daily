const examples = [
  "每个工作日早上 9 点，总结昨天的提交",
  "每 30 分钟，汇总待补的现场证据",
  "明天下午 3 点提醒我回客户邮件",
  "每周一上午 10 点整理上周的周报",
];
const phases = {
  todo: "待办",
  doing: "进行中",
  review: "待过目",
  done: "已完成",
  canceled: "已取消",
};
const taskPhase = {
  waiting: "review",
  review: "review",
  accepted: "done",
  archived: "done",
  failed: "review",
};
const jobFilters = {
  all: "总览",
  action: "要处理",
  mine: "我建的",
  archive: "已归档",
};
const itemFilters = {
  action: "待我处理",
  mine: "我负责的",
  all: "全部",
  goals: "全部目标",
  archive: "已归档",
};
// Construct tomorrow's wall-clock date in the host timezone even on a traveling phone.
function tomorrowAt(now, hour, minute, timeZone) {
  const format = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  });
  function wall(ms) {
    const parts = Object.fromEntries(
      format.formatToParts(ms).map((p) => [p.type, p.value]),
    );
    return Date.UTC(
      +parts.year,
      +parts.month - 1,
      +parts.day,
      +parts.hour,
      +parts.minute,
    );
  }
  const target = new Date(wall(now));
  target.setUTCDate(target.getUTCDate() + 1);
  target.setUTCHours(hour, minute, 0, 0);
  let ms = +target;
  for (let i = 0; i < 4; i++) {
    const shift = +target - wall(ms);
    if (!shift) return ms;
    ms += shift;
  }
  throw Error("宿主时区的该时刻不存在，请手动选择时间");
}
export function parsePlan(
  text,
  now = Date.now(),
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
) {
  const str = text.trim();
  let match = /^每(?:隔)?\s*(\d+)\s*分钟[，,\s]*(.+)$/u.exec(str);
  if (match) {
    const minutes = Number(match[1]);
    if (!minutes || minutes > 525600)
      throw Error("分钟间隔须在 1 至 525600 之间");
    return { prompt: match[2], minutes, at: now + minutes * 60000 };
  }
  match =
    /^(每天|每个?工作日|每周[一二三四五六日天]|明天)\s*(凌晨|早上|上午|中午|下午|晚上)?\s*(\d{1,2})\s*(?:点|[:：])\s*(?:(\d{1,2})(?:分)?|半)?[，,\s]*(.+)$/u.exec(
      str,
    );
  if (!match) return null;
  let hour = Number(match[3]),
    minute = match[4] ? Number(match[4]) : /点\s*半/u.test(match[0]) ? 30 : 0;
  if (hour > 23 || minute > 59 || (match[2] && hour > 12))
    throw Error("时间无效，请核对小时与分钟");
  if (["下午", "晚上", "中午"].includes(match[2]) && hour < 12) hour += 12;
  if (["凌晨", "上午", "早上"].includes(match[2]) && hour === 12) hour = 0;
  const prompt = match[5];
  if (match[1] === "明天")
    return { prompt, at: tomorrowAt(now, hour, minute, timeZone) };
  const dow = match[1].startsWith("每周")
    ? "日一二三四五六".indexOf(match[1].slice(-1).replace("天", "日"))
    : match[1].endsWith("工作日")
      ? "1-5"
      : "*";
  return { prompt, cron: [minute, hour, "*", "*", dow].join(" ") };
}

export function createPlanPages({
  S,
  state,
  esc,
  icon,
  button,
  modal,
  cmd,
  render,
  sideHead,
  operations,
  planning,
  toast,
}) {
  const prefs = new Map();
  function current() {
    const key = state().actorId + ":" + S().id;
    if (!prefs.has(key))
      prefs.set(key, { jobs: "all", items: "all", search: "" });
    return prefs.get(key);
  }
  const manages = () => ["owner", "admin"].includes(state().actorRole);
  const writes = () => state().actorRole !== "viewer";
  const b = (label, act, id = "", cls = "dp-btn") =>
    button(label, act, id, cls);
  function iconButton(label, symbol, op) {
    return (
      '<button type="button" class="iconbtn" aria-label="' +
      esc(label) +
      '" title="' +
      esc(label) +
      '" data-act="' +
      op +
      '">' +
      icon(symbol) +
      "</button>"
    );
  }
  function selectField(label, name, choices) {
    return (
      "<label>" +
      esc(label) +
      '<select name="' +
      name +
      '">' +
      choices
        .map(
          ([v, n]) => '<option value="' + esc(v) + '">' + esc(n) + "</option>",
        )
        .join("") +
      "</select></label>"
    );
  }
  function group(label, content, action) {
    return (
      '<section class="dp-group"><div class="dp-label"><span>' +
      esc(label) +
      "</span>" +
      (action ? iconButton(action[0], "plus", action[1]) : "") +
      "</div>" +
      content +
      "</section>"
    );
  }
  function row(label, symbol, act, id = "", selected = false, count = null) {
    return b(
      icon(symbol) +
        "<span>" +
        esc(label) +
        "</span>" +
        (count !== null ? "<small>" + count + "</small>" : ""),
      act,
      id,
      "dp-row" + (selected ? " dp-selected" : ""),
    );
  }
  function filterJobs(key) {
    return S().schedules.filter((j) => {
      if (key === "archive") return j.archived;
      if (j.archived) return false;
      if (key === "mine") return (j.createdById || "owner") === state().actorId;
      if (key === "action")
        return ["review", "failed", "waiting"].includes(
          S().tasks.find((t) => t.id === j.lastTask)?.status,
        );
      return true;
    });
  }
  function side(view) {
    const s = S(),
      p = current();
    if (view === "automation") {
      const link = (key, symbol) =>
        row(
          jobFilters[key],
          symbol,
          "plans.jobs",
          key,
          p.jobs === key,
          filterJobs(key).length,
        );
      return (
        sideHead(
          "自动化",
          manages() ? iconButton("新建自动化", "plus", "plans.createJob") : "",
        ) +
        '<nav class="dp-nav dp-jnav" aria-label="自动化筛选">' +
        link("all", "grid") +
        link("action", "dot") +
        link("mine", "user") +
        group("其他", link("archive", "folder")) +
        "</nav>"
      );
    }
    const link = (key, sym) =>
      row(itemFilters[key], sym, "plans.items", key, p.items === key);
    return (
      sideHead(
        "事项",
        writes() ? iconButton("新建事项", "plus", "plan.create") : "",
      ) +
      '<nav class="dp-nav" aria-label="事项视角">' +
      group(
        "我的",
        link("action", "reply") + link("mine", "user") + link("all", "check"),
      ) +
      group(
        "目标",
        (s.itemGoals || [])
          .map((g) =>
            row(
              g.title,
              "dot",
              "plans.items",
              "goal:" + g.id,
              p.items === "goal:" + g.id,
            ),
          )
          .join("") +
          (writes() ? row("新建目标", "plus", "plans.newGoal") : ""),
        writes() ? ["新建目标", "plans.newGoal"] : null,
      ) +
      group(
        "视角",
        (s.itemViews || [])
          .map((v) =>
            row(
              v.title,
              "grid",
              "plans.items",
              "view:" + v.id,
              p.items === "view:" + v.id,
            ),
          )
          .join("") +
          (writes() ? row("新建视角", "plus", "plans.newView") : ""),
        writes() ? ["新建视角", "plans.newView"] : null,
      ) +
      (writes()
        ? group(
            "来源",
            row("从 GitHub、GitLab、Jira、Gitea 导入", "out", "plans.import"),
            ["导入工单", "plans.import"],
          )
        : "") +
      group(
        "其他",
        link("goals", "dot") +
          link("archive", "folder") +
          row("分配规则", "settings", "plans.rules"),
      ) +
      "</nav>"
    );
  }
  function title(text, sub = "", actions = "") {
    return (
      '<header class="dp-header"><div><h2>' +
      esc(text) +
      "</h2>" +
      (sub ? "<p>" + esc(sub) + "</p>" : "") +
      '</div><div class="dp-actions">' +
      actions +
      "</div></header>"
    );
  }
  function jobCard(j) {
    const s = S(),
      history = j.runs?.length || Number(!!j.lastTask);
    const format = new Intl.DateTimeFormat("zh-CN", {
      timeZone: state().timezone,
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    const a = s.assistants.find((a) => a.id === j.assistant),
      r = s.channels.find((x) => x.id === j.channel);
    return (
      '<article class="dp-job"><div class="dp-jobtop"><strong>' +
      esc(j.prompt) +
      "</strong><small>" +
      esc(j.archived ? "已归档" : j.active ? "已启用" : "已暂停") +
      "</small></div><p>" +
      esc(
        [
          a?.name,
          r?.name,
          j.condition === "pending-evidence" ? "有待采集卡才执行" : "",
          j.cron
            ? "Cron " + j.cron
            : j.minutes
              ? "每 " + j.minutes + " 分钟"
              : "单次",
          j.active ? "下次 " + format.format(j.at) : "",
        ]
          .filter(Boolean)
          .join(" · "),
      ) +
      '</p><div class="dp-actions">' +
      b("运行记录 (" + history + ")", "ops.history", j.id) +
      (manages()
        ? (j.archived
            ? b("恢复", "plans.restoreJob", j.id)
            : b("立即执行", "ops.run", j.id) +
              b("编辑", "ops.schedule", j.id) +
              b(
                j.active ? "暂停" : "启用",
                j.active ? "ops.pause" : "ops.resume",
                j.id,
              ) +
              b("归档", "plans.archiveJob", j.id)) +
          b("删除", "ops.delete", j.id)
        : "") +
      "</div></article>"
    );
  }
  function jobsMain() {
    const key = current().jobs,
      jobs = filterJobs(key),
      fresh = !S().schedules.some((j) => !j.archived) && key === "all";
    let body;
    if (jobs.length)
      body =
        '<div class="dp-scroll scrollarea">' +
        jobs.map(jobCard).join("") +
        "</div>";
    else
      body =
        '<div class="dp-jobempty"><div class="dp-clock">' +
        icon("clock") +
        "</div><h2>" +
        esc(
          fresh
            ? "还没有自动化"
            : key === "action"
              ? "没有需要处理的自动化"
              : key === "archive"
                ? "还没有已归档的自动化"
                : "没有符合条件的自动化",
        ) +
        "</h2>" +
        (fresh
          ? "<p>说一句话，让智能体按时去做：每天的简报、定时的检查、到点的提醒。</p>"
          : "") +
        (manages() && fresh
          ? b(
              icon("plus") + "新建自动化",
              "plans.createJob",
              "",
              "dp-primary",
            ) +
            '<div class="dp-examples"><div><span>试试：</span>' +
            preset(0) +
            "</div><div>" +
            preset(1) +
            preset(2) +
            "</div><div>" +
            preset(3) +
            "</div></div>"
          : "") +
        "</div>";
    return (
      '<section class="dp-page">' +
      title(
        key === "all" ? "自动化" : jobFilters[key],
        "按时让智能体去做的事",
        !fresh && manages() ? b("新建自动化", "plans.createJob") : "",
      ) +
      body +
      "</section>"
    );
  }
  function preset(i) {
    return b(
      '<span aria-hidden="true">✧</span>' + esc(examples[i]),
      "plans.example",
      String(i),
      "dp-preset",
    );
  }
  function itemRows() {
    const s = S(),
      items = s.items || [],
      tasks = new Set(items.flatMap((i) => [i.task, ...(i.reviews || []).map((r) => r.task)]));
    // Existing tasks also remain accessible when upgrading a workspace predating the items page.
    return [
      ...items,
      ...s.tasks
        .filter((t) => !tasks.has(t.id))
        .map((t) => ({
          id: t.id,
          title: t.title,
          owner: t.assistant,
          task: t.id,
          virtual: true,
          status: taskPhase[t.status] || "doing",
          updated: t.updated,
        })),
    ];
  }
  function filtered(rows, key) {
    const s = S(),
      view = (s.itemViews || []).find((v) => "view:" + v.id === key);
    const query = (current().search || "").trim().toLowerCase();
    const actor = state().actorId;
    const tasks = new Map(s.tasks.map((t) => [t.id, t]));
    const messages = new Map(
      s.channels.flatMap((r) => r.messages.map((m) => [m.id, m.authorId])),
    );
    return rows.filter((i) => {
      const done = ["done", "canceled"].includes(i.status),
        text = [i.title, i.body, ...(i.labels || [])].join(" ").toLowerCase();
      if (query && !text.includes(query)) return false;
      if (view)
        return (
          (!view.query || text.includes(view.query.toLowerCase())) &&
          (!view.owner || i.owner === state().actorId) &&
          (!view.status || i.status === view.status)
        );
      if (key.startsWith("goal:")) return i.goal === key.slice(5);
      if (key === "archive") return done;
      if (done) return false;
      if (key === "mine") return i.owner === state().actorId;
      if (key === "action")
        return (
          (i.owner === actor && i.status === "todo") ||
          (i.status === "review" &&
            (!i.owner ||
              i.owner === actor ||
              messages.get(tasks.get(i.task)?.origin) === actor))
        );
      return true;
    });
  }
  function introTile(title, copy, op, cls = "") {
    return b(
      "<strong>" + esc(title) + "</strong><small>" + esc(copy) + "</small>",
      op,
      "",
      "dp-tile " + cls,
    );
  }
  function intro() {
    return (
      '<div class="dp-intro"><h3>事项：团队在做的每件事</h3><p>派给助手的工作会自动记为事项；也可以手动记下要做的事。用目标把相关事项归在一起，跟进进度。</p>' +
      (writes()
        ? '<div class="dp-tiles">' +
          introTile(
            "派发工作",
            "选择执行助手，说明要做的事，回到对应频道验收。",
            "assign",
          ) +
          introTile(
            "设定本周目标",
            "写下本周要达成的结果和完成条件，相关事项归到目标下。",
            "plans.newGoal",
          ) +
          introTile(
            "从 GitHub、GitLab、Jira、Gitea 导入",
            "粘贴工单链接和标题，保存到此空间。",
            "plans.import",
            "dp-importTile",
          ) +
          "</div>"
        : "") +
      "</div>"
    );
  }
  function itemsMain() {
    const s = S(),
      key = current().items,
      rows = itemRows();
    const goals = s.itemGoals || [],
      goal = goals.find((g) => "goal:" + g.id === key),
      view = (s.itemViews || []).find((v) => "view:" + v.id === key);
    let body = "",
      tools = "";
    if (key === "board") return planning.board();
    if (key === "goals") {
      body =
        goals
          .map((g) =>
            b(
              "<strong>" +
                esc(g.title) +
                "</strong><small>" +
                esc(g.criteria) +
                "</small><small>" +
                rows.filter((i) => i.goal === g.id).length +
                " 项关联事项</small>",
              "plans.items",
              "goal:" + g.id,
              "dp-goal",
            ),
          )
          .join("") || "<p>还没有目标</p>";
      if (writes()) tools = b("新建目标", "plans.newGoal");
      body = '<div class="dp-scroll scrollarea">' + body + "</div>";
    } else if (!rows.length && key === "all") {
      body = intro();
    } else {
      const shown = filtered(rows, key);
      const owners = [
        { id: "owner", name: "本机所有者" },
        ...(s.members || []),
        ...s.assistants,
      ];
      tools =
        (writes() ? b("新建事项", "plan.create") : "") +
        (writes() && shown.some((row) => !row.virtual && ["todo", "doing", "review"].includes(row.status))
          ? b("批量修改", "plans.bulkMove") : "") +
        b("事项看板", "plans.board");
      body =
        '<div class="dp-scroll scrollarea">' +
        (goal && writes() ? b("关联事项", "plans.link", goal.id) : "") +
        '<label class="dp-search"><span>' +
        icon("search") +
        '</span><input id="dpItemSearch" type="search" aria-label="搜索事项" placeholder="搜索事项" value="' +
        esc(current().search) +
        '"></label>' +
        (shown
          .map(
            (i) =>
              '<div class="dp-item">' +
              b(
                "<strong>" +
                  esc(i.title) +
                  "</strong><small>" +
                  esc(
                    [
                      phases[i.status],
                      owners.find((a) => a.id === i.owner)?.name || "未分配",
                      i.seq ? "T-" + i.seq : "会话",
                    ].join(" · "),
                  ) +
                  "</small>",
                i.virtual
                  ? writes()
                    ? "plans.trackTask"
                    : "task"
                  : "plan.detail",
                i.id,
                "dp-itemopen",
              ) +
              (writes() && goals.length
                ? b("设置目标", "plans.setGoal", i.id)
                : "") +
              "</div>",
          )
          .join("") || "<p>没有符合条件的事项</p>") +
        "</div>";
    }
    return (
      '<section class="dp-page">' +
      title(
        goal?.title || view?.title || itemFilters[key] || "全部",
        goal?.criteria || "",
        tools,
      ) +
      body +
      "</section>"
    );
  }
  async function act(op, id) {
    const s = S(),
      p = current();
    switch (op) {
      case "plans.jobs":
        p.jobs = id;
        render();
        break;
      case "plans.items":
        p.items = id;
        p.search = "";
        render();
        break;
      case "plans.board":
        p.items = "board";
        render();
        break;
      case "plans.trackTask":
        await planning.act(
          "plan.detail",
          await cmd("item.trackTask", { task: id }),
        );
        break;
      case "plans.createJob":
        modal(
          "新建自动化",
          '<label>按时做什么<textarea name="plan" required autofocus rows="3" maxlength="1600" placeholder="每个工作日早上 9 点，总结昨天的提交"></textarea></label>' +
            b("手动设置时间", "ops.schedule"),
          (f) => {
            const text = String(f.get("plan")),
              preset = parsePlan(text, Date.now(), state().timezone);
            if (!preset) toast("请确认触发方式与时间");
            operations.schedule("", preset || { prompt: text });
          },
          "核对执行计划",
        );
        break;
      case "plans.example":
        operations.schedule(
          "",
          { ...parsePlan(examples[Number(id)], Date.now(), state().timezone),
            condition: Number(id) === 1 ? "pending-evidence" : "always" },
        );
        break;
      case "plans.archiveJob":
        modal(
          "归档自动化",
          "归档后将停止自动执行，运行记录会保留。",
          () => cmd("schedule.archive", { id }),
          "归档",
        );
        break;
      case "plans.restoreJob":
        await cmd("schedule.restore", { id });
        p.jobs = "all";
        render();
        break;
      case "plans.newGoal":
        modal(
          "设定本周目标",
          '<label>目标名称<input name="title" required autofocus maxlength="120"></label><label>完成条件<textarea name="criteria" maxlength="2000" rows="3"></textarea></label><small>目标名称和完成条件对空间成员可见。</small>',
          async (f) => {
            const goal = await cmd("item.goalCreate", Object.fromEntries(f));
            p.items = "goal:" + goal;
            render();
          },
          "创建目标",
        );
        break;
      case "plans.newView":
        modal(
          "新建视角",
          '<label>视角名称<input name="title" required autofocus maxlength="60"></label><label>关键词<input name="query" maxlength="120"></label>' +
            selectField("状态", "status", [
              ["", "全部"],
              ...Object.entries(phases),
            ]) +
            selectField("负责人", "owner", [
              ["", "全部"],
              ["mine", "我负责的"],
            ]),
          async (f) => {
            const view = await cmd("item.viewCreate", Object.fromEntries(f));
            p.items = "view:" + view;
            render();
          },
          "保存视角",
        );
        break;
      case "plans.bulkMove": {
        const rows = filtered(itemRows(), p.items)
          .filter((row) => !row.virtual && ["todo", "doing", "review"].includes(row.status));
        modal("批量修改事项",
          selectField("状态", "status", [["", "保留原状态"], ...["todo", "doing", "review"].map((key) => [key, phases[key]])]) +
          selectField("负责人", "owner", [["keep", "保留原负责人"], ["", "取消分配"], ["owner", "本机所有者"],
            ...[...(s.members || []), ...s.assistants].map((person) => [person.id, person.name])]) +
          '<div class="checks">' + rows.map((row) => '<label><input type="checkbox" name="item" value="' +
            esc(row.id) + '"> T-' + esc(row.seq) + " " + esc(row.title) + "</label>").join("") +
          '</div><p data-form-error role="alert"></p>',
          async (form) => {
            const checked = new Set(form.getAll("item"));
            const selection = rows.filter((row) => checked.has(row.id))
              .map(({ id, revision }) => ({ id, revision }));
            const owner = form.get("owner");
            const count = await cmd("item.bulkMove", { selection, status: form.get("status"),
              ...(owner === "keep" ? {} : { owner }) });
            toast("已处理 " + count + " 项");
          }, "应用到所选事项");
        break;
      }
      case "plans.link": {
        const choices = itemRows().filter((i) => i.goal !== id);
        if (!choices.length) {
          toast("请先创建一项尚未关联此目标的事项");
          break;
        }
        modal(
          "关联事项",
          selectField(
            "事项",
            "item",
            choices.map((i) => [i.id, i.title]),
          ),
          async (f) => {
            const row = choices.find((i) => i.id === f.get("item"));
            const key = row.virtual
              ? await cmd("item.trackTask", { task: row.id })
              : row.id;
            return cmd("item.goalLink", {
              id: key,
              goal: id,
              expectedRevision: row.revision,
            });
          },
        );
        break;
      }
      case "plans.setGoal": {
        const i = itemRows().find((i) => i.id === id),
          goals = s.itemGoals || [];
        modal(
          "设置目标",
          selectField("目标", "goal", [
            ["", "不关联"],
            ...goals.map((g) => [g.id, g.title]),
          ]),
          async (f) => {
            const key = i.virtual
              ? await cmd("item.trackTask", { task: id })
              : id;
            return cmd("item.goalLink", {
              id: key,
              goal: f.get("goal"),
              expectedRevision: i.revision,
            });
          },
        );
        document.querySelector("#modalForm select").value = i.goal || "";
        break;
      }
      case "plans.import":
        modal(
          "从工单导入",
          '<label>工单链接<input name="url" type="url" required autofocus maxlength="1800" placeholder="https://github.com/org/repo/issues/42"></label><label>工单标题<input name="title" required maxlength="120"></label>' +
            selectField(
              "保存到",
              "channel",
              s.channels.map((r) => [r.id, r.name]),
            ) +
            "<p>手动导入快照。在同一频道重新导入同一个链接可更新标题。</p>",
          async (f) => {
            await cmd("item.import", Object.fromEntries(f));
            p.items = "all";
            p.search = "";
            render();
          },
          "导入事项",
        );
        break;
      case "plans.rules":
        modal(
          "分配规则",
          "<p>新事项没有指定负责人时，按标题和说明匹配第一条关键词规则。</p>" +
            (s.itemRules || [])
              .map(
                (r) =>
                  '<div class="dp-rule"><b>' +
                  esc(r.keyword) +
                  "</b><span>" +
                  esc(
                    [
                      { id: "owner", name: "本机所有者" },
                      ...s.assistants,
                      ...(s.members || []),
                    ].find((a) => a.id === r.owner)?.name || "已移除",
                  ) +
                  "</span>" +
                  (manages() ? b("移除", "plans.removeRule", r.id) : "") +
                  "</div>",
              )
              .join("") +
            (manages() ? b("添加规则", "plans.addRule") : ""),
        );
        break;
      case "plans.addRule":
        modal(
          "添加分配规则",
          '<label>关键词<input name="keyword" autofocus required maxlength="60"></label>' +
            selectField("负责人", "owner", [
              ["owner", "本机所有者"],
              ...[...(s.members || []), ...s.assistants].map((a) => [
                a.id,
                a.name,
              ]),
            ]),
          async (f) => {
            await cmd("item.ruleCreate", Object.fromEntries(f));
            await act("plans.rules");
          },
        );
        break;
      case "plans.removeRule":
        await cmd("item.ruleRemove", { id });
        await act("plans.rules");
        break;
      default:
        return false;
    }
    return true;
  }
  return {
    side,
    main: (view) => (view === "automation" ? jobsMain() : itemsMain()),
    act,
    input(target) {
      if (target.id !== "dpItemSearch") return false;
      current().search = target.value;
      render();
      return true;
    },
  };
}
