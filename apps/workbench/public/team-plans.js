// The proposal is deterministic and local. No provider receives a prompt until confirmation.
export function canPlanTeam(room, entry, actor) {
  return Boolean(
    room.team?.members.includes(actor) &&
    entry.authorId === actor &&
    (!entry.privateOwner || entry.privateOwner === room.privateOwner) &&
    entry.body &&
    !entry.withdrawn &&
    !entry.teamRun &&
    !entry.relatedTask &&
    !entry.task &&
    !entry.lookupRequest &&
    !entry.forward &&
    !entry.bundle &&
    !entry.emote &&
    !entry.poll &&
    !entry.consult &&
    !entry.artifact,
  );
}
export function teamSignature(room) {
  const { lead, assistants, members, revision } = room.team;
  return JSON.stringify([lead, assistants, members, revision ?? 0]);
}
export const grantRevision = (d) => d.version || d.revision || 1;

const labels = {
  active: "协作中",
  completed: "已汇总",
  failed: "需要重试",
  revoked: "已撤权",
  canceled: "已取消",
  budget: "预算用完",
  ready: "等待重试前序",
  queued: "排队中",
  running: "执行中",
  done: "已交稿",
  blocked: "等待前序",
  stopped: "已停止",
};
export function teamPlans({ getSpace, reader, writable, esc, button, modal, cmd, toast, locationLabel }) {
  const bot = (id) => getSpace().assistants.find((a) => a.id === id);
  const file = (id) => getSpace().docs.find((d) => d.id === id);
  function sourceLinks(room, m) {
    const run = room.messages.find((row) => row.id === m.reply)?.teamRun;
    if (!run || run.status !== "completed") return "";
    return (
      '<div class="team-sources">' +
      run.steps
        .slice(0, -1)
        .map((step, i) => {
          const draft = file(step.result);
          if (!draft) return "";
          const sources = (draft.citations || [])
            .map((cite, index) =>
              file(cite.doc)
                ? button(
                    esc(cite.title + " · " + locationLabel(cite)),
                    "chat.citation",
                    draft.id + ":" + index,
                    "textbtn",
                  )
                : "",
            )
            .join("");
          return (
            "<div>" +
            button("[" + (i + 1) + "] " + esc(bot(step.assistant)?.name) + " · 查看原稿", "doc", draft.id) +
            sources +
            "</div>"
          );
        })
        .join("") +
      "</div>"
    );
  }
  function card(room, entry) {
    if (!room.team || entry.withdrawn) return "";
    if (entry.teamSummary) return sourceLinks(room, entry);
    const run = entry.teamRun;
    if (!run)
      return writable() && canPlanTeam(room, entry, reader())
        ? button("分工协作", "team.open", entry.id, "contextchip")
        : "";
    const active = ["active", "failed", "budget"].includes(run.status);
    const manage = active && writable() && [run.actor, room.team.creator, "owner"].includes(reader());
    const rows = run.steps
      .map((step) => {
        const subject = step.key === "summary" ? "汇总" : run.primary === step.key ? "主责" : "参与";
        const name = bot(step.assistant)?.name;
        const retry =
          writable() && run.actor === reader() && active && step.status === "failed" && run.used < run.budget;
        return (
          '<div class="team-row"><b>' +
          subject +
          " · " +
          esc(name) +
          "</b><span>" +
          (step.result
            ? button("查看交稿", "doc", step.result, "textbtn")
            : esc(labels[step.status] || step.status)) +
          (retry ? button("重试" + esc(name), "team.retry", entry.id + ":" + step.key) : "") +
          "</span></div>"
        );
      })
      .join("");
    return (
      '<section class="team-status" aria-label="协作进度"><div class="team-row"><strong>' +
      esc(labels[run.status]) +
      "</strong><small>调用预算已分配 " +
      run.used +
      " / " +
      run.budget +
      "</small></div>" +
      rows +
      (run.reason
        ? "<p>" + esc(run.reason) + "</p>"
        : run.status === "budget"
          ? "<p>已停止新增调用。可按已完成稿件核对结果。</p>"
          : "") +
      (manage
        ? button("取消协作", "team.cancel", entry.id, "textbtn") +
          button("撤回授权", "team.revoke", entry.id, "textbtn")
        : "") +
      "</section>"
    );
  }
  function open(room, entry) {
    const s = getSpace(),
      team = room.team;
    const lead = bot(team.lead);
    const people = team.assistants.map(bot).filter(Boolean);
    if (people.length < 2 || !lead) return toast("请先在群里添加两位助手并指定总控");
    const files = (entry.docs || [])
      .map(file)
      .filter((d) => d && (!d.privateOwner || d.privateOwner === room.privateOwner));
    const options = people
      .map(
        (a) =>
          '<option value="' +
          esc(a.id) +
          '"' +
          (a.id === lead.id ? " selected" : "") +
          ">" +
          esc(a.name) +
          "</option>",
      )
      .join("");
    const members = people
      .map((a, i) => {
        const selected = a.id === lead.id || a.id === people.find((p) => p.id !== lead.id)?.id;
        const initial =
          a.id === lead.id
            ? "根据原需求提出一份可执行的初稿，列出待确认事项。"
            : "从你的职责出发独立核对，标明分歧、风险和待决项。";
        return (
          '<fieldset data-participant="' +
          esc(a.id) +
          '"><legend><label><input type="checkbox" name="join" ' +
          (selected ? "checked" : "") +
          ">" +
          esc(a.name) +
          " · " +
          esc(a.engine === "local" ? "本地归档" : a.engine) +
          "</label></legend>" +
          "<div" +
          (selected ? "" : " hidden") +
          '><label>分工要求<textarea name="instruction" maxlength="1000" rows="2">' +
          esc(initial + " 岗位重点：" + a.role.slice(0, 80)) +
          "</textarea></label>" +
          '<label>先等谁交稿<select name="after"><option value="">并行开工</option>' +
          people
            .filter((b) => b.id !== a.id)
            .map((b) => '<option value="' + esc(b.id) + '">' + esc(b.name) + "</option>")
            .join("") +
          "</select></label>" +
          (files.length
            ? '<div class="checks"><small>授权给' +
              esc(a.name) +
              "</small>" +
              files
                .map(
                  (d) =>
                    '<label><input type="checkbox" name="grant" value="' +
                    esc(d.id) +
                    '">' +
                    esc(d.title) +
                    " · v" +
                    grantRevision(d) +
                    "</label>",
                )
                .join("") +
              "</div>"
            : "") +
          "</div></fieldset>"
        );
      })
      .join("");
    modal(
      "分工协作",
      '<div class="team-plan"><p class="handoff-preview">' +
        esc(entry.body) +
        "</p>" +
        "<p>总控 · " +
        esc(lead.name) +
        "　按岗位生成的本地建议，可直接修改。确认前不调用助手。</p>" +
        '<label>主责<select name="primary">' +
        options +
        "</select></label>" +
        members +
        "<p>参与者只收到原需求、各自勾选的材料和指定的前序交稿。总控另获各份交稿用于汇总。交稿可能包含原文，回复对群成员可见。</p>" +
        '<div class="team-settings"><label>调用预算（含重试和汇总）<input type="number" name="budget" min="3" max="100" required value="5"></label>' +
        '<label>停止条件<select name="stop"><option value="pause">首次失败暂停后续</option><option value="continue">独立步骤继续</option></select></label></div>' +
        "<small>每个步骤占一次，预算用完即停。已启动的步骤可完成。本地归档只整理材料，不做模型判断。</small>" +
        '<p role="alert" data-form-error></p></div>',
      async (f) => {
        if (s.id !== getSpace().id) throw Error("空间已切换，请重新确认");
        const steps = rows
          .filter((row) => row.querySelector("[name=join]").checked)
          .map((row) => {
            const user = people.find((a) => a.id === row.dataset.participant);
            const docs = Array.from(row.querySelectorAll("[name=grant]:checked"), (x) => ({
              id: x.value,
              revision: grantRevision(files.find((d) => d.id === x.value)),
            }));
            return {
              assistant: user.id,
              profileRevision: user.profileRevision || 0,
              instruction: row.querySelector("textarea").value,
              after: row.querySelector("select").value,
              docs,
            };
          });
        await cmd("team.confirm", {
          channel: room.id,
          id: entry.id,
          expectedRevision: entry.editRevision || 0,
          signature: teamSignature(room),
          leadRevision: lead.profileRevision || 0,
          primary: f.get("primary"),
          steps,
          budget: Number(f.get("budget")),
          stop: f.get("stop"),
        });
      },
      "确认分工",
    );
    const rows = [...document.querySelectorAll("#modalForm [data-participant]")];
    for (const row of rows) {
      const join = row.querySelector("[name=join]");
      join.onchange = () => {
        row.querySelector("div").hidden = !join.checked;
      };
    }
  }
  async function act(op, key, room) {
    const [id, step] = key.split(":");
    const entry = room.messages.find((m) => m.id === id);
    if (!entry || !writable()) return;
    if (op === "team.open") return open(room, entry);
    if (op === "team.retry") {
      const row = entry.teamRun.steps.find((r) => r.key === step);
      await cmd(op, { channel: room.id, id, step, expectedAttempts: row.attempts });
      return;
    }
    const title = op === "team.revoke" ? "撤回授权" : "取消协作";
    modal(
      title,
      "<p>停止本轮未完成的步骤和后续汇总。已发出的请求无法收回，已交稿件保留在本话题。</p>",
      () => cmd(op, { channel: room.id, id }),
      "确认" + title,
    );
  }
  return { card, act };
}
