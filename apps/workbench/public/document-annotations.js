import { userError } from "./user-error.js";
function element(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}

function button(text, action, cls = "btn") {
  const el = element("button", cls, text);
  el.type = "button";
  el.onclick = action;
  return el;
}

export function documentAnnotationTarget(doc, fileIndex = -1) {
  const file = doc.files?.[fileIndex];
  return {
    docId: doc.id, fileIndex, revision: doc.task ? doc.version : doc.revision || 1,
    path: file ? file.path : doc.filePath || doc.title, text: file ? file.text : doc.body,
  };
}

const mounted = new WeakMap();

export function attachDocumentAnnotations(target, { pane, externalTrigger = false, ...options }) {
  const preview = pane.querySelector("#documentPreview");
  const toolbar = pane.querySelector("#documentReaderActions");
  const prior = mounted.get(pane);
  if (prior?.panel.isConnected && sameDocumentTarget(prior.target, target)) {
    if (externalTrigger) prior.useExternalTrigger();
    return prior;
  }
  prior?.reset();
  const panel = element("section");
  const external = externalTrigger && pane.querySelector("[data-document-comment]");
  if (external) {
    panel.id = "readerAnnotations";
    external.setAttribute("aria-controls", panel.id);
  }
  panel.hidden = true;
  preview.before(panel);
  const review = mountDocumentAnnotations({ ...options, panel, target });
  const toggle = button("文档批注", open);
  toggle.setAttribute("aria-expanded", "false");
  toggle.onpointerdown = (event) => event.preventDefault();
  if (!externalTrigger && !toolbar.querySelector('[data-act="reader.comment"], [data-document-comment]'))
    toolbar.prepend(toggle);
  function open() {
    panel.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    if (external) external.setAttribute("aria-expanded", "true");
    review.render();
  }
  toggle.onclick = () => panel.hidden ? open() : close();
  function close() {
    panel.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    if (external) external.setAttribute("aria-expanded", "false");
  }
  const controller = { target, panel, open, close, refresh: review.refresh, useExternalTrigger: () => toggle.remove(),
    chooseHtml(range) {
      if (!options.html || options.readOnly || !range?.htmlAnchor) return false;
      open();
      return review.choose(range);
    }, reset() {
    close();
    if (external) external.removeAttribute("aria-controls");
    panel.remove();
    toggle.remove();
    if (mounted.get(pane) === controller) mounted.delete(pane);
  } };
  mounted.set(pane, controller);
  return controller;
}

function sameDocumentTarget(a, b) {
  return a.docId === b.docId && a.fileIndex === b.fileIndex && a.revision === b.revision &&
    a.path === b.path && a.text === b.text;
}

export function openDocumentAnnotations(target, options) {
  const controller = attachDocumentAnnotations(target, { ...options, externalTrigger: true });
  controller.open();
  return controller;
}

const feedbackLabel = {
  changed: "已提修改", unchanged: "未改", needs_confirmation: "需确认",
};

export function mountDocumentAnnotations({ panel, target, liveDoc, task, bots, cmd, selected, locate, openDoc,
  readOnly = false, legacyReview, html = false }) {
  const { text, ...reference } = target;
  const recipients = new Map();
  const included = new Set();
  let pending, draft = "", selection, last, error = "", busy = false;
  panel.classList.add("document-annotations");
  panel.setAttribute("aria-label", "文档批注");
  panel.toggleAttribute("data-html-review", html);

  function related() {
    const doc = liveDoc();
    const rows = (doc?.annotationReviews || []).filter((row) => row.target.fileIndex === target.fileIndex);
    const current = rows.filter((row) => row.target.path === target.path && row.target.revision === target.revision);
    const history = rows.filter((row) => !current.includes(row));
    const live = doc && documentAnnotationTarget(doc, target.fileIndex);
    const team = doc?.annotationTeam;
    const sameSource = live && !doc.deletedAt && text.trim() && !(target.fileIndex === -1 && doc.files?.length) &&
      live.path === target.path && live.revision === target.revision && live.text === text;
    const savedDraft = html && current.find(row => row.savedDraft)?.savedDraft;
    const outdated = !sameSource || Boolean(savedDraft) || (doc?.task && task(doc.task)?.versions.at(-1) !== doc.id);
    const eligible = bots.filter((bot) => (["codex", "claude"].includes(bot.engine) ||
      (bot.engine !== "local" && bot.modelSelection)) && (!team || team.assistants.includes(bot.id)));
    return { current, history, team, outdated, eligible, sameSource, savedDraft };
  }

  async function submit(op, params, success) {
    if (busy) return;
    busy = true;
    error = "";
    panel.setAttribute("aria-busy", "true");
    try {
      const id = await cmd(op, { target: reference, ...params });
      success?.(id);
    } catch (e) {
      error = userError(e);
    } finally {
      busy = false;
      panel.removeAttribute("aria-busy");
      render();
    }
  }

  function quoteBlock(row, label) {
    const details = element("details", "annotation-quote");
    details.append(element("summary", "", label), element("blockquote", "", row.quote));
    return details;
  }

  function noteCard(row, { outdated, eligible, sameSource }, archived = false) {
    const card = element("article", "annotation-card");
    const header = element("div", "annotation-card-head");
    const run = row.assignment && task(row.assignment.task);
    const state = row.feedback ? feedbackLabel[row.feedback.status]
      : run?.annotationStale || archived ? "旧版"
      : !row.assignment ? "未分发"
      : ["failed", "paused"].includes(run?.status) ? "未收到反馈"
      : "等待反馈";
    const scope = row.htmlAnchor ? (row.htmlAnchor.kind === "area" ? "区域批注" : "元素批注") :
      row.scope === "whole" ? "全文意见" : "选段意见";
    header.append(element("strong", "", scope + " · v" + row.target.revision),
      element("span", "annotation-status", state));
    card.append(header, element("p", "annotation-note", row.note),
      quoteBlock(row, row.scope === "whole" ? "查看全文范围" : "查看批注引文"));
    if (locate && !archived && (!outdated || (row.htmlAnchor && sameSource)))
      card.append(button("定位原文", () => locate(row)));
    if (!row.assignment && !archived && !outdated && eligible.length) {
      const label = element("label", "annotation-recipient", "收件助手");
      const pick = element("select");
      pick.add(new Option("暂不分发", ""));
      for (const bot of eligible) pick.add(new Option(bot.name, bot.id));
      pick.value = recipients.get(row.id) || "";
      pick.onchange = () => {
        recipients.set(row.id, pick.value);
        updatePrepare();
      };
      label.append(pick);
      card.append(label);
      if (row.htmlAnchor) {
        const check = element("input");
        check.type = "checkbox";
        check.checked = included.has(row.id);
        check.onchange = () => {
          if (check.checked) included.add(row.id);
          else included.delete(row.id);
          updatePrepare();
        };
        const send = element("label", "annotation-recipient");
        send.append(check, document.createTextNode(" 本条参与分发"));
        card.append(send);
      }
    }
    if (row.assignment) card.append(element("small", "", "处理者 · " + row.assignment.name));
    if (!outdated && !archived && !run?.annotationStale && ["failed", "paused"].includes(run?.status))
      card.append(button("重试此条", () => submit("annotation.resume", { note: row.id })));
    if (row.feedback) {
      const feedback = row.feedback;
      const decision = { note: row.id, feedback: feedback.id, revision: row.revision };
      card.append(element("p", "annotation-reason", feedback.reason));
      for (const [index, change] of feedback.changes.entries()) {
        const line = element("section", "annotation-change");
        line.setAttribute("aria-label", "修改 " + (index + 1));
        line.append(element("del", "", change.before), element("ins", "", change.after || "删除此段"));
        const controls = element("div", "annotation-actions");
        const choice = row.choices[index];
        controls.append(element("small", "", choice === true ? "已接受" : choice === false ? "已拒绝" : "待取舍"));
        if (!outdated && !archived) {
          for (const [label, accept] of [["接受", true], ["拒绝", false]]) {
            const control = button(label, () => submit("annotation.choose", { ...decision, index, accept: choice === accept ? null : accept }));
            control.setAttribute("aria-pressed", String(choice === accept));
            controls.append(control);
          }
        }
        line.append(controls);
        card.append(line);
      }
      const resolution = element("div", "annotation-actions");
      resolution.append(element("small", "", row.resolved ? "意见已解决" : "意见未解决"));
      if (!outdated && !archived && feedback.status !== "needs_confirmation" && row.choices.every((choice) => choice !== null))
        resolution.append(button(row.resolved ? "重新打开意见" : "标为已解决",
          () => submit("annotation.resolve", { ...decision, resolved: !row.resolved })));
      card.append(resolution);
    }
    return card;
  }

  function currentAssignments() {
    return related().current.filter((row) => !row.assignment && recipients.get(row.id) &&
      (!row.htmlAnchor || included.has(row.id)))
      .map((row) => ({ note: row.id, assistant: recipients.get(row.id) }));
  }

  function updatePrepare() {
    const prepare = panel.querySelector("[data-annotation-prepare]");
    if (prepare) prepare.disabled = !currentAssignments().length;
  }

  function choose(range) {
    if (readOnly || busy || pending || related().outdated || (html && !range?.htmlAnchor)) return false;
    error = "";
    if (html && selection && draft.trim()) {
      error = "请先保存或取消正在编辑的意见，再圈选下一处。";
      locate?.({ ...selection, target });
      render();
      panel.querySelector("textarea")?.focus();
      return false;
    }
    selection = { ...range, scope: range.scope || "selection" };
    render();
    panel.querySelector("textarea")?.focus();
    return true;
  }

  function confirmation({ current, team, eligible, outdated }) {
    const preview = element("section", "annotation-confirmation");
    preview.append(element("h4", "", "确认分发范围"),
      element("p", "", team
        ? "只向所选群内助手提供对应批注和引文。群内会显示处理状态。"
        : html ? "各助手只收到勾选批注的圈选文字。你的私信可查看处理过程。" :
          "各助手只收到自己获准的批注和引文。处理状态在你的助手私信中可见。"));
    for (const entry of pending.assignments) {
      const row = current.find((item) => item.id === entry.note);
      if (!row) continue;
      preview.append(element("strong", "", eligible.find((bot) => bot.id === entry.assistant)?.name || "助手已不可用"),
        element("p", "", row.note), quoteBlock(row, "核对发送的引文 · " + row.quote.length + " 字符"));
    }
    const changed = outdated || (team?.revision ?? null) !== pending.teamRevision;
    if (changed) preview.append(element("p", "", "原文或收件范围已变化，请返回重新核对。"));
    const controls = element("div", "annotation-actions");
    const send = button("确认分发", () => submit("annotation.dispatch", pending, () => {
      recipients.clear();
      included.clear();
      pending = undefined;
    }), "btn primary");
    send.disabled = changed;
    controls.append(button("返回批注", () => { pending = undefined; render(); }), send);
    preview.append(controls);
    return preview;
  }

  function render() {
    if (!panel.isConnected) return;
    const data = related();
    const { current, history, team, outdated, eligible, savedDraft } = data;
    last = snapshotKey(data);
    const header = element("div", "annotation-card-head");
    header.append(element("h3", "", "文档批注"), element("span", "", "v" + target.revision));
    panel.replaceChildren(header);
    if (legacyReview) panel.append(button("审阅原文与已有批注", legacyReview));
    if (readOnly) return;
    if (error) {
      const alert = element("p", "annotation-error", error);
      alert.setAttribute("role", "alert");
      panel.append(alert);
    }
    if (pending) return panel.append(confirmation(data));
    if (outdated) {
      panel.append(element("p", "annotation-error", "旧版批注已保留，请在最新稿继续审阅。"));
      if (savedDraft && openDoc) panel.append(button("打开 HTML 修订稿", () => openDoc(savedDraft, { fileIndex: target.fileIndex })));
    } else {
      const controls = element("div", "annotation-actions");
      let pressedRange;
      const add = button(html ? "添加圈选批注" : "添加选段批注", (event) => {
        const range = event.detail > 0 && pressedRange ? pressedRange : selected?.();
        pressedRange = undefined;
        if (!range || !choose(range)) {
          error = html ? "请先在 HTML 预览中选择元素或区域。" : "请先在正文中选中文字。";
          render();
        }
      });
      add.onpointerdown = (event) => {
        pressedRange = selected?.();
        event.preventDefault();
      };
      add.onpointercancel = () => { pressedRange = undefined; };
      controls.append(add);
      if (!html) controls.append(button("添加全文批注", () => choose({ start: 0, end: text.length, scope: "whole" })));
      panel.append(controls);
      if (selection) {
        const quote = html ? selection.quote : text.slice(selection.start, selection.end);
        panel.append(quoteBlock({ quote }, selection.scope === "whole" ? "全文范围" : "当前选段"));
        const label = element("label", "annotation-input", "批注意见");
        const input = element("textarea");
        input.rows = 2;
        input.maxLength = 2000;
        input.value = draft;
        input.oninput = () => { draft = input.value; };
        label.append(input);
        const buttons = element("div", "annotation-actions");
        buttons.append(button("取消编辑", () => { selection = undefined; draft = ""; render(); }),
          button("保存意见", () => submit("annotation.add", { ...selection, quote, note: input.value }, () => {
            draft = ""; selection = undefined;
          }), "btn primary"));
        panel.append(label, buttons);
      }
    }
    for (const row of current) panel.append(noteCard(row, data));
    if (!outdated && current.some((row) => !row.assignment)) {
      if (!eligible.length) panel.append(element("p", "", "当前范围没有可处理批注的助手。"));
      else {
        const prepare = button("核对收件人与引文", () => {
          pending = { assignments: currentAssignments(), teamRevision: team?.revision ?? null };
          render();
        }, "btn primary");
        prepare.dataset.annotationPrepare = "";
        prepare.disabled = !currentAssignments().length;
        panel.append(prepare);
      }
    }
    if (!outdated && current.some((row) => row.choices?.includes(true))) {
      const choices = current.map((row) => ({ id: row.id, feedback: row.feedback?.id, choices: row.choices || [] }));
      panel.append(button("用已接受修改保存修订稿", () => submit("annotation.save", { choices },
        html ? id => openDoc?.(id, { fileIndex: target.fileIndex }) : openDoc), "btn primary"));
    }
    if (history.length) {
      const detail = element("details", "annotation-history");
      detail.append(element("summary", "", "查看旧版批注 · " + history.length));
      for (const row of history) detail.append(noteCard(row, data, true));
      panel.append(detail);
    }
  }

  function snapshotKey({ current, history, team, outdated }) {
    return JSON.stringify([current, history, team, outdated, current.map((row) => {
      const run = task(row.assignment?.task);
      return [run?.status, run?.annotationStale];
    })]);
  }
  function refresh() {
    if (!panel.hidden && !busy && last !== snapshotKey(related())) render();
  }
  return { render, refresh, choose };
}
