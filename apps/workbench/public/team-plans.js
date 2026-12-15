import { documentIdentity } from "./document-identity.js";
import { suggestDivision } from "./team-suggestion.js";
import { teamTraceSummary, traceKey } from "./chat-trace.js";
import { portrait } from "./bot-portrait.js";
import { modelDisplay } from "./chat-model-picker.js";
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
  failed: "执行失败",
  revoked: "已撤权",
  canceled: "已取消",
  budget: "预算用完",
  ready: "等待前序交稿",
  queued: "排队中",
  running: "执行中",
  done: "已交稿",
  blocked: "等待前序",
  waiting: "等待答复",
  stopped: "已停止",
};
export const teamStatus = status => labels[status] || status;
export function teamPlans({ getSpace, reader, writable, esc, button, modal, cmd, toast, locationLabel, trace, stream,
  question, chatModels, modelContext, chatModelReceipt, modelCatalog = () => [] }) {
  const bot = (id) => getSpace().assistants.find((a) => a.id === id);
  const file = (id) => getSpace().docs.find((d) => d.id === id);
  function sourceLinks(room, m) {
    const run = room.messages.find((row) => row.id === m.reply)?.teamRun;
    if (!run || run.status !== "completed") return "";
    return (
      '<div class="team-sources" role="group" aria-label="各方交稿与原件">' +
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
            '<div><div class="team-source-author">' +
            (bot(step.assistant) ? portrait(bot(step.assistant)) : "") +
            button("[" + (i + 1) + "] " + esc(bot(step.assistant)?.name) + " · 查看原稿", "doc", draft.id, "textbtn") +
            "</div>" +
            (sources ? '<div class="team-anchor-list">' + sources + "</div>" : "") +
            "</div>"
          );
        })
        .join("") +
      "</div>"
    );
  }
  function card(room, entry, place = "main", ownsInput = true) {
    if (!room.team || entry.withdrawn) return "";
    if (entry.teamSummary) return sourceLinks(room, entry);
    const run = entry.teamRun;
    if (!run)
      return writable() && canPlanTeam(room, entry, reader())
        ? button("分工协作", "team.open", entry.id, "contextchip")
        : "";
    const active = ["active", "failed", "budget"].includes(run.status);
    const manage = active && writable() && [run.actor, room.team.creator, "owner"].includes(reader());
    const canRetry = writable() && run.actor === reader() && active && run.used < run.budget;
    const retryButton = step => button("重试" + esc(bot(step.assistant)?.name || "助手"),
      "team.retry", entry.id + ":" + step.key, "textbtn");
    const live = [];
    const rows = run.steps
      .map((step) => {
        const subject = step.key === "summary" ? "汇总" : run.primary === step.key ? "交稿" : "复核";
        const name = bot(step.assistant)?.name;
        const task = step.task && getSpace().tasks.find(t => t.id === step.task && t.teamOrigin === entry.id);
        const issue = subject === "复核" && step.result && file(step.result)?.body.split(/\r?\n/).find(line =>
          /^\s*(?:[-*#]+\s*)?(?:分歧|待核实|待确认|证据缺口)\s*[：:]/.test(line));
        const model = step.modelSelection || entry.modelSelections?.[step.assistant] ||
          task?.modelSelection || run.providerBindings?.[step.assistant] || run.providerDefault;
        const retry = canRetry && step.status === "failed";
        const stop = manage && task && !step.result && ["queued", "ready", "running"].includes(task.status);
        if (task && !step.result && !task.replyMessage && active && (task.status === "running" || task.status === "waiting" && ownsInput))
          live.push('<div class="team-step team-live-reply"><b>' + esc(name) + '</b>' +
            (task.status === "waiting" ? question?.(task, place) || "" : stream?.(task) || "") + "</div>");
        return (
          '<div class="team-step" data-team-step="' + esc(step.key) + '"><div class="team-row"><b>' +
          (bot(step.assistant) ? portrait(bot(step.assistant)) : "") +
          subject +
          " · " +
          esc(name) +
          "</b><span>" +
          (step.result
            ? button("查看交稿", "doc", step.result, "textbtn")
            : esc(step.stoppedByUser ? "已停止" : labels[step.status] || step.status)) +
          (retry ? retryButton(step) : "") +
          (stop ? button("停止" + esc(name) + "的" + subject, "team.stopStep", entry.id + ":" + step.key, "textbtn") : "") +
          "</span></div>" + (issue ? "<small class=\"team-review-notice\">" + esc(issue.trim().slice(0, 180)) + "</small>" : "") +
          (model ? chatModelReceipt?.({ [step.assistant]: model }) || "" : "") +
          (task ? trace?.(task, "team-" + place, step.result ? file(step.result) : null, { force: true }) || "" : "") +
          "</div>"
        );
      })
      .join("");
    const unassigned = (run.unassigned || []).map(bot).filter(Boolean).map((person) => person.name);
    const rest = unassigned.length ? "<small>未参与 · " + esc(unassigned.join("、")) + "</small>" : "";
    const process = button("查看协作过程", "trace.open", traceKey({ origin: entry.id }), "textbtn trace-open");
    if (run.status === "completed") {
      const summary = run.steps.find(step => step.key === "summary");
      const main = summary || run.steps.find(step => step.key === run.primary);
      return '<section class="team-finished" aria-label="协作进度"><details class="turn-activity" data-log-view="' +
        esc(place + "-team-" + entry.id) + '"><summary><strong>' + (summary ? "已汇总" : "已交稿") + '</strong> · ' +
        esc(bot(main?.assistant)?.name || "助手") + '</summary>' + rows + rest +
        '<small>执行尝试 ' + run.used + ' / ' + run.budget + '</small></details>' + process + '</section>';
    }
    const summary = teamTraceSummary(run, bot) || labels[run.status];
    const retries = canRetry ? run.steps.filter(step => step.status === "failed").map(retryButton).join("") : "";
    return (
      '<section class="team-status" aria-label="协作进度"><details class="turn-activity" data-log-view="' +
      esc(place + "-team-" + entry.id) + '"><summary>' + esc(summary) + '</summary>' +
      rows + rest + "<small>执行尝试 " + run.used + " / " + run.budget + "</small>" +
      (manage ? '<div class="team-controls">' + button("停止协作", "team.cancel", entry.id, "textbtn") +
        button("撤回授权", "team.revoke", entry.id, "textbtn") + "</div>" : "") + "</details>" +
      process + (retries ? '<div class="team-next-actions">' + retries + '</div>' : "") + live.join("") +
      (run.reason
        ? "<p>" + esc(run.reason) + "</p>"
        : run.status === "budget"
          ? "<p>继续协作需要重新安排分工并确认授权。执行次数与模型计费分开统计。</p>"
          : "") +
      "</section>"
    );
  }
  function open(room, entry, onSent) {
    const s = getSpace(),
      team = room.team;
    const lead = bot(team.lead);
    const people = team.assistants.map(bot).filter(Boolean);
    const baseContext = modelContext?.(room, entry.id), choices = new Map();
    let updatePlan = () => {}, submitting = false;
    const context = baseContext && {
      ...baseContext, label: "仅本次分工",
      get: person => choices.has(person.id) ? choices.get(person.id) ?? person.modelSelection :
        chatModels.selection(baseContext, person),
      set: (person, ref) => {
        choices.set(person.id, ref);
        updatePlan();
      },
    };
    if (people.length < 2 || !lead) return toast("请先在群里添加两位助手并指定总控");
    const files = (entry.docs || [])
      .map(file)
      .filter((d) => d && !d.deletedAt && (!d.privateOwner || d.privateOwner === room.privateOwner));
    const proposal = suggestDivision(entry.body, people, lead.id, files.length > 0);
    const preferred = proposal.find(r=>r.primary).id;
    const options = people
      .map(
        (a) =>
          '<option value="' +
          esc(a.id) +
          '"' +
          (a.id === preferred ? " selected" : "") +
          ">" +
          esc(a.name) +
          "</option>",
      )
      .join("");
    const members = people
      .map((a, i) => {
        const { selected, instruction } = proposal[i];
        return (
          '<fieldset data-participant="' + esc(a.id) +
          '"><legend><input id="team-join-'+i+'" type="checkbox" name="join" ' +
          (selected ? "checked" : "") +
          '><label for="team-join-'+i+'">'+portrait(a)+esc(a.name)+(a.engine==="local"?"<small>本地归档</small>":"")+'</label></legend>'+
          "<div" +
          (selected ? "" : " hidden") +
          '><small data-team-role></small><span id="teamModel-' + i + '"></span><label>分工要求<textarea name="instruction" maxlength="1000" rows="2">' +
          esc(instruction) +
          "</textarea></label>" +
          '<details><summary>执行顺序</summary><label>先等谁交稿<select name="after"><option value="">并行开工</option>' +
          people
            .filter((b) => b.id !== a.id)
            .map((b) => '<option value="' + esc(b.id) + '">' + esc(b.name) + "</option>")
            .join("") +
          "</select></label></details>" +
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
                    esc(documentIdentity(getSpace(), d)) +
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
      '<div class="team-plan"><section class="team-brief" aria-label="开始前核对">' +
        '<p class="team-estimate" role="status"></p>' +
        '<p>回到「' + esc(room.name) + '」的' + (onSent ? '这条新消息' : '原话题') +
        ' · 群成员可见需求和稿件</p><ul data-team-scope></ul>' +
        '<small>调用上限含重试与汇总。供应商费用按实际用量结算。</small></section>' +
        '<label>交稿人<select name="primary">'+options+'</select></label>' +
        '<details class="team-request"><summary>查看原要求</summary><p class="handoff-preview">' +
        esc(entry.body) +
        "</p></details>" + '<div class="team-people">'+members+'</div>'+
        (files.length
          ? '<p>群成员可见需求、附件和交稿。每位助手只读取为它勾选的附件及指定的前序稿。汇总可能包含原文。</p>'
          : '<p>确认后，群成员都能看到需求和交稿。</p>') +
        '<details class="team-advanced"><summary>可选汇总、调用上限与失败处理</summary><div class="team-settings">' +
        '<label>另设汇总助手<select name="summaryAssistant"><option value="">不另外汇总</option>' +
        people.map(person => '<option value="' + esc(person.id) + '">' + esc(person.name) + '</option>').join("") +
        '</select></label><span id="teamLeadModel" hidden></span>' +
        '<label>调用预算（含重试和汇总）<input type="number" name="budget" min="2" max="100" required value="3"></label>' +
        '<label>停止条件<select name="stop"><option value="pause">首次失败暂停后续</option><option value="continue">独立步骤继续</option></select></label></div>' +
        "<small>每个步骤占一次，预算用完即停。已启动的步骤可完成。本地归档只整理材料，不做模型判断。</small></details>" +
        '</div>',
      async (f) => {
        if (s.id !== getSpace().id) throw Error("空间已切换，请重新确认");
        if (submitting) return;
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
        const summary = bot(f.get("summaryAssistant"));
        const plan = {
          channel: room.id,
          ...(onSent ? { draft: entry.body, docs: entry.docs } : { id: entry.id }),
          expectedRevision: entry.editRevision || 0,
          signature: teamSignature(room),
          summaryAssistant: summary?.id || "",
          leadRevision: summary?.profileRevision || 0,
          primary: f.get("primary"),
          steps,
          budget: Number(f.get("budget")),
          stop: f.get("stop"),
          ...chatModels?.payload(context, [...steps.map(step => bot(step.assistant)), ...(summary ? [summary] : [])], true),
        };
        submitting = true;
        try {
          await cmd("team.confirm", plan);
          onSent?.();
        } finally {
          submitting = false;
          queueMicrotask(updatePlan);
        }
      },
      onSent ? "发送并开始协作" : "确认分工",
    );
    const rows = [...document.querySelectorAll("#modalForm [data-participant]")];
    const form=document.getElementById("modalForm");
    form.querySelector("footer").insertAdjacentHTML("beforebegin",
      '<div class="team-feedback"><p class="team-missing" role="status" hidden></p><p role="alert" data-form-error></p></div>');
    if (context) {
      rows.forEach((row, index) => {
        const assistant = bot(row.dataset.participant);
        chatModels.mount(row.querySelector("#teamModel-" + index), { ...context, bots: [assistant] });
      });
    }
    const primary=form.elements.primary;
    const summaryChoice=form.elements.summaryAssistant;
    summaryChoice.onchange = () => {
      const slot = form.querySelector("#teamLeadModel");
      const summary = bot(summaryChoice.value);
      slot.replaceChildren();
      slot.hidden = !summary;
      if (summary && context)
        chatModels.mount(slot, { ...context, bots: [summary], title: "汇总模型 · " + summary.name });
    };
    function cost(person) {
      if (person.engine === "local") return { label: "本地归档 · 无模型费用" };
      const selection = context && context.get(person);
      if (!selection) return { label: (person.model || "引擎默认") + " · 本机引擎账户" };
      const { row, invalid } = modelDisplay(modelCatalog(), selection);
      return { label: (row?.displayName || selection.modelId) + " · " + (row?.providerName || selection.providerId) +
        "（供应商计费）", invalid };
    }
    function refresh(){
      const selected=rows.filter(row=>row.querySelector("[name=join]").checked);
      const chosen=new Set(selected.map(row=>row.dataset.participant));
      const limited=[primary,...rows.map(row=>row.querySelector("[name=after]"))];
      for(const select of limited){
        for(const option of select.options) option.disabled=!!option.value && !chosen.has(option.value);
        if(!chosen.has(select.value)) select.value=select===primary ? selected[0]?.dataset.participant || "" : "";
      }
      for(const row of rows){
        const active=chosen.has(row.dataset.participant);
        row.querySelector(":scope > div").hidden=!active;
        row.querySelector("textarea").required=active;
        row.querySelector("[data-team-role]").textContent = row.dataset.participant === primary.value ? "交稿人" : "复核";
      }
      const minimum=chosen.size+Number(Boolean(summaryChoice.value));
      form.elements.budget.min=String(Math.max(2,minimum));
      for (const row of rows) {
        const select = row.querySelector("select");
        row.querySelector("summary").textContent = select.value
          ? "等待 " + select.selectedOptions[0].textContent + " 交稿" : "执行顺序 · 并行";
      }
      form.querySelector(".team-estimate").textContent=chosen.size<2 ? "请至少选择两位参与者。" :
        (bot(primary.value)?.name || "助手")+"交稿 · "+
        selected.filter(row => row.dataset.participant !== primary.value).map(row => bot(row.dataset.participant)?.name).join("、")+"独立复核"+
        (summaryChoice.value ? " · "+bot(summaryChoice.value).name+"另行汇总" : "")+
        " · 计划 "+minimum+" 步 · 调用上限 "+(form.elements.budget.value || "未填");
      const charges = [];
      const scope = selected.map(row => {
        const person = bot(row.dataset.participant);
        const model = cost(person);
        charges.push(model);
        const after = bot(row.querySelector("[name=after]").value);
        const allowed = [...row.querySelectorAll("[name=grant]:checked")].map(control => {
          const item = files.find(d => d.id === control.value);
          return documentIdentity(getSpace(),item);
        });
        return '<li><b>' + esc(person.name) + '</b> · ' + esc(after ? "等 " + after.name + " 交稿后开始" : "并行开始") +
          '<br>材料 · ' + esc(allowed.join("、") || "无附加授权") + '<br>模型与费用 · ' + esc(model.label) + '</li>';
      });
      const summarizer = bot(summaryChoice.value);
      if (summarizer) {
        const model = cost(summarizer);
        charges.push(model);
        scope.push('<li><b>' + esc(summarizer.name) + ' · 汇总</b> · 收齐前序贡献后开始<br>模型与费用 · ' + esc(model.label) + '</li>');
      }
      form.querySelector("[data-team-scope]").innerHTML = scope.join("");
      const missing = selected.filter(row => bot(row.dataset.participant)?.engine === "local" &&
        !row.querySelector("[name=after]").value && !row.querySelector("[name=grant]:checked"));
      const note = form.querySelector(".team-missing");
      const coverageError = missing.length ? missing.map(row => bot(row.dataset.participant).name).join("、") +
        "只能归档材料。" + (files.length ? "请勾选要交给它的附件。" : "请先附上材料，或改选能直接写作的助手。") +
        "也可以在「执行顺序」里选择等其他助手交稿。" : "";
      const budgetError = form.elements.budget.validity.valid ? "" : "调用上限须为 " + Math.max(2, minimum) + "–100 的整数。";
      note.textContent = [coverageError, budgetError, charges.find(model => model.invalid)?.invalid].filter(Boolean).join(" ");
      note.hidden = !note.textContent;
      form.querySelector("footer .primary").disabled = submitting || chosen.size < 2 || !primary.value || !!note.textContent;
    }
    form.addEventListener("change",refresh);
    form.elements.budget.addEventListener("input",refresh);
    updatePlan = refresh;
    refresh();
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
    if (op === "team.stopStep") {
      const run = entry.teamRun;
      const target = run.steps.find(row => row.key === step);
      const name = bot(target?.assistant)?.name;
      if (!target || !name) return;
      const others = run.steps.filter(row => row !== target && !row.result);
      const continuing = others.filter(row => row.status === "running" ||
        (run.stop === "continue" && row.status === "queued")).map(row => bot(row.assistant)?.name).filter(Boolean);
      const next = continuing.length ? continuing.join("、") + "可继续当前分工。" : "当前没有其他可继续的步骤。";
      const waiting = others.some(row => ["blocked", "ready"].includes(row.status)) ?
        "下游步骤继续等待必要稿件。" : "";
      modal("停止" + name + "的这一步", "<p>" + esc(next + waiting) + "</p>",
        () => cmd(op, { channel: room.id, id, step, expectedAttempts: target.attempts }), "确认停止这一步");
      return;
    }
    const title = op === "team.revoke" ? "撤回授权" : "停止协作";
    modal(
      title,
      "<p>停止本轮未完成的步骤和后续汇总。已发出的请求无法收回，已交稿件保留在本话题。</p>",
      () => cmd(op, { channel: room.id, id }),
      "确认" + title,
    );
  }
  return { card, act, preview: open };
}
