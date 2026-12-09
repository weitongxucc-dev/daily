const states = {
  todo: "待办",
  doing: "进行中",
  review: "待过目",
  done: "已完成",
  canceled: "已取消",
};
const priorityNames = {
  "": "未设置",
  urgent: "紧急",
  high: "高",
  medium: "中",
  low: "低",
};
export function planningUI({
  state,
  space,
  room,
  esc,
  btn,
  modal,
  cmd,
  select,
  head,
  goRoom,
  goTask,
  jump,
  render,
  toast,
}) {
  const filters = new Map();
  const items = () => space().items || [];
  const canWrite = () => state().actorRole !== "viewer";
  const options = () =>
    filters.get(space().id) || { query: "", owner: "", ended: false };
  const allOwners = () => [
    ["owner", "空间所有者"],
    ...(space().members || []).map((a) => [a.id, a.name]),
    ...space().assistants.map((a) => [a.id, a.name]),
  ];
  const ownerName = (id) =>
    allOwners().find(([key]) => key === id)?.[1] || "未分配";
  const close = () => document.querySelector("#dialog").close();
  const itemBy = (id) => items().find((i) => i.id === id);
  const label = (item) => "T-" + item.seq;
  const link = (i) =>
    btn(
      esc(label(i)) + " · " + esc(i.title),
      "plan.detail",
      i.id,
      "recordlink",
    );
  function edit(item, source = {}) {
    if (!canWrite()) return;
    const value = item || {};
    const input =
      '<label>事项标题<input name="title" maxlength="120" required autofocus value="' +
      esc(value.title || source.title || "") +
      '"></label>' +
      '<label>说明<textarea name="body" rows="3" maxlength="16000">' +
      esc(value.body || source.body || "") +
      "</textarea></label>" +
      select(
        "负责人",
        "owner",
        [["", "未分配"], ...allOwners()],
        value.owner || "",
      ) +
      select(
        "优先级",
        "priority",
        Object.entries(priorityNames),
        value.priority || "",
      ) +
      '<label>截止日期<input type="date" name="due" value="' +
      esc(value.due || "") +
      '"></label>' +
      '<label>标签（以逗号分开）<input name="labels" maxlength="528" value="' +
      esc((value.labels || []).join("，")) +
      '"></label>';
    const extra = item
      ? { id: item.id, expectedRevision: item.revision }
      : {
          channel: source.channel || room().id,
          message: source.message || null,
          task: source.task || null,
        };
    modal(
      item ? "编辑 " + label(item) : "新建事项",
      input,
      async (f) => {
        const values = Object.fromEntries(f);
        values.labels = values.labels
          .split(/[,，]/)
          .map((x) => x.trim())
          .filter(Boolean);
        const key = await cmd(item ? "item.update" : "item.create", {
          ...values,
          ...extra,
        });
        detail(itemBy(key));
      },
      item ? "保存" : "创建事项",
    );
  }
  function detail(item) {
    if (!item) return toast("事项不存在");
    const task = item.task && space().tasks.find((t) => t.id === item.task);
    const textBtn = (title, act) => btn(title, "plan." + act, item.id);
    const open = ["todo", "doing", "review"].includes(item.status);
    const actions = canWrite()
      ? '<div class="actionrow">' +
        textBtn("编辑", "edit") +
        textBtn("评论", "comment") +
        (open
          ? ["todo", "doing", "review"]
              .filter((k) => k !== item.status)
              .map((k) =>
                btn("移到" + states[k], "plan.move", item.id + ":" + k),
              )
              .join("") +
            textBtn("完成事项", "resolve") +
            textBtn("取消事项", "cancel")
          : textBtn("重新打开", "reopen")) +
        (open && !task ? textBtn("派给助手", "dispatch") : "") +
        textBtn(task ? "更改会话关联" : "关联现有会话", "link") +
        "</div>"
      : "";
    modal(
      label(item) + " · " + item.title,
      '<div class="docmeta">' +
        esc(states[item.status]) +
        " · " +
        esc(ownerName(item.owner)) +
        (item.due ? " · 截止 " + esc(item.due) : "") +
        (item.priority ? " · " + priorityNames[item.priority] + "优先级" : "") +
        "</div>" +
        '<p class="prose">' +
        esc(item.body) +
        '</p><div class="actions">' +
        (item.labels || [])
          .map((v) => '<span class="chip">' + esc(v) + "</span>")
          .join("") +
        "</div>" +
        '<div class="actionrow">' +
        (item.message ? textBtn("查看来源消息", "source") : "") +
        (item.sourceDelivery ? btn("查看第 " + item.sourceDelivery.version + " 稿 · 第 " +
          (item.sourceDelivery.line + 1) + " 行", "doc", item.sourceDelivery.doc) : "") +
        (item.externalUrl ? textBtn("查看工单来源", "externalSource") : "") +
        (item.fdeSnapshot
          ? space().loops.some((loop) => loop.id === item.fdeSnapshot.loopId)
            ? btn("回问题闭环 · 方案 v" + item.diagnosisVersion, "fde.open", item.fdeSnapshot.loopId)
            : "<small>诊断快照 v" + item.diagnosisVersion + "</small>"
          : "") +
        (task
          ? btn("查看会话 · " + esc(task.title), "plan.task", task.id)
          : "") +
        "</div>" +
        actions +
        '<h3>事项动态</h3><ol class="events">' +
        item.log
          .map(
            (e) =>
              "<li><time>" +
              esc(new Date(e.at).toLocaleDateString("zh-CN")) +
              "</time><span><b>" +
              esc(e.author) +
              "</b> " +
              esc(e.text) +
              "</span></li>",
          )
          .join("") +
        "</ol>",
    );
  }
  function board() {
    const opts = options(),
      q = opts.query.toLowerCase();
    const visible = items().filter(
      (i) =>
        (!opts.owner || i.owner === opts.owner) &&
        (!q ||
          [label(i), i.title, i.body, ...i.labels]
            .join(" ")
            .toLowerCase()
            .includes(q)),
    );
    const grid = (
      opts.ended ? ["done", "canceled"] : ["todo", "doing", "review"]
    )
      .map((k) => {
        const col = visible.filter((i) => i.status === k);
        return (
          '<section class="item-column"><h3>' +
          states[k] +
          " <small>" +
          col.length +
          "</small></h3>" +
          col
            .map(
              (i) =>
                '<article class="item-card"><small>' +
                esc(label(i)) +
                (i.priority ? " · " + priorityNames[i.priority] : "") +
                "</small>" +
                link(i) +
                "<small>" +
                esc(ownerName(i.owner)) +
                (i.due ? " · " + esc(i.due) : "") +
                "</small></article>",
            )
            .join("") +
          "</section>"
        );
      })
      .join("");
    return (
      head(
        "事项看板",
        "跟踪频道和会话中的工作",
        canWrite() ? btn("新建事项", "plan.create", "", "btn primary") : "",
      ) +
      '<div class="filters">' +
      btn("会话全景", "session-board", "sessions", "chip") +
      btn("助手全景", "session-board", "agents", "chip") +
      btn("事项看板", "session-board", "items", "chip active") +
      '</div><div class="filters">' +
      btn(opts.ended ? "查看未完成" : "查看已结束", "plan.ended", "", "chip") +
      btn(
        opts.owner || q ? "筛选 · 已启用" : "筛选事项",
        "plan.filters",
        "",
        "chip",
      ) +
      '</div><div class="scrollarea item-grid">' +
      grid +
      "</div>"
    );
  }
  function session(t) {
    const linked = items().filter((i) => i.task === t.id);
    return (
      '<section class="session-items"><h3>关联事项</h3>' +
      linked
        .map(
          (i) =>
            "<div>" +
            link(i) +
            " <small>" +
            states[i.status] +
            "</small></div>",
        )
        .join("") +
      (canWrite()
        ? btn("新建关联事项", "plan.fromTask", t.id, "textbtn")
        : "") +
      "</section>"
    );
  }
  function messageLink(r, m, linkedOnly = false) {
    const linked = items().filter(
      (i) => i.message === m.id && i.channel === r.id,
    );
    if (linked.length) return linked.map((item) =>
      btn(esc(label(item)), "plan.detail", item.id, "textbtn")).join("");
    return !linkedOnly && !m.withdrawn && canWrite() ? btn("转为事项", "plan.fromMessage", m.id, "textbtn") : "";
  }
  async function act(name, id) {
    const item = itemBy((id || "").split(":")[0]);
    switch (name) {
      case "plan.fromDelivery": {
        const delivery = space().docs.find((row) => row.id === id);
        if (!delivery?.task || !canWrite()) return;
        const choices = delivery.body.split(/\r?\n/).map((line, index) => line.trim() ?
          '<label><input type="checkbox" name="line" value="' + index + '"> ' +
          (index + 1) + " · " + esc(line.slice(0, 220)) + "</label>" : "").join("");
        modal("将本轮待办记为事项",
          select("负责人", "owner", [["", "未分配"], ...allOwners()]) +
          select("目标", "goal", [["", "无目标"], ...(space().itemGoals || []).map((g) => [g.id, g.title])]) +
          '<label>截止日期<input type="date" name="due"></label><fieldset class="checks"><legend>选择要跟进的原文行</legend>' +
          choices + '</fieldset><p role="alert" data-form-error></p>', async (form) => {
            const ids = await cmd("item.fromDelivery", { doc: id, version: delivery.version, owner: form.get("owner"),
              due: form.get("due"), goal: form.get("goal"), lines: form.getAll("line").map(Number) });
            toast("已记录 " + ids.length + " 条事项");
          }, "创建所选事项");
        return;
      }
      case "plan.create":
        edit();
        return;
      case "plan.fromMessage": {
        const m = room().messages.find((m) => m.id === id);
        edit(null, {
          title: m.body.split("\n")[0].slice(0, 120),
          body: m.body,
          message: m.id,
          task: m.task || m.relatedTask || null,
          channel: room().id,
        });
        return;
      }
      case "plan.fromTask": {
        const t = space().tasks.find((t) => t.id === id);
        edit(null, {
          title: t.title,
          body: t.prompt,
          task: t.id,
          channel: t.channel,
        });
        return;
      }
      case "plan.detail":
        detail(item);
        return;
      case "plan.edit":
        edit(item);
        return;
      case "plan.ended":
        filters.set(space().id, { ...options(), ended: !options().ended });
        render();
        return;
      case "plan.filters": {
        const opts = options();
        modal(
          "筛选事项",
          '<label>编号、标题或标签<input name="query" value="' +
            esc(opts.query) +
            '"></label>' +
            select(
              "负责人",
              "owner",
              [["", "全部"], ...allOwners()],
              opts.owner,
            ),
          (f) => filters.set(space().id, { ...opts, ...Object.fromEntries(f) }),
          "应用",
        );
        return;
      }
      case "plan.task":
        close();
        goTask(id);
        return;
      case "plan.source":
        close();
        goRoom(item.channel);
        jump(item.message);
        return;
      case "plan.externalSource":
        modal(
          "工单来源",
          '<label>来源地址<input readonly autofocus value="' +
            esc(item.externalUrl) +
            '"></label>' +
            btn("返回事项", "plan.detail", item.id),
        );
        return;
      case "plan.comment":
        modal(
          "评论 " + label(item),
          '<label>评论<textarea required name="text" rows="3" maxlength="4000"></textarea></label>',
          async (f) => {
            await cmd("item.comment", { id, text: f.get("text") });
            detail(itemBy(id));
          },
          "发表",
        );
        return;
      case "plan.dispatch":
        modal(
          "派发 " + label(item),
          select(
            "执行助手",
            "assistant",
            space().assistants.map((a) => [a.id, a.name]),
            item.owner,
          ),
          async (f) => {
            const key = await cmd("item.dispatch", {
              id,
              assistant: f.get("assistant"),
              expectedRevision: item.revision,
            });
            close();
            goTask(key);
          },
          "派发任务",
        );
        return;
      case "plan.link":
        modal(
          "关联会话",
          select(
            "会话",
            "task",
            [["", "无关联"], ...space().tasks.map((t) => [t.id, t.title])],
            item.task || "",
          ),
          async (f) => {
            await cmd("item.link", {
              id,
              task: f.get("task"),
              expectedRevision: item.revision,
            });
            detail(itemBy(id));
          },
        );
        return;
      case "plan.move":
      case "plan.resolve":
      case "plan.reopen":
      case "plan.cancel": {
        const form = document.getElementById("modalForm");
        const op =
          name === "plan.cancel"
            ? "item.resolve"
            : name.replace("plan.", "item.");
        await cmd(op, {
          id: item.id,
          status: id.split(":")[1],
          canceled: name === "plan.cancel",
          expectedRevision: item.revision,
        });
        if (form?.isConnected && form.closest("dialog")?.open) detail(itemBy(item.id));
        return;
      }
    }
  }
  return { act, board, session, messageLink };
}
