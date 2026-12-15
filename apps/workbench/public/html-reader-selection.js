const excluded = "style,script,template,noscript";
const meaningful = "p,li,td,th,h1,h2,h3,h4,h5,h6,blockquote,pre,caption,figcaption,dt,dd";
const maxText = 20000;
const maxParts = 1000;

export function htmlBodyText(source) {
  const template = document.createElement("template");
  template.innerHTML = source;
  template.content.querySelectorAll(excluded + ",head,title,iframe,object,embed,form,[hidden]").forEach(node => node.remove());
  for (const node of template.content.querySelectorAll(meaningful + ",div,section,article,br,tr"))
    node.append("\n");
  return template.content.textContent.replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, "\n\n").trim();
}

function entries(doc) {
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const rows = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue.trim();
    if (text && !node.parentElement?.closest(excluded))
      rows.push({ node, index: rows.length, text });
  }
  return rows;
}

function box(rect, win) {
  return [rect.left + win.scrollX, rect.top + win.scrollY, rect.width, rect.height];
}

function overlap(a, b) {
  const x = Math.max(a[0], b[0]), y = Math.max(a[1], b[1]);
  const width = Math.min(a[0] + a[2], b[0] + b[2]) - x;
  const height = Math.min(a[1] + a[3], b[1] + b[3]) - y;
  return width > 0 && height > 0 ? [x, y, width, height] : null;
}

function textBoxes(entry, doc, win, clampToScroll = true) {
  const clip = [];
  for (let element = entry.node.parentElement; element; element = element.parentElement) {
    const style = win.getComputedStyle(element);
    if (element.hasAttribute("data-daily-html-suppressed") || element.hidden || style.visibility !== "visible" || style.opacity === "0" || style.display === "none") return [];
    if (!clampToScroll || element === doc.body || element === doc.documentElement) continue;
    const clipX = /^(auto|scroll|hidden|clip)$/.test(style.overflowX);
    const clipY = /^(auto|scroll|hidden|clip)$/.test(style.overflowY);
    if (!clipX && !clipY) continue;
    const [x, y, width, height] = box(element.getBoundingClientRect(), win);
    clip.push([clipX ? x : -Infinity, clipY ? y : -Infinity, clipX ? x + width : Infinity, clipY ? y + height : Infinity]);
  }
  const range = doc.createRange();
  range.selectNodeContents(entry.node);
  return [...range.getClientRects()].map(rect => {
    let [x, y, width, height] = box(rect, win);
    let right = x + width, bottom = y + height;
    for (const [minX, minY, maxX, maxY] of clip) {
      x = Math.max(x, minX); y = Math.max(y, minY);
      right = Math.min(right, maxX); bottom = Math.min(bottom, maxY);
    }
    return [x, y, right - x, bottom - y];
  }).filter(([, , width, height]) => width > 0 && height > 0);
}

function dragRect(from, to) {
  return [Math.min(from.x, to.x), Math.min(from.y, to.y), Math.abs(from.x - to.x), Math.abs(from.y - to.y)];
}

function elementAt(target) {
  if (!target || target.matches("body,html")) return null;
  return target.closest(meaningful) || target.closest("div,section,article,figure") || target;
}

function partsMatch(first, second) {
  return first.length === second.length && first.every((part, i) =>
    part.index === second[i].index && part.text === second[i].text);
}

function fillFrame(doc, source) {
  const full = /^\s*<!doctype\s+html\s*>\s*<html\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*)<\/html>\s*$/i.exec(source);
  if (!full || full[1].includes("data-daily-html-unavailable")) return false;
  const attrs = doc.createElement("template");
  attrs.innerHTML = "<span" + full[1] + "></span>";
  const html = doc.documentElement;
  const allowed = new Set(["class", "id", "lang", "dir", "style", "title", "role", "hidden", "translate"]);
  for (const attribute of attrs.content.firstElementChild.attributes) {
    if (allowed.has(attribute.name)) html.setAttribute(attribute.name, attribute.value);
  }
  html.innerHTML = full[2];
  return Boolean(doc.body);
}

export function mountHtmlSelection({ preview, toggle, source, title, signal, canSelect, currentTarget, onChoose, onFailure }) {
  const shell = document.createElement("section");
  shell.className = "reader-html";
  const status = document.createElement("p");
  status.className = "reader-html-status";
  status.setAttribute("role", "status");
  status.textContent = "正在加载原版预览…";
  const viewport = document.createElement("div");
  viewport.className = "reader-html-viewport";
  const frame = document.createElement("iframe");
  frame.title = title + " 原版预览";
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.setAttribute("referrerpolicy", "no-referrer");
  const overlay = document.createElement("div");
  overlay.className = "reader-html-overlay";
  overlay.setAttribute("aria-hidden", "true");
  viewport.append(frame, overlay);
  shell.append(status, viewport);
  let doc, win, indexed = [], mode = false, pointer, hovered, selection, selectedElement, raf = 0;
  const opts = { signal };
  const capture = { signal, capture: true };
  const frameUrl = new URL("/html-review-frame", window.location.href);
  let idle = "原版预览";
  const guide = "点一个元素，或拖出一块区域。按 Esc 退出。";
  const hasFrame = () => !signal.aborted && !!doc && !!currentTarget();
  const part = ({ index, text }) => ({ index, text });
  const available = () => hasFrame() && canSelect();
  const visibleParts = element => indexed.filter(entry => element.contains(entry.node) && textBoxes(entry, doc, win).length);
  const partRects = entry => textBoxes(entry, doc, win);

  function syncToggle() {
    toggle.hidden = !canSelect();
    toggle.disabled = !available();
    toggle.setAttribute("aria-pressed", String(mode));
    shell.toggleAttribute("data-selecting", mode);
  }
  function draw(rects) {
    if (!win) return;
    const frameRect = frame.getBoundingClientRect();
    const xScale = frameRect.width / frame.offsetWidth, yScale = frameRect.height / frame.offsetHeight;
    const visible = [win.scrollX, win.scrollY, win.innerWidth, win.innerHeight];
    overlay.replaceChildren(...rects.filter(rect => overlap(rect, visible)).map(rect => {
      const item = document.createElement("span");
      item.style.left = (rect[0] - win.scrollX) * xScale + "px";
      item.style.top = (rect[1] - win.scrollY) * yScale + "px";
      item.style.width = rect[2] * xScale + "px";
      item.style.height = rect[3] * yScale + "px";
      return item;
    }));
  }
  function resolve(anchor) {
    if (!hasFrame() || !anchor || !Array.isArray(anchor.parts) || !anchor.parts.length ||
        !["element", "area"].includes(anchor.kind) || !Array.isArray(anchor.rect) || anchor.rect.length !== 4 ||
        !anchor.rect.every(Number.isFinite) || !Number.isFinite(anchor.width)) return;
    const wanted = anchor.parts.map(item => indexed[item.index]);
    if (wanted.some((entry, i) => !entry || entry.text !== anchor.parts[i].text || !textBoxes(entry, doc, win, false).length)) return;
    if (new Set(wanted).size !== wanted.length) return;
    return wanted;
  }
  function paintSelection() {
    const anchor = selection?.htmlAnchor;
    const wanted = resolve(anchor);
    if (!wanted) {
      if (selection) status.textContent = "原位置已失效，请重新圈选。";
      selection = selectedElement = undefined;
      draw([]);
      return;
    }
    if (anchor.kind === "element") {
      const candidate = selectedElement || elementAt(wanted[0].node.parentElement);
      if (candidate && partsMatch(visibleParts(candidate), wanted)) {
        draw([box(candidate.getBoundingClientRect(), win)]);
        return;
      }
    }
    const widthMatches = Math.abs(anchor.width - win.innerWidth) < 2;
    const stillCovered = anchor.kind === "area" && widthMatches &&
      partsMatch(indexed.filter(entry => partRects(entry).some(rect => overlap(rect, anchor.rect))), wanted);
    draw(stillCovered ? [anchor.rect] : wanted.flatMap(partRects));
    if (!stillCovered) status.textContent = "布局已变化，已标出原批注文字。";
  }
  function schedule() {
    if (raf || signal.aborted) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!hasFrame()) return;
      if (selection) paintSelection();
      else if (!pointer) { hovered = undefined; draw([]); }
    });
  }
  function clear() {
    pointer = hovered = selection = selectedElement = undefined;
    draw([]);
  }
  function setMode(on) {
    clear();
    mode = on && available();
    syncToggle();
    status.textContent = mode ? guide : idle;
  }
  function point(event) {
    return { x: event.clientX + win.scrollX, y: event.clientY + win.scrollY };
  }
  function choose(kind, rect, parts, element) {
    const picked = parts.map(part);
    const quote = picked.map(item => item.text).join("\n");
    if (!quote) { draw([]); status.textContent = "框内没有可批注文字，请重新圈选。"; return; }
    if (picked.length > maxParts || quote.length > maxText) {
      draw([]); status.textContent = "选区过大，请缩小到需要批注的内容。"; return;
    }
    selection = { start: 0, end: quote.length, quote, htmlAnchor: { kind, rect, width: win.innerWidth, parts: picked } };
    selectedElement = element;
    mode = false;
    syncToggle();
    status.textContent = "已圈选，可在文档批注中添加意见。";
    paintSelection();
    if (onChoose(selection) === false) status.textContent = "当前稿次无法添加意见，请核对后重试。";
  }
  function preventNavigation(event) {
    if (mode || event.target.closest?.("a,area") || event.type === "submit" || event.type === "dragstart")
      event.preventDefault();
  }
  function escape(event) {
    if (event.key !== "Escape" || !mode) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    setMode(false);
    toggle.focus({ preventScroll: true });
  }
  function pointerDown(event) {
    if (!mode || event.button !== 0 || !available()) return;
    event.preventDefault();
    pointer = { id: event.pointerId, from: point(event), element: elementAt(event.target) };
    event.target.setPointerCapture?.(event.pointerId);
  }
  function pointerMove(event) {
    if (!mode || !available()) return;
    if (pointer?.id === event.pointerId) {
      draw([dragRect(pointer.from, point(event))]);
      return;
    }
    const element = elementAt(event.target);
    if (hovered === element) return;
    hovered = element;
    draw(element ? [box(element.getBoundingClientRect(), win)] : []);
  }
  function pointerUp(event) {
    if (!pointer || pointer.id !== event.pointerId || !available()) return;
    event.preventDefault();
    const { from, element } = pointer;
    pointer = undefined;
    const rect = dragRect(from, point(event));
    if (rect[2] < 6 && rect[3] < 6) {
      if (element) choose("element", box(element.getBoundingClientRect(), win), visibleParts(element), element);
      else status.textContent = "请选择有文字的元素。";
      return;
    }
    const view = [win.scrollX, win.scrollY, win.innerWidth, win.innerHeight];
    const clipped = overlap(rect, view);
    if (clipped) choose("area", clipped, indexed.filter(entry => partRects(entry).some(bounds => overlap(bounds, clipped))));
  }
  const resize = new ResizeObserver(schedule);
  signal.addEventListener("abort", () => {
    cancelAnimationFrame(raf);
    resize.disconnect();
    toggle.hidden = true;
    toggle.removeAttribute("aria-pressed");
    shell.remove();
  }, { once: true });
  toggle.addEventListener("click", () => setMode(!mode), opts);
  preview.closest("#readerDock")?.addEventListener("keydown", escape, capture);
  frame.addEventListener("load", () => {
    let next;
    try { next = frame.contentDocument; } catch { /* An unexpected navigation cannot be inspected. */ }
    if (next?.URL === "about:blank" && !doc) return;
    let filled = false;
    try {
      if (currentTarget() && !doc && next?.URL === frameUrl.href && next.body &&
          !next.body.childElementCount && !next.body.textContent.trim())
        filled = fillFrame(next, source);
    } catch { /* Keep the untrusted markup out of the parent and fall back to plain text. */ }
    if (!filled) {
      shell.remove();
      toggle.hidden = true;
      return onFailure();
    }
    doc = next;
    win = frame.contentWindow;
    indexed = entries(doc);
    const omitted = doc.querySelectorAll("[data-daily-image-omitted]").length;
    if (omitted) idle = "静态预览 · " + omitted + " 张图片未加载，仅显示文件包内可用的图片。";
    status.textContent = idle;
    syncToggle();
    for (const type of ["click", "auxclick", "submit", "dragstart"]) doc.addEventListener(type, preventNavigation, capture);
    doc.addEventListener("keydown", escape, capture);
    doc.addEventListener("pointerdown", pointerDown, capture);
    doc.addEventListener("pointermove", pointerMove, capture);
    doc.addEventListener("pointerup", pointerUp, capture);
    doc.addEventListener("pointercancel", () => { pointer = undefined; draw([]); }, capture);
    doc.addEventListener("scroll", schedule, capture);
    doc.addEventListener("load", schedule, capture);
    win.addEventListener("resize", schedule, opts);
    resize.observe(viewport);
    resize.observe(frame);
    resize.observe(doc.body);
  }, opts);
  frame.src = frameUrl.href;
  preview.replaceChildren(shell);
  syncToggle();

  return {
    refresh: schedule,
    selected() { return available() && selection && resolve(selection.htmlAnchor) ? selection : undefined; },
    locate(row) {
      const target = currentTarget();
      const anchor = row?.htmlAnchor, stored = row?.target;
      if (!target || !stored || ["docId", "fileIndex", "revision", "path"].some(key => stored[key] !== target[key]) ||
          !resolve(anchor) || (row.quote && anchor.parts.map(item => item.text).join("\n") !== row.quote)) {
        setMode(false);
        status.textContent = "原位置已失效，请回到对应稿次重新定位。";
        return false;
      }
      setMode(false);
      selection = { start: 0, end: (row.quote || anchor.parts.map(item => item.text).join("\n")).length,
        quote: row.quote || anchor.parts.map(item => item.text).join("\n"), htmlAnchor: anchor };
      indexed[anchor.parts[0].index].node.parentElement.scrollIntoView({ block: "center", inline: "nearest" });
      status.textContent = "已定位到原批注。";
      paintSelection();
      return true;
    },
  };
}
