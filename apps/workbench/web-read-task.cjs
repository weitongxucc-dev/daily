const { randomUUID } = require("node:crypto");

const lifetime = 60_000;
const live = new Set(["offered", "approved", "running", "paused"]);

function createWebReadTask({ select, validate, collect, changed, clock = Date.now, schedule = setTimeout }) {
  let task, timer;
  function snapshot() {
    if (!task) return null;
    const { id, threadId, state, expiresAt, reason, targets } = task;
    return { id, threadId, state, expiresAt: new Date(expiresAt).toISOString(), reason,
      targets: targets.map(({ id, url, title }) => ({ id, url, title })) };
  }
  function transition(state, reason = "") {
    task.state = state;
    task.reason = reason;
    task.revision++;
    if (!live.has(state)) clearTimeout(timer);
    changed();
    return snapshot();
  }
  function invalidate(reason = "网页、标签或当前话题已经变化。") {
    if (live.has(task?.state)) transition("revoked", reason);
  }
  function valid() {
    if (clock() >= task.expiresAt) {
      transition("expired", "网页读取授权已到期。");
      throw Error(task.reason);
    }
    try { validate(task.targets); }
    catch {
      invalidate();
      throw Error(task.reason);
    }
  }

  async function run() {
    if (task.state !== "approved") throw Error("请先批准本次网页读取。");
    valid();
    const current = task;
    transition("running");
    const revision = task.revision;
    const sources = [];
    function guard() {
      if (task !== current || revision !== task.revision || task.state !== "running")
        throw Error("网页读取已中断，结果未交给草稿。");
      valid();
    }
    try {
      for (const target of current.targets) {
        guard();
        let outcome;
        try { outcome = await collect(target); }
        catch {
          guard();
          throw Error("当前网页正文不可读。");
        }
        guard();
        if (outcome?.handoff) {
          const reason = "检测到登录页面。请本人处理，随后重新申请读取。";
          transition("handoff", reason);
          throw Error(reason);
        }
        if (outcome?.private) throw Error("网页可见文字可能含凭据，无法带回草稿。请本人检查后选段引用。");
        if (outcome?.limit) throw Error("可见文字超过读取上限，请缩小视口或改用选段引用。");
        if (typeof outcome?.text !== "string" || !outcome.text || outcome.text.length > 4000)
          throw Error("网页视口没有可读取的正文，请核对两页。");
        sources.push({ kind: "selection", title: target.title, url: target.url, text: outcome.text,
          capturedAt: new Date(clock()).toISOString() });
      }
      guard();
      transition("completed");
      return { threadId: current.threadId, sources };
    } catch (error) {
      if (task === current && task.state === "running" && task.revision === revision)
        transition("failed", "网页读取未完成，请核对页面后重试。");
      throw error;
    }
  }

  function command(request) {
    const { action, id, tabIds, threadId } = request || {};
    if (action === "status") return snapshot();
    if (action === "offer") {
      if (!Array.isArray(tabIds) || tabIds.length !== 2 || tabIds[0] === tabIds[1] ||
          !tabIds.every(value => typeof value === "string") || typeof threadId !== "string" ||
          !threadId.trim() || threadId.length > 200) throw Error("请选择两张网页标签和一个原话题。");
      const targets = select(tabIds);
      clearTimeout(timer);
      task = { id: randomUUID(), targets, threadId, expiresAt: clock() + lifetime, revision: 0 };
      const current = task;
      timer = schedule(() => {
        if (task === current && live.has(task.state)) transition("expired", "网页读取授权已到期。");
      }, lifetime);
      timer.unref?.();
      return transition("offered");
    }
    if (!task || id !== task.id || !live.has(task.state))
      throw Error("网页读取授权已结束，请重新申请。");
    if (action === "stop" || action === "revoke" || action === "handoff")
      return transition({ stop: "stopped", revoke: "revoked", handoff: "handoff" }[action]);
    valid();
    switch (action) {
      case "approve":
        if (task.state === "offered") return transition("approved");
        break;
      case "pause":
        if (["approved", "running"].includes(task.state)) return transition("paused");
        break;
      case "resume":
        if (task.state === "paused") return transition("approved");
        break;
      case "run":
        return run();
    }
    throw Error("当前网页读取状态不能执行此操作。");
  }
  return { command, invalidate, snapshot };
}

// Executed verbatim in the isolated world of the approved main frame.
// Field values, markup, hidden content and offscreen text never leave that frame.
function viewportText() {
  const maxText = 4000;
  const width = window.innerWidth, height = window.innerHeight;
  if (!document.body) return { text: "" };
  const range = document.createRange();
  const seen = new Map();
  function visible(element) {
    if (!element) return false;
    if (seen.has(element)) return seen.get(element);
    const css = getComputedStyle(element);
    const ok = css.display !== "none" && css.visibility === "visible" && css.opacity !== "0" &&
      (element === document.documentElement || visible(element.parentElement));
    seen.set(element, ok);
    return ok;
  }
  const intersects = box => box.width > 0 && box.height > 0 && box.right > 0 && box.bottom > 0 && box.left < width && box.top < height;
  const login = 'input[type="password"],input[autocomplete~="current-password"],input[autocomplete~="one-time-code"],input[autocomplete~="username"]';
  if (/(?:^|\/)(?:login|log-in|signin|sign-in|oauth|authorize)(?:[/.]|$)/i.test(location.pathname) ||
      [...document.querySelectorAll(login)].some(element => visible(element) && [...element.getClientRects()].some(intersects)))
    return { handoff: true };
  const excluded = 'script,style,template,noscript,form,input,textarea,select,button,iframe,[hidden],[aria-hidden="true"],[inert],[contenteditable]:not([contenteditable="false"])';
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node.nodeType === Node.ELEMENT_NODE)
        return node.matches(excluded) || !visible(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const parts = [];
  let length = 0, measured = 0, overflow = false;
  function copy(node, start, end) {
    if (start === end || overflow || measured++ >= 6000) return "";
    range.setStart(node, start);
    range.setEnd(node, end);
    const rects = [...range.getClientRects()].filter(box => box.width > 0 && box.height > 0);
    if (!rects.some(intersects)) return "";
    const container = node.parentElement;
    const onScreen = rects.every(box => box.left >= 0 && box.top >= 0 && box.right <= width && box.bottom <= height &&
      container.contains(document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2)));
    if (onScreen) {
      overflow = end - start > maxText;
      return overflow ? "" : node.data.slice(start, end);
    }
    if (end - start <= 1) return "";
    const middle = Math.floor((start + end) / 2);
    return copy(node, start, middle) + copy(node, middle, end);
  }
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const characters = copy(node, 0, node.length);
    if (overflow || characters.length > maxText || measured >= 6000) return { limit: true };
    const text = characters.trim();
    if (!text) continue;
    length += text.length + Number(parts.length > 0);
    if (length > maxText) return { limit: true };
    parts.push(text);
  }
  return { text: parts.join("\n") };
}

module.exports = { createWebReadTask, viewportText };
