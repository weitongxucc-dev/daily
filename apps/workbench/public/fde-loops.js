import { userError } from "./user-error.js";
import { deliveryPage } from "./delivery-pages.js";
import { openOriginal, locationLabel } from "./original-evidence.js";

const stages = [
  ["intake", "线索触发"], ["collect", "采上下文"], ["cocreate", "诊断与方案"],
  ["deliver_verify", "交付与业务验收"], ["closed", "已业务消项"],
];
const kinds = [["interview", "访谈"], ["recording", "录音"], ["document", "文档"], ["mcp", "只读 MCP"]];
const statuses = [["pending", "待采集"], ["fulfilled", "已回填"], ["unavailable", "暂不可得"]];
const stances = [["supporting", "支持"], ["contradicting", "反证"], ["limitation", "局限"]];
const observations = [["statement", "口述"], ["record", "记录"], ["unknown", "待核实"]];
const decisions = [["pending", "待业务验证"], ["observe", "继续观察"], ["iterate", "重开迭代"], ["closed", "业务消项"]];
const label = (options, value) => options.find(([key]) => key === value)?.[1] || value;

export function loopPages({
  S, state, esc, button: btn, ib, modal, cmd, render, sideHead, select, goTask, go, date, toast, task, openDeliveryPage,
}) {
  const cursors = new Map(), drafts = new Map();
  const writable = () => state().actorRole !== "viewer";
  const cursor = () => {
    const key = S().id;
    if (!cursors.has(key)) cursors.set(key, { filter: "active", selected: "", showDiagnosis: true });
    return cursors.get(key);
  };
  const allLoops = () => S().loops || [];
  function visibleLoops() {
    return allLoops().filter((loop) => {
      if (cursor().filter === "verified") return loop.stage === "closed";
      if (cursor().filter === "waiting") return loop.stage !== "closed" &&
        loop.collectionCards.some((card) => card.status === "pending");
      return loop.stage !== "closed";
    });
  }
  const current = () => visibleLoops().find((loop) => loop.id === cursor().selected) || visibleLoops()[0];
  const sharedRooms = () => S().channels.filter((room) => !room.privateOwner);
  const sharedDocs = () => S().docs.filter((doc) => !doc.privateOwner);
  const primary = (text, action, id = "") => btn(text, action, id, "btn primary");
  const error = '<p class="fde-error" data-form-error role="alert"></p>';
  const text = (label, name, value = "", { required = false, lines = 0, max = 120 } = {}) =>
    '<label>' + esc(label) + (lines
      ? '<textarea name="' + name + '" rows="' + lines + '" maxlength="' + max + '"' +
        (required ? " required" : "") + ">" + esc(value) + "</textarea>"
      : '<input name="' + name + '" value="' + esc(value) + '" maxlength="' + max + '"' +
        (required ? " required" : "") + ">") + "</label>";
  const note = (value) => value ? '<p class="fde-text">' + esc(value) + "</p>" : "";
  const docButton = (id, location = "") => {
    const doc = S().docs.find((d) => d.id === id);
    const text = (doc?.title || "原资料") + (location ? " · " + location : "");
    return doc ? btn(esc(text), "doc", id, "quote") : '<small>' + esc(text) + "</small>";
  };
  const evidenceButton = (entry) => {
    const doc = S().docs.find((row) => row.id === entry.sourceDocId);
    return btn(esc((doc?.title || "原资料") + " · " + entry.location), "fde.locate", entry.id, "quote");
  };
  async function locateEvidence(loop, id) {
    const entry = loop.evidence.find((row) => row.id === id);
    const doc = S().docs.find((row) => row.id === entry?.sourceDocId);
    if (!doc) throw Error("原资料不可用");
    if (entry.pagePath) return openDeliveryPage(entry);
    let source = doc;
    if (!doc.task && entry.sourceRevision && entry.sourceRevision !== (doc.revision || 1)) {
      const space = S().id;
      const query = new URLSearchParams({ space, id: doc.id, to: String(entry.sourceRevision) });
      const res = await fetch("/api/library?" + query);
      if (!res.ok) throw Error("引用的历史版本当前不可用");
      source = await res.json();
      if (S().id !== space || current()?.id !== loop.id) return;
    }
    const range = /^L(\d+)(?:\s*[-–]\s*L?(\d+))?$/i.exec(entry.location.trim());
    const lines = !doc.blob && source?.body?.split(/\r?\n/);
    let content = note(entry.observation);
    const first = Number(range?.[1]), last = Number(range?.[2] || first);
    const normalized = source?.body?.replace(/\r\n?/g, "\n");
    if (entry.sourceCommentId && typeof normalized === "string" &&
      normalized.slice(entry.start, entry.end) === entry.quote) {
      content += '<pre class="docbody">' + esc(normalized.slice(Math.max(0, entry.start - 110), entry.start)) +
        "<mark>" + esc(entry.quote) + "</mark>" + esc(normalized.slice(entry.end, entry.end + 110)) + "</pre>";
    } else if (lines && range && first >= 1 && last >= first && last <= lines.length) {
      const start = Math.max(0, first - 3), end = Math.min(lines.length, last + 2, first + 80);
      content += '<pre class="docbody">' + lines.slice(start, end).map((line, index) => {
        const n = start + index + 1, value = "L" + n + "  " + esc(line);
        return n >= first && n <= last ? "<mark>" + value + "</mark>" : value;
      }).join("\n") + "</pre>";
      if (last > end) content += note("所选范围较长，打开原资料可查看其余行。");
    } else if (doc.blob?.mime?.startsWith("audio/") || doc.blob?.mime?.startsWith("video/")) {
      const time = /^(?:(\d+):)?(\d+):([0-5]\d)$/.exec(entry.location.trim());
      if (time) {
        const tag = doc.blob.mime.startsWith("audio/") ? "audio" : "video";
        const seconds = Number(time[1] || 0) * 3600 + Number(time[2]) * 60 + Number(time[3]);
        content += "<" + tag + ' controls preload="metadata" src="/media/' + encodeURIComponent(doc.id) +
          '#t=' + seconds + '"></' + tag + ">";
      }
    }
    modal("来源定位", note((source?.title || doc.title) + " · " + entry.location +
      (entry.sourceRevision ? " · v" + entry.sourceRevision : "")) + content + btn("打开当前原资料", "doc", doc.id));
  }
  function section(title, body, action = "") {
    return '<section class="fde-section"><header><h2>' + esc(title) + "</h2>" + action +
      "</header>" + body + "</section>";
  }
  function side() {
    const filters = [["waiting", "等我配合"], ["active", "进行中"], ["verified", "已验证"]];
    return sideHead("问题闭环", writable() ? ib("plus", "新建问题闭环", "fde.create") : "") +
      '<nav class="fde-filters" aria-label="筛选闭环">' +
      filters.map(([id, title]) =>
        '<button type="button" class="desk-tab' + (cursor().filter === id ? " active" : "") +
        '" aria-pressed="' + (cursor().filter === id) + '" data-act="fde.filter" data-id="' + id + '">' +
        esc(title) + "</button>").join("") + '</nav><div class="fde-list">' +
      (visibleLoops().map((loop) =>
        '<button type="button" class="desk-room room' + (current()?.id === loop.id ? " selected" : "") +
        '" data-act="fde.pick" data-id="' + esc(loop.id) + '"><span><b>' +
        esc(loop.title) + "</b><small>" + esc(label(stages, loop.stage)) +
        "</small></span></button>").join("") || '<p class="fde-muted">这个筛选下没有闭环。</p>') +
      "</div>";
  }
  function linkedIssues(loop) {
    const rows = loop.linkedIssueIds.map((id) => S().items.find((item) => item.id === id)).filter(Boolean);
    return rows.length ? '<ul class="fde-rows">' + rows.map((item) =>
      '<li>' + btn(esc(item.title), "plan.detail", item.id, "textbtn") +
      '<small>' + esc(({ todo:"待办", doing:"进行中", review:"待过目", done:"已完成", canceled:"已取消" })[item.status]) +
      " · 方案 v" + item.diagnosisVersion + "</small></li>").join("") + "</ul>"
      : '<p class="fde-muted">选定诊断方案后，可以生成关联事项。</p>';
  }
  function verification(loop, canEdit) {
    const v = loop.verification;
    const plan = loop.acceptancePlan;
    const memberName = (id) => id === "owner" ? "本机所有者" : S().members?.find((m) => m.id === id)?.name || "原空间成员";
    const canAgree = canEdit && loop.diagnosisDoc.selectedOptionId &&
      (!plan || [plan.reviewer, "owner"].includes(state().actorId || "owner"));
    return section("业务验收",
      (plan ? note("方案 v" + plan.diagnosisVersion + " · " + memberName(plan.reviewer) + " 验收 · " +
        (plan.mode === "quantitative" ? "指标 " + (plan.comparison === "lte" ? "≤ " : "≥ ") +
          plan.targetValue + "，至少 " + plan.requiredSamples + " 个样本，观察至 " + date(plan.observeUntil) : "定性签收") +
          " · " + plan.definition + " · 基线 " + plan.baseline)
        : note("请在选定方案后约定由谁验收，以及怎样判断现场工作已完成。")) +
      (canAgree ? '<div class="fde-row-actions">' + btn("约定定量验收", "fde.agreeQuant") +
        btn("约定定性签收", "fde.agreeQual") + "</div>" : "") +
      '<div class="fde-verdict"><strong>' + esc(label(decisions, v.decision)) + "</strong>" +
      (v.decidedAt ? '<small>' + esc(v.decidedBy === "owner" ? "本机所有者" :
        S().members?.find((m) => m.id === v.decidedBy)?.name || "空间成员") +
        " · " + esc(date(v.decidedAt)) + "</small>" : "") + "</div>" +
      (v.baseline || v.observed || v.requiredSamples ? '<dl class="fde-facts">' +
        "<dt>业务基线</dt><dd>" + esc(v.baseline) + "</dd><dt>观察结果</dt><dd>" + esc(v.observed) +
        "</dd><dt>观察样本</dt><dd>" + v.sampleCount + " / " + v.requiredSamples +
        "</dd></dl>" : "") + note(v.clientFeedback) +
      (loop.verificationHistory.length > 1
        ? '<details><summary>历次验收决定</summary><ul class="fde-rows">' +
          loop.verificationHistory.slice(0, -1).reverse().map((entry) =>
            "<li><strong>" + esc(label(decisions, entry.decision)) + "</strong><small>" +
            esc(date(entry.decidedAt)) + "</small>" + note(entry.observed) +
            (entry.evidence ? evidenceButton(entry.evidence) : "") + "</li>").join("") + "</ul></details>"
        : "") + (v.evidence ? evidenceButton(v.evidence) : "") +
        (v.observedValue != null ? note("实测值 " + v.observedValue) : ""), canEdit ? btn("记录验收", "fde.verify") : "");
  }
  function inputs(loop, canEdit) {
    const intake = loop.intakeMessages.map((entry) => {
      const { source, body } = entry;
      const original = S().channels.find((room) => room.id === source.channel)?.messages
        .find((message) => message.id === source.id && !message.withdrawn);
      return '<li><div class="fde-meta"><strong>' + esc(source.author) +
        '</strong><small>' + esc(date(source.at)) + (entry.privateOwner ? " · 仅自己可见" : "") +
        "</small>" + (original ? btn("回原消息", "found", source.channel + ":" + source.id, "textbtn") : "") +
        "</div>" + note(body) + entry.docIds.map((id) => docButton(id)).join(" ") + "</li>";
    }).join("");
    const cards = loop.collectionCards.map((card) =>
      '<li id="fde-card-' + esc(card.id) + '"><div class="fde-meta"><strong>' + esc(card.title || label(kinds, card.kind)) +
      "</strong><small>" + esc(label(kinds, card.kind) + " · " + label(statuses, card.status)) + "</small></div>" +
      note(card.prompt) + '<p class="fde-muted">' + esc(card.why) + "</p>" +
      (card.responseText ? '<small>人工回填 · 需核对原始证据</small>' : "") + note(card.responseText) + card.attachmentDocIds.filter(id => !card.recordings?.some(r => r.doc === id)).map((id) => docButton(id)).join(" ") +
      (card.recordings || []).map(recording => '<details><summary>' + esc(recording.title) + " · 转录 v" + recording.revision +
        " · " + (recording.source === "faster-whisper" ? "本地转写" : "手动转录") + "</summary>" +
        recording.entries.map((entry, index) => "<p>" + btn(esc(locationLabel({ kind: "audio", ...entry })),
          "fde.playRecording", card.id + ":" + recording.doc + ":" + index) + " " + esc(entry.quote) + "</p>").join("") +
        "</details>").join("") +
      (canEdit ? '<div class="fde-row-actions">' +
        btn(card.status === "pending" ? "回填采集卡" : "更新答复", "fde.cardRespond", card.id) + "</div>" : "") + "</li>").join("");
    const evidence = loop.evidence.map((entry) =>
      '<li><div class="fde-meta"><strong>' + esc(label(stances, entry.stance)) + "</strong><small>" +
      esc(label(observations, entry.observationType)) + "</small></div>" +
      (entry.pagePath ? note("预期 · " + entry.expected) + note("实测 · " + entry.observation) :
        note(entry.observation)) + evidenceButton(entry) + "</li>").join("");
    return (intake ? section("原始线索", '<ul class="fde-rows">' + intake + "</ul>") : "") +
      section("现场采集卡", cards ? '<ul class="fde-rows">' + cards + "</ul>" :
        '<p class="fde-muted">可以让助手梳理缺失信息，也可以直接派发采集卡。</p>',
      canEdit ? btn("添加采集卡", "fde.cardAdd") : "") +
      section("证据", evidence ? '<ul class="fde-rows">' + evidence + "</ul>" :
        '<p class="fde-muted">从共享资料定位支持证据、反证或局限。</p>',
      canEdit ? btn("添加证据", "fde.evidenceAdd") : "");
  }
  function diagnosisPanel(loop, canEdit) {
    const d = loop.diagnosisDoc;
    const draft = drafts.get(loop.id);
    const generated = S().items.filter((item) => item.fdeSnapshot?.loopId === loop.id &&
      item.diagnosisVersion === d.version).length;
    return '<aside data-fde-scroll="diagnosis" class="fde-diagnosis scrollarea" aria-label="诊断与方案"><header class="fde-panelhead"><div>' +
      '<h2>诊断与方案</h2><small>v' + d.version + "</small></div>" +
      ib("close", "收起诊断与方案", "fde.toggleDiagnosis") + "</header>" +
      '<div class="fde-pad">' + (draft && canEdit ? diagnosisEditor(draft) :
        section("诊断摘要", note(d.summary) || '<p class="fde-muted">由工作组共创并保存诊断结论。</p>',
          canEdit ? btn("编辑方案", "fde.editDiagnosis") : "") +
        section("备选方案", d.options.length ? '<ul class="fde-rows">' + d.options.map((option) =>
          '<li><div class="fde-meta"><strong>' + esc(option.title) + "</strong><small>" +
          (option.kind === "process" ? "非软件流程" : "软件方案") +
          (option.id === d.selectedOptionId ? " · 已选定" : "") + "</small></div>" +
          note(option.description) + "</li>").join("") + "</ul>" : '<p class="fde-muted">尚无备选方案。</p>') +
        section("验收口径",
          '<dl class="fde-facts"><dt>口径</dt><dd>' + esc(d.acceptanceMetric.definition || "待填写") +
          "</dd><dt>基线</dt><dd>" + esc(d.acceptanceMetric.baseline || "待填写") +
          "</dd><dt>观察期</dt><dd>" + esc(d.acceptanceMetric.observationWindow || "待填写") + "</dd></dl>") +
        section("待拆事项", d.draftIssues.length ? '<ul class="fde-rows">' + d.draftIssues.map((entry) =>
          "<li><strong>" + esc(entry.title) + "</strong>" + note(entry.body) + "</li>").join("") + "</ul>"
          : '<p class="fde-muted">在方案中补充事项草稿。</p>',
          canEdit && d.draftIssues.length && d.selectedOptionId
            ? generated >= d.draftIssues.length ? "<small>已生成事项</small>" : primary("生成关联事项", "fde.generate")
            : "")
      ) + "</div></aside>";
  }
  function diagnosisEditor(draft) {
    return '<form id="fde-diagnosis-form" class="fde-editor">' +
      text("诊断摘要", "summary", draft.summary, { lines: 5, max: 12000 }) +
      '<fieldset><legend>备选方案</legend>' + draft.options.map((option, i) =>
        '<div class="fde-editor-row">' + select("方案类型", "kind-" + i, [["process", "非软件流程"], ["software", "软件方案"]], option.kind) +
        text("方案名称", "option-" + i, option.title, { required: true }) +
        text("方案说明", "description-" + i, option.description, { lines: 2, max: 4000 }) +
        btn("移除方案", "fde.removeOption", i, "textbtn") + "</div>").join("") +
      btn("添加备选方案", "fde.addOption") +
      select("选定方案", "selected", [["", "暂不定案"], ...draft.options.map((option, i) =>
        [String(i), option.title || "方案 " + (i + 1)])], draft.selected) +
      '</fieldset><fieldset><legend>验收口径</legend>' +
      text("业务验收口径", "metric", draft.acceptanceMetric.definition, { lines: 2, max: 2000 }) +
      text("业务基线", "baseline", draft.acceptanceMetric.baseline, { lines: 2, max: 2000 }) +
      text("观察期", "window", draft.acceptanceMetric.observationWindow, { max: 300 }) +
      '</fieldset><fieldset><legend>待拆事项</legend>' +
      draft.draftIssues.map((issue, i) => '<div class="fde-editor-row">' +
        text("事项标题", "issue-" + i, issue.title, { required: true }) +
        text("事项说明", "issueBody-" + i, issue.body, { lines: 2, max: 16000 }) +
        btn("移除事项", "fde.removeIssue", i, "textbtn") + "</div>").join("") +
      btn("添加事项草稿", "fde.addIssue") + "</fieldset>" +
      error + '<footer>' + btn("取消编辑", "fde.cancelDiagnosis") +
      '<button class="btn primary" type="submit">保存方案</button></footer></form>';
  }
  function syncDraft(form, draft) {
    const f = new FormData(form);
    draft.summary = f.get("summary");
    draft.selected = f.get("selected");
    draft.acceptanceMetric = { definition: f.get("metric"), baseline: f.get("baseline"), observationWindow: f.get("window") };
    draft.options.forEach((row, i) => Object.assign(row, {
      kind: f.get("kind-" + i), title: f.get("option-" + i), description: f.get("description-" + i),
    }));
    draft.draftIssues.forEach((row, i) => Object.assign(row, {
      title: f.get("issue-" + i), body: f.get("issueBody-" + i),
    }));
    [...form.elements.selected.options].slice(1).forEach((option, i) => {
      option.textContent = draft.options[i].title || "方案 " + (i + 1);
    });
  }
  function observePage(id) {
    const [docId, index] = id.split(":");
    const doc = S().docs.find((row) => row.id === docId), sourceTask = task();
    const pagePath = doc?.files?.[index]?.path;
    if (!writable() || !deliveryPage(S(), sourceTask?.id, docId, doc?.version, pagePath)?.shared)
      throw Error("请选择共享会话中指定稿次的网页");
    const options = allLoops().filter((row) => !row.privateOwner && !row.deletedAt && row.stage !== "closed");
    if (!options.length) throw Error("请先在问题闭环中新建公开问题，或重开一个已消项的问题");
    const space = S().id, actor = state().actorId;
    modal("登记验收观察", note(doc.title + " · 第 " + doc.version + " 稿 · " + pagePath) +
      select("写入公开问题", "loopId", options.map((row) => [row.id, row.title]), sourceTask.fde?.loopId) +
      text("预期结果", "expected", "", { required: true, lines: 2, max: 2000 }) +
      text("实测结果", "observation", "", { required: true, lines: 3, max: 8000 }) +
      select("证据立场", "stance", stances) + error, async (f) => {
        if (space !== S().id || actor !== state().actorId) throw Error("空间或身份已切换，请重新打开网页");
        const loopId = f.get("loopId");
        await cmd("loop.evidenceAdd", { id: loopId, sourceDocId: docId, sourceRevision: doc.version,
          task: sourceTask.id, pagePath, expected: f.get("expected"), observation: f.get("observation"),
          stance: f.get("stance"), observationType: "record" });
        await act("fde.open", loopId);
      }, "写入问题证据");
    document.querySelector('#modalForm select[name="loopId"]')?.focus();
  }
  function main() {
    const loop = current();
    const header = (title, subtitle, actions = "") =>
      '<header class="panehead">' + ib("menu", "切换闭环列表", "sidebar") +
      "<div><h1>" + esc(title) + "</h1><small>" + esc(subtitle) +
      '</small></div><div class="headright">' + actions + "</div></header>";
    if (!loop) return header("问题闭环", S().name) +
      '<div class="fde-empty"><h2>' + (allLoops().length ? "当前没有匹配的闭环" : "从一条客户线索开始") +
      '</h2><p>先记录现场原话和出处，再跟进采集、方案和业务验收。</p>' +
      (writable() ? primary("新建问题闭环", "fde.create") : "<p>请联系有编辑权限的成员添加问题。</p>") + "</div>";
    const canEdit = writable() && loop.stage !== "closed";
    const sessions = [...new Set([...loop.linkedSessionIds,
      ...S().items.filter((item) => loop.linkedIssueIds.includes(item.id) && item.task)
        .map((item) => item.task)])]
      .map((id) => S().tasks.find((t) => t.id === id)).filter(Boolean);
    const show = cursor().showDiagnosis;
    return header(loop.title, S().name,
      (canEdit ? btn("请助手参与", "fde.session") : "") +
      (!show ? btn("诊断与方案", "fde.toggleDiagnosis") : "") +
      (writable() ? ib("more", "闭环设置", "fde.settings") : "")) +
      '<div data-fde-scroll="workspace" class="fde-workgrid' + (show ? " with-diagnosis" : "") + '">' +
      '<div data-fde-scroll="main" class="fde-loop-canvas scrollarea"><nav class="fde-stages" aria-label="当前阶段">' +
      stages.map(([id, title]) => '<button type="button" data-act="fde.stage" data-id="' + id + '"' +
        (loop.stage === id ? ' aria-current="step"' : "") +
        (!writable() || id === "closed" || loop.stage === id ? " disabled" : "") +
        ">" + esc(title) + "</button>").join("") + "</nav><div class=\"fde-pad\">" +
      inputs(loop, canEdit) +
      (sessions.length ? section("助手会话", '<ul class="fde-rows">' + sessions.map((t) =>
        "<li>" + btn(esc(t.title), "task", t.id, "textbtn") +
        (t.versions.length ? btn("查看最新交付", "doc", t.versions.at(-1), "textbtn") : "") + "</li>").join("") + "</ul>") : "") +
      section("关联事项", linkedIssues(loop)) + verification(loop, canEdit) +
      "</div></div>" + (show ? diagnosisPanel(loop, canEdit) : "") + "</div>";
  }
  function input(el) {
    const form = el.closest("#fde-diagnosis-form");
    const draft = drafts.get(current()?.id);
    if (form && draft) syncDraft(form, draft);
  }
  function bind() {
    const form = document.getElementById("fde-diagnosis-form");
    if (!form) return;
    const loop = current(), draft = drafts.get(loop.id);
    form.onsubmit = async (event) => {
      event.preventDefault();
      syncDraft(form, draft);
      form.querySelector('button[type="submit"]').disabled = true;
      try {
        await cmd("loop.diagnosisUpdate", {
          id: loop.id, expectedVersion: draft.version, summary: draft.summary,
          options: draft.options, draftIssues: draft.draftIssues,
          selectedOptionIndex: draft.selected === "" ? null : Number(draft.selected),
          acceptanceMetric: draft.acceptanceMetric,
        });
        drafts.delete(loop.id);
        render();
        toast("诊断方案已保存");
      } catch (err) {
        form.querySelector("[data-form-error]").textContent = userError(err);
        form.querySelector('button[type="submit"]').disabled = false;
      }
    };
  }
  async function act(name, id) {
    const view = cursor();
    const loop = current();
    if (name === "fde.observePage") return observePage(id);
    if (name === "fde.locate") return locateEvidence(loop, id);
    if (name === "fde.open") {
      const target = allLoops().find((row) => row.id === id);
      if (!target) throw Error("问题闭环不存在");
      view.selected = id;
      view.filter = target.stage === "closed" ? "verified" : "active";
      go("loops");
      return;
    }
    const command = (op, params = {}) => cmd("loop." + op, { id: loop?.id, ...params });
    if (name === "fde.filter") { view.filter = id; return render(); }
    if (name === "fde.pick") {
      view.selected = id;
      document.body.classList.remove("menuopen");
      return render();
    }
    if (name === "fde.toggleDiagnosis") { view.showDiagnosis = !view.showDiagnosis; return render(); }
    if (name === "fde.create") {
      return modal("新建问题闭环", text("问题名称", "title", "", { required: true }) + error, async (f) => {
        view.selected = await cmd("loop.create", { title: f.get("title") });
        view.filter = "active";
      }, "新建");
    }
    if (!loop) return;
    switch (name) {
      case "fde.stage":
        await command("stage", { stage: id, expectedRevision: loop.revision });
        if (loop.stage === "closed") { view.filter = "active"; view.selected = loop.id; render(); }
        break;
      case "fde.settings":
        modal("闭环设置", text("问题名称", "title", loop.title, { required: true }) +
          btn("删除闭环…", "fde.delete") + error,
        (f) => command("update", { title: f.get("title") }));
        break;
      case "fde.delete":
        modal("删除问题闭环？", note(loop.title) +
          note("关联会话、事项与已有诊断快照仍可在各自的工作台入口查看。") + error, () => command("delete"), "删除闭环");
        break;
      case "fde.playRecording": {
        const [cardId, doc, index] = id.split(":");
        const recording = loop.collectionCards.find(c => c.id === cardId)?.recordings?.find(r => r.doc === doc);
        if (!recording?.entries[index]) throw Error("录音片段不可用");
        return openOriginal({ ...recording, ...recording.entries[index] }, S(), { modal, esc, back: "" });
      }
      case "fde.cardAdd":
        modal("派发现场采集卡", select("采集类别", "kind", kinds) +
          text("卡片标题", "title") + text("采集要求", "prompt", "", { required: true, lines: 3, max: 4000 }) +
          text("为什么要采集", "why", "", { required: true, lines: 2, max: 2000 }) + error,
        (f) => command("cardAdd", Object.fromEntries(f)), "派发");
        break;
      case "fde.cardRespond": {
        const card = loop.collectionCards.find((entry) => entry.id === id);
        const docs = sharedDocs();
        modal("回填采集卡", note(card.prompt) + select("状态", "status", statuses,
          card.status === "pending" ? "fulfilled" : card.status) +
          text("现场答复", "responseText", card.responseText, { lines: 4, max: 12000 }) +
          (docs.length ? '<fieldset class="checks fde-doc-options"><legend>关联资料</legend>' +
            docs.map((doc) => '<label><input type="checkbox" name="doc" value="' + esc(doc.id) + '"' +
              (card.attachmentDocIds.includes(doc.id) ? " checked" : "") + "> " + esc(doc.title) +
              (doc.blob?.mime?.startsWith("audio/") ? (doc.original ? " · 转录 v" + doc.revision : " · 缺转录") : "") +
              "</label>").join("") +
            "</fieldset>" : '<p class="fde-muted">可先在资料库导入现场资料。</p>') + error,
        (f) => command("cardRespond", { cardId: id, status: f.get("status"),
          responseText: f.get("responseText"), attachmentDocIds: f.getAll("doc"),
          revisions: Object.fromEntries(docs.filter(doc => doc.original?.kind === "audio").map(doc => [doc.id, doc.revision])) }));
        break;
      }
      case "fde.evidenceAdd":
        if (!sharedDocs().length) throw Error("请先在资料库添加共享资料");
        modal("添加证据", select("原文资料", "sourceDocId", sharedDocs().map((doc) => [doc.id, doc.title])) +
          text("原文位置（如 08:42 或 L4-9）", "location", "", { required: true, max: 200 }) +
          select("立场", "stance", stances) + select("观察类型", "observationType", observations) +
          text("观察记录", "observation", "", { lines: 3, max: 8000 }) + error,
        (f) => command("evidenceAdd", Object.fromEntries(f)), "添加证据");
        break;
      case "fde.editDiagnosis": {
        const draft = structuredClone(loop.diagnosisDoc);
        const selected = draft.options.findIndex((option) => option.id === draft.selectedOptionId);
        draft.selected = selected < 0 ? "" : String(selected);
        drafts.set(loop.id, draft);
        render();
        document.querySelector('#fde-diagnosis-form textarea')?.focus();
        break;
      }
      case "fde.cancelDiagnosis":
        drafts.delete(loop.id);
        render();
        break;
      case "fde.addOption":
      case "fde.removeOption":
      case "fde.addIssue":
      case "fde.removeIssue": {
        const draft = drafts.get(loop.id);
        const row = Number(id);
        if (name === "fde.addOption") draft.options.push({ kind: "process", title: "", description: "" });
        if (name === "fde.addIssue") draft.draftIssues.push({ title: "", body: "" });
        if (name === "fde.removeIssue") draft.draftIssues.splice(row, 1);
        if (name === "fde.removeOption") {
          draft.options.splice(row, 1);
          if (draft.selected === id) draft.selected = "";
          else if (draft.selected !== "" && Number(draft.selected) > row)
            draft.selected = String(Number(draft.selected) - 1);
        }
        render();
        if (name === "fde.addOption" || name === "fde.addIssue") {
          const field = name === "fde.addOption" ? "option-" + (draft.options.length - 1) : "issue-" + (draft.draftIssues.length - 1);
          document.querySelector('#fde-diagnosis-form input[name="' + field + '"]')?.focus();
        }
        break;
      }
      case "fde.generate":
        modal("从定案生成关联事项",
          note("诊断方案 v" + loop.diagnosisDoc.version + " · " + loop.diagnosisDoc.draftIssues.length + " 条草稿") +
          select("事项频道", "channel", sharedRooms().map((room) => [room.id, room.name])) + error,
        async (f) => {
          await command("generateIssues", { channel: f.get("channel"), expectedVersion: loop.diagnosisDoc.version });
          toast("已生成关联事项");
        }, "生成事项");
        break;
      case "fde.agreeQuant":
      case "fde.agreeQual": {
        const quantitative = name === "fde.agreeQuant";
        const prior = loop.acceptancePlan;
        const metric = loop.diagnosisDoc.acceptanceMetric;
        const reviewers = [["owner", "本机所有者"], ...(S().members || []).filter((m) => m.role !== "viewer").map((m) => [m.id, m.name])];
        const number = (title, name, value, attrs) => '<label>' + title + '<input type="number" name="' + name +
          '" value="' + esc(String(value)) + '" ' + attrs + ' required></label>';
        const revision = loop.revision, version = loop.diagnosisDoc.version;
        modal(quantitative ? "约定定量验收" : "约定定性签收",
          note("方案 v" + version + " · " + metric.definition + " · 基线 " + metric.baseline) +
          select("验收人", "reviewer", reviewers, prior?.reviewer || state().actorId || "owner") +
          (quantitative ? select("达标方向", "comparison", [["lte", "不高于"], ["gte", "不低于"]], prior?.comparison) +
            number("目标值（依约定指标单位）", "targetValue", prior?.targetValue ?? "", 'step="any"') +
            number("最低样本数", "requiredSamples", prior?.requiredSamples || 1, 'min="1" step="1"') +
            '<label>观察截止（本机时间）<input type="datetime-local" name="observeUntil" required></label>' :
            note("签收时需记录验收意见并选择一条来源证据。")) + error,
          async (f) => {
            const params = { expectedVersion: version, expectedRevision: revision, reviewer: f.get("reviewer"),
              mode: quantitative ? "quantitative" : "qualitative" };
            if (quantitative) Object.assign(params, { comparison: f.get("comparison"), targetValue: Number(f.get("targetValue")),
              requiredSamples: Number(f.get("requiredSamples")), observeUntil: new Date(f.get("observeUntil")).toISOString() });
            await command("agreeAcceptance", params);
          }, "确认约定");
        break;
      }
      case "fde.verify": {
        const v = loop.verification;
        const plan = loop.acceptancePlan;
        const options = decisions.filter(([id]) => id !== "closed" || (plan && plan.reviewer === (state().actorId || "owner")));
        const revision = loop.revision;
        modal("记录业务验收",
          (plan ? note("约定基线 · " + plan.baseline) :
            text("业务基线", "baseline", v.baseline || loop.diagnosisDoc.acceptanceMetric.baseline, { lines: 2, max: 2000 })) +
          text("观察结果", "observed", v.observed, { lines: 3, max: 4000 }) +
          (plan?.mode === "quantitative" ? '<div class="fde-form-pair"><label>观察样本数（至少 ' + plan.requiredSamples +
          '）<input type="number" name="sampleCount" min="0" value="' + v.sampleCount +
          '" required></label><label>实测指标值<input type="number" step="any" name="observedValue"></label></div>' : "") +
          text("客户反馈", "clientFeedback", v.clientFeedback, { lines: 2, max: 4000 }) +
          select("消项依据", "evidenceId", [["", "请选择已登记的来源证据"], ...loop.evidence.map((entry) =>
            [entry.id, (S().docs.find((d) => d.id === entry.sourceDocId)?.title || "资料") + " · " + entry.location])]) +
          select("业务决定", "decision", options, v.decision) + error,
        async (f) => {
          const values = Object.fromEntries(f);
          await command("verify", {
            ...values, expectedRevision: revision,
            sampleCount: Number(values.sampleCount || 0), observedValue: values.observedValue ? Number(values.observedValue) : null,
          });
          if (values.decision === "closed") { view.filter = "verified"; view.selected = loop.id; }
        });
        break;
      }
      case "fde.session": {
        const assistants = S().assistants.map((a) => [a.id, a.name + (a.engine === "local" ? " · 仅归档" : " · 可请求分析")]);
        const lead = S().assistants.find((a) => a.marketRole === "fde-lead");
        modal("请助手参与闭环",
          note("本地归档只整理资料。其他助手可提出建议，只有现场采集卡列表新增记录才表示已派发。") +
          select("助手", "assistant", assistants, lead?.id) +
          select("共享频道", "channel", sharedRooms().map((room) => [room.id, room.name])) +
          text("本轮要求", "text", "请结合本问题的共享线索与证据，指出最需要补充的现场信息，并建议下一张采集卡的内容。", { required: true, lines: 4, max: 16000 }) + error,
        async (f) => goTask(await command("startSession", Object.fromEntries(f))), "创建会话");
        break;
      }
    }
  }
  return { side, main, act, bind, input };
}
