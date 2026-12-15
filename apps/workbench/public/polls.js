import { userError } from "./user-error.js";
export function pollsUI({
  state,
  room,
  esc,
  btn,
  modal,
  select,
  cmd,
  load,
  toast,
}) {
  const canWrite = () => state().actorRole !== "viewer";
  let timer;
  function schedule() {
    clearTimeout(timer);
    let due = Infinity;
    for (const s of state().spaces)
      for (const r of s.channels)
        for (const m of r.messages) {
          if (m.poll?.due && !m.poll.ended)
            due = Math.min(due, Date.parse(m.poll.due));
        }
    if (Number.isFinite(due))
      timer = setTimeout(
        () => load().catch((e) => toast(userError(e))),
        Math.min(2147483600, Math.max(100, due - Date.now() + 100)),
      );
  }
  const date = (v) =>
    new Date(v).toLocaleString("zh-CN", {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  function card(m) {
    const p = m.poll;
    if (!p || m.withdrawn) return "";
    const canVote = canWrite() && !p.ended && (!p.mine.length || p.changeable);
    const rows = p.options
      .map(
        (option, i) =>
          "<li><span>" +
          esc(option) +
          (p.mine.includes(i) ? " <em>你的选择</em>" : "") +
          "</span>" +
          (p.counts ? "<strong>" + p.counts[i] + " 票</strong>" : "") +
          "</li>",
      )
      .join("");
    const meta = [
      p.max > 1 ? "最多选 " + p.max + " 项" : "单选",
      p.anonymous ? "匿名" : "实名",
      p.turnout + " 人参与",
      p.ended ? "已结束" : p.due ? "截止 " + date(p.due) : "",
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      '<section class="poll-card" aria-label="频道投票"><small>' +
      esc(meta) +
      "</small><ol>" +
      rows +
      "</ol>" +
      (!p.counts ? "<small>投票后可查看结果</small>" : "") +
      '<div class="actions">' +
      (canVote
        ? btn(p.mine.length ? "修改投票" : "投票", "poll.pick", m.id)
        : "") +
      (canVote && p.mine.length ? btn("撤回投票", "poll.withdraw", m.id) : "") +
      (p.voters && p.turnout ? btn("详情", "poll.details", m.id) : "") +
      (p.creator && !p.ended ? btn("结束投票", "poll.close", m.id) : "") +
      "</div></section>"
    );
  }
  function optionRow() {
    const row = document.createElement("div");
    row.className = "poll-option";
    row.innerHTML =
      '<input name="option" maxlength="1600" required>' +
      btn("移除", "poll.remove", "", "textbtn");
    return row;
  }
  function numberOptions() {
    const rows = [...document.querySelectorAll(".poll-option")];
    for (const [i, row] of rows.entries()) {
      row.querySelector("input").setAttribute("aria-label", "选项 " + (i + 1));
      row.querySelector("input").placeholder = "选项 " + (i + 1);
      const b = row.querySelector("button");
      b.disabled = rows.length <= 2;
      b.dataset.id = String(i);
    }
    document.querySelector('[data-act="poll.add"]').disabled =
      rows.length >= 50;
  }
  function create() {
    const channel = room().id;
    modal(
      "发起投票",
      '<label>投票主题<input required name="question" maxlength="4800" autofocus></label>' +
        '<fieldset class="poll-fields"><legend>选项</legend><div id="pollOptions"></div>' +
        btn("添加选项", "poll.add", "", "textbtn") +
        "</fieldset>" +
        '<label class="poll-check"><input type="checkbox" name="multi">允许多选</label>' +
        '<label hidden id="pollCap">最多选几项（留空表示不限）<input type="number" name="cap" min="2" max="50"></label>' +
        '<label class="poll-check"><input type="checkbox" name="anonymous">匿名投票</label>' +
        '<label class="poll-check"><input type="checkbox" name="changeable" checked>允许修改或撤回投票</label>' +
        select(
          "截止时间",
          "period",
          [
            ["", "无截止时间"],
            ["1", "1 小时后"],
            ["24", "1 天后"],
            ["72", "3 天后"],
            ["168", "1 周后"],
            ["custom", "自定义"],
          ],
          "",
        ) +
        '<label hidden id="pollDue">自定义截止时间<input type="datetime-local" name="due"></label>',
      async (f) => {
        const opts = f.getAll("option"),
          period = f.get("period");
        const end =
          period === "custom"
            ? new Date(f.get("due")).getTime()
            : period
              ? Date.now() + Number(period) * 3600000
              : null;
        if (period && !Number.isFinite(end)) throw new Error("请选择截止时间");
        await cmd("poll.create", {
          channel,
          question: f.get("question"),
          options: opts,
          max: f.has("multi") ? Number(f.get("cap")) || opts.length : 1,
          anonymous: f.has("anonymous"),
          changeable: f.has("changeable"),
          due: end ? new Date(end).toISOString() : null,
        });
      },
      "发布投票",
    );
    document.querySelector("#pollOptions").append(optionRow(), optionRow());
    numberOptions();
    const form = document.querySelector("#modalForm");
    form.elements.multi.onchange = () => {
      document.querySelector("#pollCap").hidden = !form.elements.multi.checked;
      form.elements.cap.disabled = !form.elements.multi.checked;
    };
    form.elements.period.onchange = () => {
      const custom = form.elements.period.value === "custom";
      document.querySelector("#pollDue").hidden = !custom;
      form.elements.due.required = custom;
    };
  }
  function act(action, id) {
    if (action === "poll.create") return create();
    if (action === "poll.add" || action === "poll.remove") {
      const box = document.querySelector("#pollOptions");
      if (action === "poll.add" && box.children.length < 50) {
        box.append(optionRow());
        numberOptions();
        box.lastElementChild.querySelector("input").focus();
      }
      if (action === "poll.remove" && box.children.length > 2) {
        box.children[Number(id)]?.remove();
        numberOptions();
      }
      return;
    }
    const r = room(),
      m = r.messages.find((m) => m.id === id),
      p = m?.poll;
    if (!p) return toast("投票已不存在");
    const params = { channel: r.id, id };
    if (action === "poll.details")
      return modal(
        "投票详情",
        "<h3>" +
          esc(m.body) +
          '</h3><ol class="poll-details">' +
          p.options
            .map(
              (label, i) =>
                "<li><strong>" +
                esc(label) +
                "</strong> · " +
                p.counts[i] +
                " 票<p>" +
                esc(p.voters[i].join("、") || "暂无选票") +
                "</p></li>",
            )
            .join("") +
          "</ol>",
      );
    if (action === "poll.close")
      return modal(
        "结束这个投票？",
        "<p>结束后所有人都能查看结果，投票无法重开。</p>",
        () => cmd("poll.close", params),
        "结束投票",
      );
    if (action === "poll.withdraw")
      return modal(
        "撤回投票？",
        "<p>你的选择将从计票中移除。</p>",
        () => cmd("poll.vote", { ...params, choices: [] }),
        "撤回",
      );
    if (action === "poll.pick")
      return modal(
        p.mine.length ? "修改投票" : "参与投票",
        '<fieldset class="poll-fields"><legend>' +
          esc(m.body) +
          "</legend><small>" +
          (p.max === 1 ? "请选择一项" : "最多选择 " + p.max + " 项") +
          "</small>" +
          p.options
            .map(
              (label, i) =>
                '<label class="poll-check"><input type="' +
                (p.max === 1 ? "radio" : "checkbox") +
                '" name="choice" value="' +
                i +
                '" ' +
                (p.mine.includes(i) ? "checked" : "") +
                ">" +
                esc(label) +
                "</label>",
            )
            .join("") +
          "</fieldset>",
        async (f) => {
          const choices = f.getAll("choice").map(Number);
          if (!choices.length) throw new Error("请至少选择一项");
          await cmd("poll.vote", { ...params, choices });
        },
        "提交投票",
      );
  }
  return { card, act, schedule };
}
