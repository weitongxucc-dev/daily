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
  function itemVersion(item) {
    const ids = new Set([item.delegation?.task, ...(item.reviews || []).map((r) => r.task)].filter(Boolean));
    return [item.revision, ...space().tasks.filter((t) => ids.has(t.id)).map((t) => t.status)].join("/");
  }
  function evidenceForm(item, selected) {
    const audience = space().channels.find((r) => r.id === item.channel)?.privateOwner;
    const docs = space().docs.filter((d) => !d.privateOwner || d.privateOwner === audience);
    const versions = new Map(docs.map((d) => [d.id, d.task ? d.version : d.revision || 1]));
    const rows = docs.map((d) => {
      const key = "grant-" + esc(d.id);
      return '<label for="' + key + '"><input id="' + key + '" type="checkbox" name="doc" value="' +
        esc(d.id) + '"' + (selected.has(d.id) ? " checked" : "") + "> " + esc(d.title) +
        " · v" + esc(String(versions.get(d.id))) + (selected.has(d.id) ? " · 诊断引用" : "") + "</label>";
    }).join("");
    return {
      html: '<fieldset class="checks"><legend>本次授权的证据</legend>' + (rows || "没有可选资料") +
        '</fieldset><p role="alert" data-form-error></p>',
      selection(form) {
        const docs = form.getAll("doc");
        return { docs, revisions: Object.fromEntries(docs.map((id) => [id, versions.get(id)])) };
      },
    };
  }
  function detail(item) {
    if (!item) return toast("事项不存在");
    const task = item.task && space().tasks.find((t) => t.id === item.task);
    const textBtn = (title, act) => btn(title, "plan." + act, item.id);
    const open = ["todo", "doing", "review"].includes(item.status);
    const d = item.delegation;
    const pending = d?.state === "pending";
    const canManage = pending && canWrite() && [d.actor, "owner"].includes(state().actorId || "owner");
    const grants = (d?.grants || []).map((g) => {
      const doc = space().docs.find((row) => row.id === g.doc);
      return "<li>" + esc(doc?.title || "资料不可用") + " · v" + esc(String(g.revision)) +
        (g.revoked ? " · 已撤权" : canManage ? btn("撤回授权", "plan.revokeEvidence", item.id + ":" + g.doc) : "") + "</li>";
    }).join("");
    const delegatedTask = d?.task && space().tasks.find((t) => t.id === d.task);
    const taskState = { running: "执行中", review: "待过目", accepted: "已验收", failed: "执行失败",
      queued: "排队中", paused: "已暂停", waiting: "等待答复", archived: "已归档", ready: "可继续" };
    const delegation = d ? "<section><h3>本机委派</h3><p>" + esc(d.actorName) + " → " + esc(ownerName(d.assistant)) +
      " · " + esc(pending ? d.reason || "等待宿主开工" : d.state === "canceled" ? "已撤销" :
        d.state === "failed" ? d.reason : taskState[delegatedTask?.status] || "已开工") + "</p>" +
      (d.after && itemBy(d.after) ? "<p>前置事项 " + link(itemBy(d.after)) + "</p>" : "") +
      (grants ? "<ul>" + grants + "</ul>" : "") +
      (canManage ? textBtn("撤销委派", "cancelDelegation") : "") + "</section>" : "";
    const reviews = (item.reviews || []).map((review) => {
      const run = space().tasks.find((t) => t.id === review.task);
      const manage = review.state === "pending" && canWrite() && [review.actor, "owner"].includes(state().actorId || "owner");
      const evidence = review.grants.map((g) => {
        const doc = space().docs.find((row) => row.id === g.doc);
        return "<li>" + esc(doc?.title || "资料不可用") + " · v" + esc(String(g.revision)) +
          (g.revoked ? " · 已撤权" : manage ? btn("撤回授权", "plan.revokeEvidence", item.id + ":" + g.doc + ":" + review.id) : "") + "</li>";
      }).join("");
      const status = run ? taskState[run.status] || run.status : review.state === "canceled" ? "已撤销" : review.reason || "等待开工";
      return "<li><strong>" + esc(ownerName(review.assistant)) + "</strong> · " + esc(status) +
        "<p>" + esc(review.text) + "</p>" + (evidence ? "<ul>" + evidence + "</ul>" : "") +
        (run ? btn("查看审查会话", "plan.task", run.id) : "") +
        (run?.versions.length ? btn("查看审查意见", "doc", run.versions.at(-1)) : "") +
        (manage ? btn("撤销审查邀请", "plan.cancelDelegation", item.id + "::" + review.id) : "") + "</li>";
    }).join("");
    const actions = canWrite()
      ? '<div class="actionrow">' +
        (pending ? "" : textBtn("编辑", "edit")) +
        textBtn("评论", "comment") +
        (open
          ? ["todo", "doing", "review"]
              .filter((k) => k !== item.status)
              .map((k) =>
                btn("移到" + states[k], "plan.move", item.id + ":" + k),
              )
              .join("") +
            (pending ? "" : textBtn("完成事项", "resolve") + textBtn("取消事项", "cancel"))
          : textBtn("重新打开", "reopen")) +
        (open && !task && !pending ? textBtn("派给助手", "dispatch") : "") +
        (pending ? "" : textBtn(task ? "更改会话关联" : "关联现有会话", "link")) +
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
        delegation + (reviews ? "<section><h3>协助审查</h3><ul>" + reviews + "</ul></section>" : "") + actions +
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
    const form = document.querySelector("#modalForm");
    form.dataset.itemDetail = item.id;
    form.dataset.itemVersion = itemVersion(item);
  }
  function refreshDetail() {
    const form = document.querySelector("#dialog[open] [data-item-detail]");
    if (!form) return;
    const item = itemBy(form.dataset.itemDetail);
    if (!item) return close();
    if (form.dataset.itemVersion === itemVersion(item)) return;
    const focus = document.activeElement?.closest("button")?.dataset;
    detail(item);
    if (focus?.act) {
      const current = Array.from(document.querySelectorAll("#modalForm button")).find((b) =>
        b.dataset.act === focus.act && b.dataset.id === focus.id);
      current?.focus();
    }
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
    const linked = items().filter((i) => i.task === t.id || i.reviews?.some((r) => r.task === t.id));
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
          '<label>评论<textarea required name="text" rows="3" maxlength="4000"></textarea></label>' +
            (["todo", "doing", "review"].includes(item.status) ? select("邀请审查助手", "reviewer",
              [["", "普通评论，或在开头 @助手"], ...space().assistants.filter((a) => a.id !== item.owner).map((a) => [a.id, a.name])]) : "") +
            '<p role="alert" data-form-error></p>',
          async (f) => {
            let text = f.get("text").trim();
            let reviewer = space().assistants.find((a) => a.id === f.get("reviewer"));
            if (f.has("reviewer") && text.startsWith("@")) {
              const matches = space().assistants.filter((a) => text.startsWith("@" + a.name) &&
                /^(?:$|[\s，,:：])/.test(text.slice(a.name.length + 1)));
              if (reviewer && !matches.some((a) => a.id === reviewer.id)) throw Error("所选审查助手与评论开头点名的助手不一致");
              if (!reviewer && matches.length > 1) throw Error("请在列表中选择要邀请的助手");
              reviewer ||= matches[0];
              if (reviewer) text = text.slice(reviewer.name.length + 1).replace(/^[\s，,:：]+/, "");
            }
            if (reviewer) {
              if (!text) throw Error("请在评论里写下需要复核的问题");
              if (reviewer.id === item.owner) throw Error("请选择负责人以外的审查助手");
              const evidence = evidenceForm(item, new Set());
              modal("邀请 " + reviewer.name + " 审查", "<p>" + esc(text) + "</p>" + evidence.html, async (form) => {
                await cmd("item.inviteReviewer", { id, assistant: reviewer.id, text,
                  ...evidence.selection(form), expectedRevision: item.revision });
                detail(itemBy(id));
              }, "确认邀请");
              return;
            }
            await cmd("item.comment", { id, text });
            detail(itemBy(id));
          },
          "发表",
        );
        return;
      case "plan.cancelDelegation":
      case "plan.revokeEvidence":
        await cmd(name === "plan.revokeEvidence" ? "item.revokeEvidence" : "item.cancelDelegation", {
          id: item.id, doc: id.split(":")[1], reviewId: id.split(":")[2], expectedRevision: item.revision,
        });
        detail(itemBy(item.id));
        return;
      case "plan.dispatch": {
        const audience = space().channels.find((r) => r.id === item.channel)?.privateOwner;
        const evidence = evidenceForm(item, new Set(item.fdeSnapshot?.evidence.map((e) => e.sourceDocId)));
        modal(
          "派发 " + label(item),
          select(
            "执行助手",
            "assistant",
            space().assistants.map((a) => [a.id, a.name]),
            item.owner,
          ) + select("前置事项", "after", [["", "立即开工"], ...items().filter((i) =>
            i.id !== id && i.channel === item.channel && i.status !== "canceled" &&
            (!i.privateOwner || i.privateOwner === audience)).map((i) => [i.id, label(i) + " · " + i.title])]) +
          evidence.html,
          async (f) => {
            await cmd("item.delegate", { id, assistant: f.get("assistant"), after: f.get("after"),
              ...evidence.selection(f), expectedRevision: item.revision });
            detail(itemBy(id));
          },
          "确认委派",
        );
        return;
      }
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
  return { act, board, session, messageLink, refreshDetail };
}
