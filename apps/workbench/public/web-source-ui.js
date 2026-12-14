import { maxWebSources, mergeWebSources, readableWebUrl, sameWebSource, webDraftKey, webSource, webSourceLabel } from "./web-source.js";

const sourceNames = { library: "资料库", word: "Word", sheet: "Excel", audio: "录音转录", pdf: "PDF",
  presentation: "PowerPoint", file: "文件" };
const pageSize = 8;
const pageKey = (message, source) => "source-page:" + message.id + ":" + source.id;
const pageCount = source => Math.max(1, Math.ceil((source.excerpts?.length || 0) / pageSize));

function element(tag, text) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  return node;
}

export function webSourceUI({ activeDraft, restoreDraft, draftStore, currentMessage, render, toast, esc, button }) {
  let review;

  function stillActive(context) {
    return activeDraft(context.requestedThread)?.key === context.key;
  }

  function cancel(restore = false) {
    if (!review) return;
    const { context, panel } = review;
    review = undefined;
    panel.remove();
    if (restore && stillActive(context)) restoreDraft(context);
  }

  function contextChanged() {
    const context = review?.context;
    if (context && !stillActive(context)) cancel();
  }

  function mountReview() {
    if (!review || review.panel.isConnected) return;
    const form = document.getElementById(review.context.thread ? "threadForm" : "composer") ||
      document.getElementById("composer");
    form?.prepend(review.panel);
  }

  function sending(scope) {
    const context = review?.context;
    if (scope && context && webDraftKey(scope) === webDraftKey(context)) cancel();
  }

  function read(scope, store = draftStore()) {
    if (!scope) return [];
    const saved = store.get(webDraftKey(scope));
    return Array.isArray(saved) ? saved.map(value => webSource(value)).filter(Boolean).slice(0, maxWebSources) : [];
  }

  function replace(scope, next, store = draftStore()) {
    const key = webDraftKey(scope);
    if (next.length) store.set(key, next);
    else store.delete(key);
  }

  function reviewCapture(event) {
    const context = activeDraft(event.detail?.threadId);
    if (!context || document.querySelector("#dialog[open]")) {
      toast("请先打开要加入网页来源的可写消息草稿。");
      return;
    }
    cancel();
    const batch = event.type === "daily:web-sources";
    const payload = batch ? event.detail?.sources : [event.detail];
    const sources = Array.isArray(payload) && payload.length <= maxWebSources ? payload.map(webSource) : [];
    if (!sources.length || !sources.every(Boolean)) {
      restoreDraft(context);
      toast("网页取材无效，请回原页重试。");
      return;
    }
    const store = draftStore();
    const panel = element("section");
    panel.dataset.webReview = "";
    panel.className = "web-source-review";
    panel.setAttribute("aria-labelledby", "webSourceReviewTitle");
    const heading = element("h3", "核对网页来源");
    heading.id = "webSourceReviewTitle";
    const summary = element("p", context.label);
    summary.className = "web-source-destination";
    panel.append(heading, summary);
    const choices = sources.map(source => {
      const url = element("p", source.url);
      url.className = "web-source-url";
      const label = element("label");
      const selected = element("input");
      selected.type = "checkbox";
      selected.checked = true;
      if (batch) label.append(selected);
      label.append(element("strong", source.title));
      panel.append(label, url);
      if (source.text) panel.append(element("blockquote", source.text));
      return selected;
    });
    panel.append(element("small", "加入草稿后仍可移除。发送消息时才会附上所选来源。"));
    const actions = element("footer");
    const discard = element("button", "取消");
    const accept = element("button", "加入草稿");
    discard.type = accept.type = "button";
    discard.className = "btn";
    accept.className = "btn primary";
    discard.onclick = () => cancel(true);
    accept.onclick = () => {
      if (!stillActive(context)) return cancel();
      const prior = read(context, store);
      const chosen = sources.filter((_, index) => choices[index].checked);
      if (!chosen.length) return toast("请选择至少一个来源，或取消。");
      const next = mergeWebSources(prior, chosen);
      if (next.length > maxWebSources) {
        toast("每条消息最多 4 个网页来源。");
        return;
      }
      replace(context, next, store);
      cancel(true);
      document.getElementById(context.input)?.focus({ preventScroll: true });
    };
    actions.append(discard, accept);
    panel.append(actions);
    review = { context, panel };
    mountReview();
    discard.focus({ preventScroll: true });
  }
  window.addEventListener("daily:web-source", reviewCapture);
  window.addEventListener("daily:web-sources", reviewCapture);
  const css = element("link");
  css.rel = "stylesheet";
  css.href = "/web-sources.css";
  document.head.append(css);

  function chips(scope, privateBot) {
    const entries = read(scope);
    if (!entries.length) return "";
    return '<div class="web-source-chips" aria-label="草稿网页来源">' + entries.map((source, index) =>
      '<span class="contextchip">' + esc(webSourceLabel[source.kind] + " · " + source.title) +
      button("移除", "webSource.remove", (scope.thread ? "thread" : "room") + ":" + index, "textbtn") + "</span>").join("") +
      (privateBot && entries.some(entry => entry.kind === "selection")
        ? '<label class="web-ask"><input type="checkbox" name="askWithSources">发送时请助手按要求处理选段</label>'
        : "<small>网页引用仅保存到对话</small>") + "</div>";
  }

  function snapshot(message, place, canReopen) {
    if (message.withdrawn || message.deleted) return "";
    return (message.webSources || []).map(item => {
      const source = webSource(item);
      if (!source) return "";
      const key = place + "-web-source-" + item.id;
      return '<details class="web-source-snapshot turn-activity" data-log-view="' + esc(key) + '">' +
        '<summary>' + esc("引用资料 · " + webSourceLabel[source.kind] + " · " + source.title) + '</summary>' +
        '<div class="web-source-url">' + esc(source.url) + '</div><time datetime="' + esc(source.capturedAt) + '">' +
        esc(new Date(source.capturedAt).toLocaleString("zh-CN")) + '</time>' +
        (source.text ? "<p>当时摘录</p><blockquote>" + esc(source.text) + "</blockquote>" : "") +
        "<small>" + (source.text ? "读取范围 · 所选文字" : "读取范围 · 链接") + "</small> " +
        (canReopen ? button("回到原网页", "webSource.reopen", message.id + ":" + item.id, "textbtn") : "") +
        '</details>';
    }).join("") + (message.sourceRecords || []).map(source => fileSnapshot(message, source, place)).join("");
  }

  function fileSnapshot(message, source, place) {
    const key = place + "-document-source-" + message.id + "-" + source.id;
    const start = '<details class="document-source-snapshot turn-activity" data-log-view="' + esc(key) + '">';
    if (source.unavailable)
      return start + '<summary>引用资料 · 已不可用</summary><p>来源已失效或不再获授权。</p></details>';
    const index = pageKey(message, source);
    const saved = draftStore().get(index);
    const current = Number.isSafeInteger(saved) ? Math.max(0, Math.min(saved, pageCount(source) - 1)) : 0;
    const prefix = message.id + ":" + source.id;
    const excerpts = (source.excerpts || []).slice(current * pageSize, (current + 1) * pageSize).map((quote, i) =>
      '<li><strong>' + esc(quote.label) + '</strong><blockquote>' + esc(quote.text) + '</blockquote>' +
      (quote.clipped ? "<small>已截取</small>" :
        ["audio", "sheet"].includes(source.kind) ? button("定位原件", "sourceRecords.original", prefix + ":" + (current * pageSize + i), "textbtn") : "") +
      '</li>').join("");
    const controls = pageCount(source) > 1 ?
      '<div class="document-source-pages">' +
      (current ? button("上一页", "sourceRecords.page", prefix + ":" + (current - 1), "textbtn") : "") +
      '<small>摘录 ' + (current + 1) + " / " + pageCount(source) + " 页</small>" +
      (current + 1 < pageCount(source) ? button("下一页", "sourceRecords.page", prefix + ":" + (current + 1), "textbtn") : "") +
      '</div>' : "";
    const missing = [...(source.missing || []), ...(source.limited ? ["离线回查保留了部分已读取的摘录"] : [])];
    return start + '<summary>' + esc("引用资料 · " + (sourceNames[source.kind] || "文件") + " · " + source.title) + '</summary>' +
      '<div class="web-source-url">' + esc(source.path) + " · v" + Number(source.revision) + (source.final ? " · 定稿" : "") + '</div>' +
      '<small>' + (source.read ? "读取范围 · " + source.read + (source.kind === "sheet" ? " 个单元格" : source.kind === "audio" ? " 段转录" : " 行文字") :
        "读取范围 · 正文暂不可查") + '</small> ' +
      button("打开固定原件", "sourceRecords.original", prefix, "textbtn") +
      missing.map(note => '<div class="web-source-url">' + esc(note) + '</div>').join("") +
      (excerpts ? '<ol class="source-excerpts">' + excerpts + '</ol>' : "") + controls + '</details>';
  }

  function showPage(message, source, page) {
    if (!message || !source || source.unavailable || !Number.isSafeInteger(page) || page < 0 || page >= pageCount(source)) return;
    draftStore().set(pageKey(message, source), page);
    render();
  }

  function reopen(key) {
    const [messageId, sourceId] = key.split(":");
    const message = currentMessage(messageId);
    const url = message && !message.withdrawn && !message.deleted &&
      readableWebUrl(message.webSources?.find(item => item.id === sourceId)?.url);
    if (!url) throw Error("这条网页来源已不可查看。");
    window.dispatchEvent(new CustomEvent("daily:web-reopen", { detail: { url } }));
  }
  function sent(scope, posted, store) {
    if (!posted.length) return;
    const pending = read(scope, store);
    replace(scope, pending.filter(source => !posted.some(item =>
      item.capturedAt === source.capturedAt && sameWebSource(item, source))), store);
  }
  return { cancel, contextChanged, mountReview, sending, read, chips, snapshot, reopen, sent, showPage, reviewing: () => Boolean(review),
    remove(scope, index) {
      if (!scope) return;
      replace(scope, read(scope).filter((_, position) => position !== index));
      render();
    },
  };
}
