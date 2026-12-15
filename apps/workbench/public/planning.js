import { userError } from "./user-error.js";
import { documentIdentity } from "./document-identity.js";
import { locationLabel, openOriginal } from "./original-evidence.js";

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
  openThread,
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
    const sourceRoom = source.channel && space().channels.find(row => row.id === source.channel);
    const sourceDoc = source.doc && space().docs.find(row => row.id === source.doc && !row.deletedAt);
    const sourceLabel = sourceRoom && [sourceRoom.name, sourceDoc?.version && "第 " + sourceDoc.version + " 稿"]
      .filter(Boolean).join(" · ");
    const input =
      (!item && sourceLabel ? '<p>来源 ' + esc(sourceLabel) + '</p>' : "") +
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
        value.owner ?? source.owner ?? "",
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
      item ? "编辑 " + label(item) : source.task || source.message ? "转为事项" : "新建事项",
      input,
      async (f) => {
        const values = Object.fromEntries(f);
        values.labels = values.labels
          .split(/[,，]/)
          .map((x) => x.trim())
          .filter(Boolean);
        const command = item ? "item.update" : source.track ? "item.trackTask" : "item.create";
        const key = await cmd(command, { ...values, ...extra, ...(source.doc ? { doc: source.doc } : {}) });
        detail(itemBy(key));
      },
      item ? "保存" : "创建事项",
    );
  }
  function itemVersion(item) {
    const ids = new Set([item.delegation?.task, ...(item.reviews || []).map((r) => r.task)].filter(Boolean));
    return [item.revision, ...space().tasks.filter((t) => ids.has(t.id)).map((t) =>
      [t.status, t.epoch, t.mcpReceipts?.length, t.diagnosticRuns?.length, t.diagnosticRuns?.at(-1)?.output, t.budgetStop].join(":"))].join("/");
  }
  function evidenceForm(item, selected) {
    const audience = space().channels.find((r) => r.id === item.channel)?.privateOwner;
    const docs = space().docs.filter((d) => !d.privateOwner || d.privateOwner === audience);
    const versions = new Map(docs.map((d) => [d.id, d.task ? d.version : d.revision || 1]));
    const rows = docs.map((d) => {
      const key = "grant-" + esc(d.id);
      return '<label for="' + key + '"><input id="' + key + '" type="checkbox" name="doc" value="' +
        esc(d.id) + '"' + (selected.has(d.id) ? " checked" : "") + "> " + esc(documentIdentity(space(),d)) + (selected.has(d.id) ? " · 诊断引用" : "") + "</label>";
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
  const writeStates = {
    awaiting_approval: "待审批", approved: "已批准，等待本机执行", writing: "本机写入中",
    reconciling: "正在核对回执", completed: "已写入并回传", canceled: "已取消",
    failed: "写入失败", uncertain: "结果待确认",
  };
  function reviewWorkbooks(review, run) {
    return (run?.inputs || []).filter(input => {
      const doc = space().docs.find(d => d.id === input.id);
      return input.original?.kind === "sheet" && input.original.entries.length && !input.original.truncated &&
        !input.body.endsWith("工作簿索引已截取，请分批核对。") && doc &&
        review.grants.some(grant => !grant.revoked && grant.doc === doc.id && grant.revision === (doc.revision || 1));
    });
  }
  function reviewWrites(item, review, run, open) {
    const mayWrite = canWrite() && item.mayDecideReview;
    const request = mayWrite && open && run?.versions.length && reviewWorkbooks(review, run).length
      ? btn("申请本机写入", "plan.requestReviewWrite", item.id + ":" + review.id) : "";
    const cards = (item.reviewWrites || []).filter(write => write.review === review.id).map(write => {
      const { status, result, source } = write;
      const key = item.id + ":" + write.id;
      const controls = mayWrite ? [
        ...(open && status === "awaiting_approval" ? [btn("批准写入", "plan.approveReviewWrite", key)] : []),
        ...(["awaiting_approval", "approved", "failed"].includes(status) ? [btn("取消写入", "plan.cancelReviewWrite", key)] : []),
        ...(status === "failed" && open ? [btn("重试写入", "plan.retryReviewWrite", key)] : []),
        ...(status === "uncertain" ? [btn("核对已有回执", "plan.retryReviewWrite", key)] : []),
      ].join("") : "";
      const doc = space().docs.find(d => d.id === source.doc);
      const audit = write.history.map(event => "<li>" + esc(new Date(event.at).toLocaleString("zh-CN") +
        " · " + (event.actor === "host" ? "本机宿主" : ownerName(event.actor)) +
        " · " + writeStates[event.status] + (event.code ? " · " + event.code : "")) + "</li>").join("");
      return '<section data-review-write="' + esc(write.id) + '"><h4>' + esc(write.ticket + " · " + writeStates[status]) +
        "</h4><p>" + esc(result.submittedAt + " 提交 → " + result.respondedAt + " 首次响应 · " +
          result.minutes + " 分钟 / 时限 " + result.limit + " 分钟") + "</p><p>" +
        esc((doc?.title || "工作簿") + " v" + source.revision + " · " + source.sheet + "!" + source.cells.join("、")) +
        "</p><small>写入编号 " + esc(write.id) + "</small>" +
        (write.error ? '<p role="status">' + esc(userError(write.error)) + (/^REVIEW_[A-Z_]+$/.test(write.error.code) ? '<small> · 诊断编号 ' + esc(write.error.code) + '</small>' : '') + '</p>' : "") +
        (write.evidence ? '<div>' + btn("查看证据", "doc", write.evidence) +
          btn("查看原话题回执", "plan.writeReceipt", key) + "</div>" : "") +
        (controls ? '<div class="actionrow">' + controls + "</div>" : "") +
        "<details><summary>审批与恢复记录</summary><ol>" + audit + "</ol></details></section>";
    }).join("");
    return request || cards ? "<section><h4>本机写入审批</h4>" + request + cards + "</section>" : "";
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
      (canManage && d.held ? textBtn("放行委派", "releaseDelegation") : "") +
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
      const config = review.diagnostic;
      const receipt = config ? "<p>llama.cpp · " + esc(config.model) + " · 温度 " + config.temperature +
        " · 总预算 " + config.maxTokens + " token</p>" + (run?.diagnosticRuns || []).map((r) =>
          "<p>第 " + r.epoch + " 轮 · " + (r.output === undefined ? "已预留 " + r.reserved + " token，用量待确认" :
            "实际输入 " + r.input + "、输出 " + r.output + " token") + "</p>").join("") +
          (run?.budgetStop ? "<p>" + esc(run.budgetStop) + "</p>" : "") : "";
      const toolReceipts = (run?.mcpReceipts || []).map((r) =>
        "<details><summary><span>工具回执 · " + esc(r.name) + "</span>" + (r.ticket ? " <small>查询工单 " + esc(r.ticket) + " · 跨工单仅供对比</small>" : "") + "</summary><pre class='docbody'>" +
        esc(r.text) + "</pre></details>").join("");
      return "<li><strong>" + esc(ownerName(review.assistant)) + "</strong> · " + esc(status) +
        "<p>" + esc(review.text) + "</p>" + receipt + toolReceipts + (evidence ? "<ul>" + evidence + "</ul>" : "") +
        (run ? btn("查看审查会话", "plan.task", run.id) : "") +
        (run?.versions.length ? btn("查看审查意见", "doc", run.versions.at(-1)) : "") +
        reviewWrites(item, review, run, open) +
        (open && item.mayDecideReview && review.grants.length && run?.versions.length ?
          btn("负责人定案", "plan.decision", item.id + ":" + review.id) : "") +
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
        (item.reviewedSource ? btn("查看研究定案", "plan.history", item.reviewedSource.item) +
          btn("打开交付稿", "doc", item.reviewedSource.doc) +
          item.reviewedSource.evidence.map((id) => btn("查看执行证据 · " + esc(space().docs.find(d => d.id === id)?.title || "回执"), "doc", id)).join("") : "") +
        (item.sourceDelivery ? btn("查看第 " + item.sourceDelivery.version + " 稿 · 第 " +
          (item.sourceDelivery.line + 1) + " 行", "doc", item.sourceDelivery.doc) : "") +
        (item.sourceSession?.doc ? btn("转为事项时的第 " + item.sourceSession.version + " 稿", "doc", item.sourceSession.doc) : "") +
        (item.sourceSession?.task && item.sourceSession.task !== item.task
          ? btn("查看来源会话", "plan.task", item.sourceSession.task) : "") +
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
        delegation + (reviews ? "<section><h3>协助审查</h3><ul>" + reviews + "</ul></section>" : "") +
        (item.decisions?.length ? textBtn("查看诊断对照 · " + item.decisions.length + " 次定案", "history") : "") + actions +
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
    const linked = items().filter((i) => i.task === t.id || i.sourceSession?.task === t.id || i.reviews?.some((r) => r.task === t.id));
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
      (!linked.length && canWrite()
        ? btn("转为事项", "plan.fromTask", t.id, "textbtn")
        : "") +
      "</section>"
    );
  }
  function messageLink(r, m, linkedOnly = false) {
    const linked = items().filter(
      (i) => i.channel === r.id && (i.message === m.id ||
        (m.relatedTask && (i.sourceSession?.task === m.relatedTask || i.task === m.relatedTask))),
    );
    if (linked.length) return linked.map((item) =>
      btn(esc(label(item)), "plan.detail", item.id, "textbtn")).join("");
    return !linkedOnly && !m.withdrawn && canWrite() ? btn("转为事项", "plan.fromMessage", m.id, "textbtn") : "";
  }
  const outcomes = { adopt: "采纳", partial: "部分采纳", retain: "保留原判断" };
  function reviewAction(message) {
    if (message.withdrawn || !message.artifact || !message.relatedTask) return "";
    const run = space().tasks.find((t) => t.id === message.relatedTask);
    if (!run?.reviewId || !run.versions.includes(message.artifact)) return "";
    const item = itemBy(run.delegatedItem);
    const decision = item?.decisions?.find((d) => d.draft === message.artifact);
    if (decision) return btn("查看这份审查稿的定案", "plan.draftHistory", item.id + ":" + message.artifact);
    const review = item?.reviews?.find((r) => r.id === run.reviewId);
    if (!item?.mayDecideReview || !["todo", "doing", "review"].includes(item.status) ||
        !review?.grants.some((g) => !g.revoked)) return "";
    return btn("核对证据并定案", "plan.decision", [item.id, review.id, message.artifact].join(":"));
  }
  function decisionHistory(item, draft) {
    const history = (item.decisions || []).filter((d) => !draft || d.draft === draft).reverse().map((d) =>
      '<article class="diagnosis-record"><h3>' + esc(outcomes[d.outcome]) + " · " + esc(ownerName(d.assistant)) + "</h3>" +
      '<p class="docmeta">' + esc(d.actorName) + " 确认 · " + esc(new Date(d.at).toLocaleString("zh-CN")) + "</p>" +
      '<div class="diagnosis-compare">' + [["修改前", d.before], ["定案后", d.after]].map(([title, v]) =>
        "<section><strong>" + title + " · v" + v.version + '</strong><p class="prose">' + esc(v.summary) + "</p></section>").join("") +
      '</div><h4>定案理由</h4><p class="prose">' + esc(d.reason) + "</p><h4>证据出处</h4>" +
      d.citations.map((c, index) => "<blockquote><strong>" + esc(c.title) + " · v" + c.revision + " · " + esc(locationLabel(c)) +
        '</strong><p class="prose">' + esc(c.quote) + "</p>" +
        btn(c.kind === "audio" ? "定位到录音" : c.kind === "sheet" ? "定位到单元格" : "核对原文位置",
          "plan.citation", item.id + ":" + d.id + ":" + index) + "</blockquote>").join("") +
      btn("打开第 " + d.draftVersion + " 稿审查意见", "doc", d.draft) +
      (d.delivery ? btn("查看方案交付", "plan.detail", d.delivery.item) :
        d === item.decisions.at(-1) && item.mayDecideReview ? btn("根据定案准备交付", "plan.prepareDelivery", item.id + ":" + d.id) : "") + "</article>").join("");
    modal(label(item) + " · 诊断对照", history + btn("返回事项", "plan.detail", item.id));
  }

  function decisionForm(item, review, selectedDraft) {
    const run = space().tasks.find((t) => t.id === review?.task);
    if (!run || !item.mayDecideReview) return;
    const loop = item.fdeSnapshot && space().loops.find((l) => l.id === item.fdeSnapshot.loopId);
    if (item.fdeSnapshot && (!loop || loop.stage === "closed")) return toast("来源闭环已关闭或不可用");
    const previous = loop?.diagnosisDoc || item.decisions?.at(-1)?.after;
    const drafts = run.versions.map((id) => space().docs.find((d) => d.id === id)).filter(Boolean);
    const sources = review.grants.filter((g) => !g.revoked).map((g) => {
      const input = run.inputs.find((i) => i.id === g.doc);
      if (!input) return "";
      if (!input.original && space().docs.find((d) => d.id === input.id)?.blob?.mime.startsWith("audio/"))
        return "<p>" + esc(input.title) + " · 请为录音添加时间戳转录后重新审查。</p>";
      if (input.original) {
        const entries = input.original.entries;
        return select(input.title + " · v" + g.revision, "origin-" + g.doc, entries.map((e, i) =>
          [String(i), locationLabel({ ...e, kind: input.original.kind }) + " · " + e.quote.slice(0, 160)])) +
          '<p class="prose cited-line" aria-live="polite">' + (entries.length ? "" : esc(input.original.error || "没有可定位的原件记录")) + "</p>";
      }
      const lines = input.body.split(/\r?\n/);
      return select(input.title + " · v" + g.revision, "cite-" + g.doc, [["", "不引用"], ...lines.flatMap((line, i) =>
        line.trim() ? [[String(i + 1), "第 " + (i + 1) + " 行 · " + line.slice(0, 160)]] : [])]) +
        '<p class="prose cited-line" aria-live="polite"></p>';
    }).join("");
    modal(label(item) + " · 负责人定案",
      select("审查稿", "draft", drafts.map((d) => [d.id, "第 " + d.version + " 稿 · " + ownerName(review.assistant)]), selectedDraft || drafts.at(-1)?.id) +
      '<details><summary>查看所选稿原文</summary><p class="prose" data-draft-body></p></details>' +
      '<fieldset><legend>引用审查时的证据原文</legend>' + sources + "</fieldset>" +
      (previous ? '<p><strong>修改前 · v' + previous.version + '</strong></p><p class="prose">' + esc(previous.summary) + "</p>" :
        '<label>修改前诊断<textarea required maxlength="12000" name="baseline"></textarea></label>') +
      select("处理意见", "outcome", Object.entries(outcomes)) +
      '<label>定案理由<textarea required maxlength="4000" name="reason"></textarea></label>' +
      '<label>定案后诊断<textarea required maxlength="12000" name="summary"></textarea></label><p role="alert" data-form-error></p>',
      async (form) => {
        const citations = review.grants.flatMap((g) => {
          const entries = form.getAll("origin-" + g.doc);
          if (entries.length) return entries.map((v) => ({ doc: g.doc, entry: Number(v) }));
          const line = form.get("cite-" + g.doc);
          return line ? [{ doc: g.doc, line: Number(line) }] : [];
        });
        await cmd("item.decideReview", { id: item.id, reviewId: review.id, draft: form.get("draft"), citations,
          expectedRevision: item.revision, expectedDiagnosisVersion: previous?.version ?? 0,
          outcome: form.get("outcome"), baseline: form.get("baseline"), summary: form.get("summary"), reason: form.get("reason") });
        decisionHistory(itemBy(item.id));
      }, "确认定案");
    const form = document.querySelector("#modalForm");
    for (const field of form.querySelectorAll('select[name^="origin-"]')) {
      field.multiple = true;
      field.selectedIndex = -1;
      field.size = Math.max(2, Math.min(6, field.options.length));
      const input = run.inputs.find((i) => i.id === field.name.slice(7));
      field.onchange = () => { field.parentElement.nextElementSibling.textContent =
        [...field.selectedOptions].map((o) => input.original.entries[Number(o.value)].quote).join("\n"); };
    }
    const showDraft = () => { form.querySelector("[data-draft-body]").textContent = drafts.find((d) => d.id === form.elements.draft.value)?.body || ""; };
    showDraft();
    form.elements.draft.onchange = showDraft;
    form.elements.outcome.onchange = () => {
      form.elements.summary.disabled = form.elements.outcome.value === "retain";
      form.elements.summary.parentElement.hidden = form.elements.summary.disabled;
    };
    for (const field of form.querySelectorAll('select[name^="cite-"]')) {
      const lines = run.inputs.find((i) => i.id === field.name.slice(5)).body.split(/\r?\n/);
      field.onchange = () => { field.parentElement.nextElementSibling.textContent = lines[Number(field.value) - 1] || ""; };
    }
  }

  async function act(name, id) {
    const item = itemBy((id || "").split(":")[0]);
    switch (name) {
      case "plan.requestReviewWrite": {
        const review = item.reviews.find(r => r.id === id.split(":")[1]);
        const run = space().tasks.find(t => t.id === review.task);
        const options = reviewWorkbooks(review, run).map(input => [input.id, input.title]);
        modal("申请本机写入",
          '<label>工单编号<input name="ticket" placeholder="W-17" maxlength="25" required></label>' +
          select("已授权工作簿", "doc", options, options[0]?.[0]) +
          '<p>批准后将响应复核写入宿主管理的台账，并在原话题发送回执。</p><p role="alert" data-form-error></p>',
          async form => {
            await cmd("item.requestReviewWrite", { id: item.id, reviewId: review.id,
              doc: form.get("doc"), ticket: String(form.get("ticket")).trim().toUpperCase() });
            detail(itemBy(item.id));
          }, "提交审批");
        return;
      }
      case "plan.approveReviewWrite":
      case "plan.cancelReviewWrite":
      case "plan.retryReviewWrite": {
        await cmd(name.replace("plan.", "item."), { id: item.id, write: id.split(":")[1] });
        detail(itemBy(item.id));
        return;
      }
      case "plan.writeReceipt": {
        const write = item.reviewWrites.find(w => w.id === id.split(":")[1]);
        close();
        goRoom(item.channel);
        await openThread(write.receipt);
        jump(write.receipt);
        return;
      }
      case "plan.decision":
        decisionForm(item, item.reviews.find((r) => r.id === id.split(":")[1]), id.split(":")[2]);
        return;
      case "plan.prepareDelivery": {
        const solution = await cmd("item.prepareReviewedDelivery", { id: item.id, decision: id.split(":")[1], expectedRevision: item.revision });
        detail(itemBy(solution));
        return;
      }
      case "plan.draftHistory":
        decisionHistory(item, id.split(":")[1]);
        return;
      case "plan.history":
        decisionHistory(item);
        return;
      case "plan.citation": {
        const [, decisionId, index] = id.split(":");
        const decision = item.decisions.find((d) => d.id === decisionId);
        const cite = decision.citations[index];
        if (cite.kind) {
          await openOriginal(cite, space(), { modal, esc, back: btn("返回诊断对照", "plan.history", item.id) });
          return;
        }
        const input = space().tasks.find((t) => t.id === decision.task)?.inputs.find((d) => d.id === cite.doc);
        const lines = input?.body.split(/\r?\n/) || [];
        const first = Math.max(0, cite.line - 4);
        const context = lines[cite.line - 1] === cite.quote ?
          lines.slice(first, cite.line + 3).map((line, offset) => {
            const number = first + offset + 1;
            const tag = number === cite.line ? "mark" : "span";
            return "<p><" + tag + ">" + number + "　" + esc(line) + "</" + tag + "></p>";
          }).join("") : "<p>定案时保存的引文</p><mark>" + esc(cite.quote) + "</mark>";
        modal(cite.title + " · v" + cite.revision + " · 第 " + cite.line + " 行",
          '<div class="prose">' + context + "</div>" + btn("返回诊断对照", "plan.history", item.id));
        return;
      }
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
        const task = space().tasks.find((t) => t.id === (m.task || m.relatedTask) && t.channel === room().id);
        edit(null, {
          track: Boolean(task),
          owner: task?.assistant,
          doc: task?.versions?.includes(m.artifact) ? m.artifact : null,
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
          track: true,
          owner: t.assistant,
          doc: t.versions.at(-1),
          title: t.title.slice(0, 120),
          body: t.prompt.slice(0, 16000),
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
              const providerForm = select("诊断方式", "provider", [["", "沿用审查助手"], ["llamacpp", "本机 llama.cpp"]]) +
                '<fieldset data-diagnostic hidden disabled><legend>诊断 Provider</legend>' +
                '<label>模型标识<input required name="model" maxlength="120" placeholder="llama-server 加载的模型名称"></label>' +
                '<label>温度<input required name="temperature" type="number" min="0" max="2" step="any" value="0.2"></label>' +
                '<label>审查总预算（token）<input required name="maxTokens" type="number" min="1" max="131072" value="2048"></label>' +
                '<small>累计计算本次审查的输入和输出，包括重试。额度耗尽时暂停交稿。</small></fieldset>';
              const grants = (space().connectors || []).flatMap((c) => c.bindings || [])
                .filter((b) => b.enabled && b.assistant === reviewer.id);
              const tools = grants.length ? select("本次审查调用的 MCP 工具", "mcpBinding",
                [["", "不调用"], ...grants.map((b) => [b.id, b.name + (b.args?.ticket ? " · 工单 " + b.args.ticket : "")])]) : "";
              modal("邀请 " + reviewer.name + " 审查", "<p>" + esc(text) + "</p>" + evidence.html + tools + (tools ? '<div hidden id="tool-target"><p></p><label><input type="checkbox" name="confirmTarget">已核对目标。跨工单查询仅用于对比，不能作为本单证据。</label></div>' : "") + providerForm, async (form) => {
                if (form.get("mcpBinding") && !form.has("confirmTarget")) throw Error("请先核对工具的查询目标和字段。");
                await cmd("item.inviteReviewer", { id, assistant: reviewer.id, text,
                  ...(form.get("mcpBinding") && { mcpBinding: form.get("mcpBinding") }),
                  ...(form.get("provider") && { diagnostic: { provider: form.get("provider"), model: form.get("model").trim(),
                    temperature: Number(form.get("temperature")), maxTokens: Number(form.get("maxTokens")) } }),
                  ...evidence.selection(form), expectedRevision: item.revision });
                detail(itemBy(id));
              }, "确认邀请");
              const controls = document.querySelector("#modalForm").elements;
              if (controls.mcpBinding) controls.mcpBinding.onchange = () => {
                const box = document.getElementById("tool-target");
                const tool = grants.find(g => g.id === controls.mcpBinding.value);
                box.hidden = !tool;
                controls.confirmTarget.checked = false;
                const fields = Object.entries(tool?.args || {}).map(([key,value]) =>
                  key + " = " + (/^(ticket|start|end)$/.test(key) ? String(value) : "已设置"));
                box.querySelector("p").textContent = tool ? "当前事项 “" + item.title + "” 将调用 " +
                  tool.name + "。固定参数不会随事项改变。" + fields.join("，") : "";
              };
              controls.provider.onchange = () => {
                const fieldset = document.querySelector("#modalForm [data-diagnostic]");
                fieldset.hidden = fieldset.disabled = !controls.provider.value;
              };
              return;
            }
            await cmd("item.comment", { id, text });
            detail(itemBy(id));
          },
          "发表",
        );
        return;
      case "plan.releaseDelegation":
        await cmd("item.releaseDelegation", { id: item.id, expectedRevision: item.revision });
        detail(itemBy(item.id));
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
          ) + select("前置事项", "after", [["", "无前置事项"], ...items().filter((i) =>
            i.id !== id && i.channel === item.channel && i.status !== "canceled" &&
            (!i.privateOwner || i.privateOwner === audience)).map((i) => [i.id, label(i) + " · " + i.title])]) +
          '<div><input id="hold-delegation" name="held" type="checkbox"> <label for="hold-delegation">先存为储备，手动放行</label></div>' +
          evidence.html,
          async (f) => {
            await cmd("item.delegate", { id, assistant: f.get("assistant"), after: f.get("after"), held: f.has("held"),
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
  return { act, board, session, messageLink, reviewAction, refreshDetail };
}
