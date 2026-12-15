import { userError } from "./user-error.js";
const roles = { owner: "所有者", admin: "管理员", member: "成员", viewer: "只读访客" };

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function createSpaceSwitcher({ snapshot, current, connection, select, run, toast }) {
  const key = () => "daily.recent-spaces:" + snapshot().actorId;
  let anchor, popup, search, rows, summary, recent = [];
  let choosing = false;

  function close(restore = false) {
    if (!popup) return;
    popup.remove();
    popup = undefined;
    anchor?.setAttribute("aria-expanded", "false");
    if (restore) anchor?.focus({ preventScroll: true });
  }
  function position() {
    if (!popup || !anchor?.isConnected) return;
    const bounds = anchor.getBoundingClientRect();
    const left = Math.min(bounds.right + 6, document.documentElement.clientWidth - popup.offsetWidth - 8);
    Object.assign(popup.style, {
      left: Math.max(8, left) + "px", top: Math.max(8, bounds.top) + "px",
      maxHeight: "calc(100dvh - " + (Math.max(8, bounds.top) + 8) + "px)",
    });
  }
  function detail(space) {
    const state = snapshot();
    const scope = state.localClient
      ? (space.members?.length || space.network?.links?.some(link => link.accepted && !link.left)
        ? "协作空间" : "本机空间")
      : "设备已获本空间授权";
    const host = state.localClient ? "本机宿主" : location.host;
    const duplicate = state.spaces.filter(candidate => candidate.name === space.name).length > 1;
    return [host, scope, connection(), duplicate && "空间编号 " + space.id.slice(0, 8)].filter(Boolean).join(" · ");
  }
  function action(label, handler, cls) {
    const button = element("button", label, cls || "space-menu-action");
    button.type = "button";
    button.onclick = handler;
    return button;
  }
  function go(op) {
    close(true);
    Promise.resolve(run(op)).catch(error => toast(userError(error)));
  }
  function row(space) {
    const checked = space.id === current();
    const button = action("", async () => {
      if (choosing) return;
      if (checked) return close(true);
      choosing = true;
      try {
        await select(space.id);
        remember(space.id);
        close(true);
        anchor?.focus({ preventScroll: true });
      } catch (error) {
        toast(userError(error));
      } finally {
        choosing = false;
      }
    }, "space-menu-row");
    button.dataset.spaceId = space.id;
    if (checked) button.setAttribute("aria-current", "true");
    const badge = element("span", "▦", "space-menu-icon");
    badge.setAttribute("aria-hidden", "true");
    const info = element("span", "", "space-menu-info");
    info.append(element("span", space.name), element("small", detail(space)));
    button.append(badge, info);
    if (checked) button.append(element("span", "✓", "space-menu-check"));
    return button;
  }
  function remember(id) {
    if (!snapshot().localClient) return;
    recent = [id, ...recent.filter(item => item !== id)].slice(0, 5);
    try { localStorage.setItem(key(), JSON.stringify(recent)); } catch {}
  }
  function fillRows() {
    const spaces = snapshot().spaces;
    const term = search.value.trim().toLocaleLowerCase();
    const matches = spaces.filter(space =>
      [space.name, detail(space)].some(text => text.toLocaleLowerCase().includes(term)));
    const selected = spaces.find(space => space.id === current());
    const currentRow = selected && row(selected);
    if (currentRow) {
      const label = currentRow.querySelector(".space-menu-info > span");
      label.append(element("small", " · " + (roles[snapshot().actorRole] || snapshot().actorRole)));
    }
    summary.replaceChildren(...(currentRow ? [currentRow] : []));

    rows.replaceChildren();
    const shown = new Set([current()]);
    if (!term) {
      const entries = recent.map(id => spaces.find(space => space.id === id))
        .filter(space => space && space.id !== current());
      for (const entry of entries) shown.add(entry.id);
      if (entries.length) rows.append(element("p", "最近空间", "space-menu-label"),
        ...entries.map(row));
    }
    const remaining = matches.filter(space => term || !shown.has(space.id));
    if (!remaining.length && !term && currentRow)
      summary.prepend(element("small", "所有空间（" + spaces.length + "）", "space-menu-label"));
    if (remaining.length) rows.append(element("p", "所有空间（" + spaces.length + "）", "space-menu-label"), ...remaining.map(row));
    if (term && remaining.length) rows.querySelector("button").dataset.firstResult = "true";
    if (!matches.length) rows.append(element("p", "没有匹配的空间", "space-menu-label"));
  }
  function open(trigger) {
    if (popup) return close(true);
    anchor = trigger;
    try {
      recent = snapshot().localClient ? JSON.parse(localStorage.getItem(key()) || "[]") : [];
      if (!Array.isArray(recent)) recent = [];
    } catch { recent = []; }
    remember(current());
    popup = element("section", "", "space-menu");
    popup.setAttribute("role", "dialog");
    popup.setAttribute("aria-label", "工作空间");
    popup.setAttribute("popover", "manual");
    summary = element("header");
    search = element("input");
    search.type = "search";
    search.placeholder = "搜索空间";
    search.setAttribute("aria-label", "搜索空间");
    search.autocomplete = "off";
    search.oninput = fillRows;
    rows = element("div", "", "space-menu-results");
    const manage = element("div", "", "space-menu-management");
    manage.append(action("空间设置", () => go("settings")), action("通知", () => go("space.inbox")),
      action("版本信息", () => go("space.version")));
    popup.append(summary, element("p", "选择空间会切换成员和资料的访问范围。工作目录在「工作区」内选择。", "space-menu-label"),
      manage, search, rows);
    if (snapshot().localClient && snapshot().actorRole === "owner") {
      const footer = element("footer");
      footer.append(action("＋ 新建空间", () => go("space.new")));
      popup.append(footer);
    }
    popup.onkeydown = event => {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        return close(true);
      }
      if (!["ArrowUp", "ArrowDown"].includes(event.key) &&
          !(event.key === "Enter" && event.target === search)) return;
      event.preventDefault();
      const items = [...rows.querySelectorAll("button")];
      const index = items.indexOf(document.activeElement);
      const next = index + (event.key === "ArrowUp" ? -1 : 1);
      if (event.key === "Enter") {
        if (items.length === 1) items[0].click();
        else items[0]?.focus();
      }
      else if (next < 0) (index < 0 ? items.at(-1) : search)?.focus();
      else items[next]?.focus();
    };
    fillRows();
    document.body.append(popup);
    popup.showPopover();
    anchor.setAttribute("aria-expanded", "true");
    position();
    search.focus({ preventScroll: true });
  }
  function bind(trigger) {
    anchor = trigger;
    if (!popup) return;
    anchor?.setAttribute("aria-expanded", "true");
    const focused = document.activeElement;
    const scope = summary.contains(focused) ? summary : rows.contains(focused) ? rows : null;
    const id = focused?.dataset.spaceId;
    fillRows();
    if (scope && id)
      (scope.querySelector('[data-space-id="' + CSS.escape(id) + '"]') || search).focus({ preventScroll: true });
    position();
  }
  document.addEventListener("pointerdown", event => {
    if (!popup || popup.contains(event.target) || anchor.contains(event.target)) return;
    if (!event.target.closest("button, a[href], input, select, textarea, [tabindex]")) event.preventDefault();
    close(true);
  }, true);
  window.addEventListener("resize", position);
  return { open, close, bind };
}
