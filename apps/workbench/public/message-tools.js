import { reactionChoices } from "./messages.js";

// A single surface for both the timeline and its thread. It never traps the
// reader in a modal or handles submission of a forward / destructive action.
export function messageTools({ esc, icon, ib, button, reader, getSpace, getRoom, canWrite }) {
  const panel = document.createElement("div");
  panel.id = "messageMenu";
  panel.setAttribute("role", "group");
  panel.setAttribute("aria-label", "消息操作");
  panel.hidden = true;
  document.body.append(panel);
  let anchor, session, timer, pendingRow, leaveTimer, hoverOnly, message, work, level;
  const mine = (m, emoji) => !!m.reactions?.[emoji]?.includes(reader());
  const canForward = (r, m) => !r.team && getSpace().channels.some(c =>
    c.id !== r.id && (!(m.privateOwner || r.privateOwner) || c.privateOwner === (m.privateOwner || r.privateOwner)));
  function actions(m, thread = false) {
    if (m.withdrawn || m.deleted) return "";
    const pressed = mine(m, "👍");
    const like = ib("thumb", pressed ? "取消点赞" : "点赞", "mail.react", m.id + ":👍")
      .replace("<button ", '<button aria-pressed="' + pressed + '" data-like="" ');
    return '<div class="msgtools" role="group" aria-label="消息快捷操作">' +
      (canWrite() ? like + ib("reply", "引用回复", thread ? "thread.quote" : "reply", m.id) +
        (canForward(getRoom(),m) ? ib("forward","转发","mail.forward",m.id) : "") : "") +
      (thread ? "" : ib("chat","在话题中回复","thread",m.id)) +
      ib("more","更多","mail.message",m.id).replace("<button ", '<button aria-expanded="false" aria-controls="messageMenu" ') +
      "</div>";
  }
  function chips(m) {
    if (m.withdrawn) return "";
    const rows = Object.entries(m.reactions || {});
    if (!rows.length) return "";
    const people = getSpace().members || [];
    return '<div class="react-list">' + rows.map(([emoji, ids]) => {
      const names = ids.map(id => id === reader() ? "我" : id === "owner" ? "空间所有者" :
        people.find(p => p.id === id)?.name || "成员");
      const selected = mine(m,emoji);
      const hint = names.join("、") + (canWrite() ? selected ? " · 点击取消回应" : " · 点击一起回应" : "");
      return '<button type="button" class="reaction' + (selected ? " mine" : "") + '" title="' + esc(hint) +
        '" aria-pressed="' + selected + '" ' + (canWrite() ? 'data-act="mail.react" data-id="' +
        esc(m.id + ":" + emoji) + '"' : 'aria-disabled="true"') + '>' + esc(emoji) + ' ' + ids.length +
        '<span>' + esc(names.slice(0, 3).join("、") + (names.length > 3 ? " 等" : "")) + '</span></button>';
    }).join("") + "</div>";
  }
  function close(restore = false) {
    clearTimeout(timer);
    pendingRow = null;
    clearTimeout(leaveTimer);
    if (!anchor) return;
    const el = anchor;
    if (!hoverOnly) el.setAttribute("aria-expanded","false");
    el.classList.remove("tools-open");
    panel.hidden = true;
    panel.replaceChildren();
    anchor = message = work = null;
    if (restore && el.isConnected) el.focus({preventScroll:true});
  }
  function paint(second = false) {
    level = second;
    const m = message, r = getRoom(), id = m.id;
    const row = (glyph, label, act, key = id, cls = "") =>
      button(icon(glyph) + esc(label), act, key, "msg-option " + cls);
    const reactions = canWrite() ? '<div class="reactionbar">' + reactionChoices.map(emoji =>
      '<button type="button" aria-pressed="' + mine(m,emoji) + '" data-act="mail.react" data-id="' +
      esc(id + ":" + emoji) + '">' + esc(emoji) + '</button>').join("") + "</div>" : "";
    const forward = canWrite() && canForward(r,m);
    panel.classList.toggle("emotes-only", hoverOnly);
    panel.innerHTML = second ? row("reply","返回","tools.back") + '<hr>' + work.extra :
      reactions + (hoverOnly ? "" :
      row("copy","复制正文","mail.copy") +
      (work.bodyDoc ? row("docs", "打开正文", "doc", work.bodyDoc) : "") +
      (work.source ? row("clock", "打开来源会话", "task", work.source) : "") +
      row("star",work.saved ? "取消收藏" : "收藏消息","mail.save") +
      (canWrite() ? row("pin",m.pinned ? "取消置顶" : "置顶","pin") : "") +
      row("unread","从这里标为未读","mail.unread",r.id + ":" + id) +
      (forward ? "<hr>" + row("forward","转发","mail.forward") +
        (r.messages.filter(x=>!x.withdrawn && !x.deleted).length > 1 ?
          row("multi","合并转发","mail.forwardBatch") : "") : r.team ? '<small>群消息仅在本群可见</small>' : "") +
      (work.extra ? '<hr>' + row("tasks","工作操作","tools.work") : "") +
      (work.owned ? '<hr>' + (m.poll ? "" : row("edit","编辑正文","mail.edit")) +
        row("reply","撤回消息","mail.withdraw") + row("trash","删除消息","mail.delete",id,"danger") : ""));
    const rect = anchor.getBoundingClientRect();
    panel.hidden = false;
    const width = panel.offsetWidth, height = panel.offsetHeight;
    const x = hoverOnly ? rect.left + rect.width / 2 - width / 2 : rect.right - width;
    const y = (hoverOnly ? rect.top - height > 8 : rect.bottom + height > innerHeight - 8 && rect.top > innerHeight - rect.bottom)
      ? rect.top - height : rect.bottom;
    panel.style.left = Math.max(6,Math.min(innerWidth-width-6,x)) + "px";
    panel.style.top = Math.max(6,Math.min(innerHeight-height-6,y)) + "px";
    panel.scrollTop = 0;
  }
  function show(el, m, contents) {
    const toggle = anchor === el;
    close();
    if (toggle || !m || m.withdrawn) return;
    anchor = el;
    message = m;
    session = [getSpace().id,getRoom().id,reader(),canWrite()].join(":");
    work = contents;
    hoverOnly = !contents;
    el.classList.add("tools-open");
    if (!hoverOnly) el.setAttribute("aria-expanded","true");
    paint();
    if (!hoverOnly) panel.querySelector(".msg-option")?.focus({preventScroll:true});
  }
  function later() {
    clearTimeout(timer);
    pendingRow = null;
    clearTimeout(leaveTimer);
    if (anchor && hoverOnly) leaveTimer = setTimeout(() => close(), 180);
  }
  document.addEventListener("pointerover", e => {
    const like = e.target.closest("[data-like]");
    if (!like || e.pointerType === "touch" || like.contains(e.relatedTarget) || (anchor && !hoverOnly)) return;
    clearTimeout(leaveTimer);
    if (like === anchor) return;
    const row = like.closest("article")?.id;
    if (!row || pendingRow === row) return;
    clearTimeout(timer);
    pendingRow = row;
    const { clientX, clientY } = e;
    timer = setTimeout(() => {
      pendingRow = null;
      const current = document.getElementById(row)?.querySelector("[data-like]");
      if (!current || !canWrite()) return;
      // Rendering replaces article nodes. Chromium can leave :hover on the
      // toolbar until the next pointer move, even when its button is under it.
      if (!current.matches(":hover")) {
        const bar = current.closest(".msgtools"), rect = current.getBoundingClientRect();
        if (!bar?.matches(":hover") || !bar.contains(document.elementFromPoint(clientX,clientY)) ||
          clientX < rect.left || clientX >= rect.right || clientY < rect.top || clientY >= rect.bottom) return;
      }
      const id = current.dataset.id.split(":")[0];
      show(current, getRoom().messages.find(m => m.id === id));
    }, 450);
  });
  document.addEventListener("pointerout", e => {
    const el = e.target.closest("[data-like]");
    if (el && !el.contains(e.relatedTarget)) later();
  });
  panel.addEventListener("pointerenter", () => clearTimeout(leaveTimer));
  panel.addEventListener("pointerleave", later);
  document.addEventListener("pointerdown", e => {
    if (!panel.contains(e.target) && !anchor?.contains(e.target)) close();
  }, true);
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && pendingRow) later();
    if (!anchor) return;
    if (e.key === "Escape") {
      e.preventDefault(); e.stopPropagation(); close(!hoverOnly); return;
    }
    if (!panel.contains(e.target)) return;
    if (e.key === "Tab") { close(true); return; }
    if (e.key === "ArrowLeft" && level) { e.preventDefault(); expand(false); return; }
    if (!["ArrowUp","ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const items = [...panel.querySelectorAll("button:not(:disabled)")];
    items[(items.indexOf(e.target) + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
  },true);
  window.addEventListener("resize", () => close());
  document.addEventListener("wheel", e => {
    if (anchor && !panel.contains(e.target)) close();
  },true);
  function expand(second) {
    if (!anchor || !work) return;
    paint(second);
    panel.querySelector(second ? "button" : '[data-act="tools.work"]')?.focus({preventScroll:true});
  }
  function refresh() {
    if (!anchor || anchor.isConnected) return;
    const row = document.getElementById(anchor.closest("article")?.id);
    const current = row?.querySelector(hoverOnly ? "[data-like]" : '[data-act="mail.message"]');
    if (session !== [getSpace().id,getRoom().id,reader(),canWrite()].join(":") || !current || !getRoom().messages.some(m => m.id === message.id && !m.withdrawn &&
      !m.deleted && m.editRevision === message.editRevision)) return close();
    anchor = current;
    anchor.classList.add("tools-open");
    if (!hoverOnly) anchor.setAttribute("aria-expanded","true");
  }
  return {actions, chips, show, close, expand, refresh};
}
