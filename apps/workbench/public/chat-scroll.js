const timeline = ".timeline,.threadpane,.detailview";
const threshold = 40;
const track = new WeakMap();
const phase = new WeakMap();

function isReading(pane) {
  const selection = document.getSelection();
  return (selection && !selection.isCollapsed && pane.contains(selection.anchorNode)) ||
    document.querySelector("#dialog[open], #readerDock:not([hidden]), [data-chat-model-popup]");
}

const nearEnd = pane => pane.scrollHeight - pane.clientHeight - pane.scrollTop <= threshold;
const marker = pane => pane.parentElement?.querySelector(":scope > [data-return-latest]");
function reviewTail(pane) {
  const button = marker(pane);
  if (button) button.hidden = nearEnd(pane);
}

export function captureReading(pane) {
  if (!pane) return null;
  const top = pane.getBoundingClientRect().top;
  const anchor = [...pane.querySelectorAll("article[id],.desk-turn[id]")].find(node =>
    node.getBoundingClientRect().bottom > top && node.getClientRects().length);
  return { follow: nearEnd(pane) && !isReading(pane), top: pane.scrollTop,
    anchor: anchor?.id, offset: anchor && anchor.getBoundingClientRect().top - top };
}

export function restoreReading(pane, snapshot, startAtEnd = false) {
  if (!pane) return;
  if (snapshot?.follow || (!snapshot && startAtEnd)) pane.scrollTop = pane.scrollHeight;
  else if (snapshot) {
    const node = snapshot.anchor && document.getElementById(snapshot.anchor);
    pane.scrollTop = node && pane.contains(node)
      ? pane.scrollTop + node.getBoundingClientRect().top - pane.getBoundingClientRect().top - snapshot.offset
      : snapshot.top;
  }
  if (!track.has(pane)) {
    track.set(pane, true);
    // Closing a tall disclosure can remove the entire unread gap before a scroll event fires.
    pane.addEventListener("click", event => {
      const summary = event.target.closest(".team-status details[open] > summary");
      if (!summary || event.defaultPrevented || event.target.closest("button,a,input")) return;
      event.preventDefault();
      summary.parentElement.open = false;
      reviewTail(pane);
    });
    pane.addEventListener("scroll", () => reviewTail(pane), { passive: true });
  }
  reviewTail(pane);
}

export function returnToLatest(pane) {
  if (!pane) return;
  pane.scrollTop = pane.scrollHeight;
  reviewTail(pane);
}

function stableSections(text) {
  let fence = false, stable = 0, offset = 0;
  for (const line of text.split("\n").slice(0, -1)) {
    if (/^[ \t]{0,3}\x60{3}/.test(line)) fence = !fence;
    offset += line.length + 1;
    if (!line.trim() && !fence) stable = offset;
  }
  return [text.slice(0, stable), text.slice(stable)];
}

export function paintLiveReplies(rows, preview) {
  const panes = new Map();
  for (const element of document.querySelectorAll("[data-answer-stream]")) {
    const row = rows.find(reply => reply.id === element.dataset.answerStream && reply.epoch === Number(element.dataset.epoch));
    const text = row?.text || "";
    let prior = phase.get(element);
    if (prior?.text === text) continue;
    const pane = element.closest(timeline);
    if (pane && !panes.has(pane)) panes.set(pane, captureReading(pane));
    if (!prior || !text.startsWith(prior.text)) {
      const stable = document.createElement("div");
      const tail = document.createElement("span");
      tail.className = "answer-tail";
      const node = document.createTextNode("");
      tail.append(node);
      element.replaceChildren(stable, tail);
      prior = { stable, tail: node, prefix: "", text: "" };
    }
    const [prefix, remainder] = stableSections(text);
    if (prefix !== prior.prefix) {
      const article = preview(prefix.slice(prior.prefix.length), () => ({ visibleRows: 6 }));
      prior.stable.append(...article.children);
      prior.prefix = prefix;
    }
    if (remainder.startsWith(prior.tail.data)) prior.tail.appendData(remainder.slice(prior.tail.length));
    else prior.tail.data = remainder;
    prior.text = text;
    element.toggleAttribute("data-has-text", Boolean(text));
    phase.set(element, prior);
    const label = element.closest(".live-reply,.team-step,.chat-run")?.querySelector("[data-trace-stream-label]");
    if (label && text) label.textContent = "正在回复";
  }
  for (const [pane, view] of panes) restoreReading(pane, view);
}
