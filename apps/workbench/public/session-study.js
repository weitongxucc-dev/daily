import { publicEventText } from "./agent-turn.js";
export function nextSessionPrompt(t, loop, delivery) {
  if (["accepted", "archived"].includes(t.status)) return null;
  if (t.status === "waiting")
    return { source: "会话等待人工确认", text: "请列出这一步需要我确认的具体信息，以及确认后你会继续做什么。" };
  if (t.status === "failed")
    return { source: "最近一次执行失败", text: "请根据最近一次失败记录，说明已经完成的步骤、失败原因和最小重试范围。" };
  const gap = loop?.collectionCards.find((card) => card.status === "pending");
  if (gap) return { source: "未完成的采集卡", text: "请列出核实「" + gap.title + "」还缺的材料，以及应找谁补齐。" };
  if (loop && !loop.evidence.length)
    return { source: "当前问题尚未登记证据", text: "请针对「" + loop.title + "」列出可核对的原始记录、来源位置和一个反例。" };
  if (t.status === "review" && delivery?.body?.trim()) {
    const excerpt = delivery.body.trim().split(/\r?\n/).find((line) => line.trim() && !line.startsWith("#")) || delivery.title;
    return { source: "待验收的第 " + delivery.version + " 稿", text: "请说明「" + excerpt.trim().slice(0, 56) + "」依据的原始材料，并指出仍需人工核对的部分。" };
  }
  return { source: "当前工作要求", text: "围绕「" + t.prompt.trim().slice(0, 54) + "」，请先告诉我已确认的事实和下一步需要我配合的地方。" };
}

export function sessionStudy({ S, state, task, doc, esc, modal, button, select, goTask, render, status, cmd, hide, toast }) {
  const pairs = new Map();
  const scope = () => S().id + ":" + (state().actorId || "owner");
  const get = (id) => S().tasks.find((row) => row.id === id);
  const omittedHints = new Set();
  const draftKey = (id) => scope() + ":session:" + id;
  const logKey = (t) => "daily.foldExecution." + scope() + ":" + t.assistant;
  function foldExecution(t) { return localStorage.getItem(logKey(t)) === "1"; }
  function suggestion(t) {
    if (state().actorRole === "viewer" || omittedHints.has(draftKey(t.id))) return null;
    return nextSessionPrompt(t, t.fde && S().loops.find((l) => l.id === t.fde.loopId), doc(t.versions.at(-1)));
  }
  function hint(t, draft) {
    const candidate = suggestion(t);
    if (!candidate) return "";
    return '<div class="session-hint" id="sessionHint"' + (draft ? " hidden" : "") +
      '><small>本地建议 · ' + esc(candidate.source) + '</small> ' +
      button(esc(candidate.text), "study.useHint", t.id, "recordlink") +
      ' <kbd>Tab</kbd></div>';
  }
  function acceptHint(t) {
    const box = document.getElementById("note"), candidate = suggestion(t);
    if (!box || box.value || !candidate || document.getElementById("sessionHint")?.hidden !== false) return false;
    box.value = candidate.text;
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
    box.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  }
  function hintKey(event) {
    const box = event.target, el = document.getElementById("sessionHint"), t = task();
    if (!t || box.id !== "note" || !el || el.hidden || box.value || event.isComposing || event.keyCode === 229 ||
        event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return false;
    if (event.key === "Escape") { omittedHints.add(draftKey(t.id)); el.remove(); return true; }
    return event.key === "Tab" && acceptHint(t);
  }
  const peerOf = (t) => get(pairs.get(scope() + ":" + t.id));
  function pair(first, second) {
    if (!get(first) || !get(second) || first === second) throw Error("请选择两个不同的可见会话");
    pairs.set(scope() + ":" + first, second);
    pairs.set(scope() + ":" + second, first);
    goTask(first);
  }
  function layouts() {
    try {
      const rows = JSON.parse(localStorage.getItem("daily.sessionLayouts." + scope()) || "[]");
      return Array.isArray(rows) ? rows.filter((r) => r && typeof r.name === "string" && get(r.first) && get(r.second)) : [];
    } catch { return []; }
  }
  function renderPair(t, primary) {
    const peer = peerOf(t);
    if (!peer) return primary;
    const deliveries = peer.versions.map(doc).filter(Boolean);
    return '<div class="session-split"><div class="session-primary">' + primary +
      '</div><aside class="session-reference" data-peer="' + esc(peer.id) + '" aria-label="并排会话"><header><strong>' + esc(peer.title) +
      '</strong>' + status(peer) + '</header><div class="actionrow">' + button("切到此会话", "task", peer.id) +
      button("关闭并排", "study.close") + '</div><small>' + esc(peer.engine + (peer.model ? " · " + peer.model : "")) +
      '</small><h3>工作要求</h3><p class="prose">' + esc(peer.prompt) + '</p>' +
      deliveries.map((d, i) => "<section><h3>第 " + (i + 1) + " 稿</h3><p class=\"prose\">" + esc(d.body) +
        "</p>" + button("打开交付文件", "doc", d.id) + "</section>").join("") +
      (!deliveries.length && peer.events.some(publicEventText) ? '<h3>最近进度</h3><p>' + esc(publicEventText(peer.events.findLast(publicEventText))) + "</p>" : "") +
      "</aside></div>";
  }
  function entries(t) {
    return [
      { anchor: "session-prompt", title: "工作要求", body: t.prompt },
      ...t.versions.map((id, i) => ({ anchor: "turn-" + id, title: "第 " + (i + 1) + " 稿",
        body: [doc(id)?.body, ...(doc(id)?.notes || [])].filter(Boolean).join("\n") })),
      ...t.events.flatMap((event, i) => {
        const body = publicEventText(event);
        return body ? [{ anchor: "session-event-" + i, title: "执行记录 " + (i + 1), body }] : [];
      }),
    ];
  }
  function search(t) {
    const rows = entries(t);
    modal("查找当前会话", '<label>关键词<input type="search" id="sessionQuery" autocomplete="off"></label>' +
      '<div id="sessionMatches" class="session-matches" aria-live="polite"></div>');
    const input = document.getElementById("sessionQuery"), results = document.getElementById("sessionMatches");
    input.oninput = () => {
      const q = input.value.trim().toLowerCase();
      if (!q) { results.replaceChildren(); return; }
      const hits = rows.flatMap((r) => {
        const index = r.body.toLowerCase().indexOf(q);
        if (index < 0) return [];
        const snippet = esc(r.body.slice(Math.max(0, index - 30), index)) +
          "<mark>" + esc(r.body.slice(index, index + q.length)) + "</mark>" + esc(r.body.slice(index + q.length, index + q.length + 40));
        return [button(esc(r.title) + " · " + snippet, "study.jump", r.anchor, "recordlink")];
      });
      results.innerHTML = hits.join("") || "<p>当前会话没有匹配内容。</p>";
    };
    input.focus();
  }
  function chooser(t, save = false) {
    const others = S().tasks.filter((row) => row.id !== t.id);
    const saved = layouts();
    const buttons = saved.map((r, i) => '<div>' + button(esc(r.name), "study.layout", String(i)) +
      button("移除分组", "study.removeLayout", String(i), "textbtn") + "</div>").join("");
    modal(save ? "保存会话分组" : "并排会话", (save ? '<label>分组名称<input name="name" required maxlength="80"></label>' : "") +
      (others.length ? select("并排查看", "second", others.map((row) => [row.id, row.title]), peerOf(t)?.id) : "<p>请先创建另一个会话。</p>") +
      (buttons ? '<h3>已保存的分组</h3>' + buttons : ""), others.length ? (f) => {
        const second = f.get("second");
        if (save) {
          const name = f.get("name").trim();
          if (!name) throw Error("请输入分组名称");
          localStorage.setItem("daily.sessionLayouts." + scope(), JSON.stringify([...saved.filter((r) => r.name !== name),
            { name, first: t.id, second }]));
        }
        pair(t.id, second);
      } : null, save ? "保存并打开" : "并排打开");
  }
  async function act(name, id) {
    const t = task();
    if (!t) return;
    switch (name) {
      case "study.find": return search(t);
      case "study.toggleExecution": {
        localStorage.setItem(logKey(t), foldExecution(t) ? "0" : "1");
        hide(); render();
        return;
      }
      case "study.useHint": if (id === t.id) acceptHint(t); return;
      case "study.pair": return chooser(t);
      case "study.save": return chooser(t, true);
      case "study.close": {
        const peer = peerOf(t);
        pairs.delete(scope() + ":" + t.id);
        if (peer && pairs.get(scope() + ":" + peer.id) === t.id) pairs.delete(scope() + ":" + peer.id);
        return render();
      }
      case "study.layout": {
        const row = layouts()[Number(id)];
        if (row) { hide(); pair(row.first, row.second); }
        return;
      }
      case "study.removeLayout": {
        const rows = layouts();
        rows.splice(Number(id), 1);
        localStorage.setItem("daily.sessionLayouts." + scope(), JSON.stringify(rows));
        return chooser(t);
      }
      case "study.jump": {
        hide();
        const el = document.getElementById(id);
        if (!el || !el.closest(".detailview")) return;
        if (el.closest("details")) el.closest("details").open = true;
        if (el.classList.contains("desk-turn")) el.querySelector(".bubble-frame")?.classList.add("expanded");
        el.tabIndex = -1;
        el.focus({ preventScroll: true });
        el.scrollIntoView({ block: "center" });
        return;
      }
      case "study.share": {
        const row = doc(id);
        if (row?.task !== t.id) return;
        const rooms = S().channels.filter((r) => !row.privateOwner || r.privateOwner === row.privateOwner);
        modal("分享本轮交付", select("目标对话", "channel", rooms.map((r) => [r.id, r.name]), t.channel) +
          '<p>' + esc(row.title) + "</p>", async (f) => {
          await cmd("message.send", { channel: f.get("channel"), text: "分享「" + t.title + "」第 " + row.version + " 稿", docs: [id] });
          toast("本轮交付已分享到所选对话");
        }, "发送");
        return;
      }
    }
  }
  return { act, pair, renderPair, draftKey, hint, hintKey, foldExecution };
}
