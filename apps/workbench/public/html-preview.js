import { documentTarget } from "./document-target.js";

const htmlNamespace = "http://www.w3.org/1999/xhtml";
const svgNamespace = "http://www.w3.org/2000/svg";
const textExcluded = new Set(["style", "script", "template", "noscript"]);
const safeHtml = new Set(("a abbr address article aside b bdi bdo blockquote br caption cite code col colgroup dd del details " +
  "dfn div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hgroup hr i img ins kbd li main mark menu nav ol " +
  "p picture pre q rp rt ruby s samp section small span strong sub summary sup table tbody td tfoot th thead time title tr u ul var wbr").split(" "));
const safeSvg = new Set(("svg g defs path rect circle ellipse line polyline polygon text tspan textPath linearGradient " +
  "radialGradient stop clipPath mask pattern marker symbol use image title desc").split(" "));
const structural = new Map([["form", "div"], ["button", "span"], ["fieldset", "div"], ["legend", "span"], ["label", "span"]]);
const suppressed = new Set(("iframe frame frameset fencedframe portal object embed applet audio video source track canvas " +
  "input select option optgroup textarea datalist dialog slot xmp plaintext noembed noframes").split(" "));
const sharedAttrs = new Set("id class style title lang dir hidden role translate align bgcolor width height".split(" "));
const layoutAttrs = new Set(("alt colspan rowspan headers scope abbr span start reversed value open datetime border " +
  "cellpadding cellspacing valign nowrap size color").split(" "));
const svgAttrs = new Set(("viewBox preserveAspectRatio x y x1 y1 x2 y2 cx cy r rx ry d points transform fill fill-rule " +
  "fill-opacity stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-dasharray stroke-dashoffset opacity " +
  "vector-effect text-anchor dominant-baseline font-size font-family font-weight dx dy rotate textLength lengthAdjust " +
  "gradientUnits gradientTransform spreadMethod offset stop-color stop-opacity clip-path clip-rule clipPathUnits mask " +
  "maskUnits maskContentUnits patternUnits patternContentUnits patternTransform marker-start marker-mid marker-end " +
  "markerWidth markerHeight refX refY orient markerUnits startOffset method spacing").split(" "));
const safeSvgReference = new Set(["use", "textPath", "linearGradient", "radialGradient", "pattern"]);
const safeLocalId = /^#[\p{L}\p{N}_.:-]+$/u;
const htmlFile = /\.html?$/i;
const maxSource = 600_000;
const maxEmbedded = 3_000_000;
const policy = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; " +
  "base-uri 'none'; form-action 'none'; object-src 'none'";

const raster = {
  png: ["image/png", data => data.startsWith("\x89PNG\r\n\x1a\n")],
  jpg: ["image/jpeg", data => data.startsWith("\xff\xd8\xff")],
  jpeg: ["image/jpeg", data => data.startsWith("\xff\xd8\xff")],
  gif: ["image/gif", data => /^GIF8[79]a/.test(data)],
  webp: ["image/webp", data => data.startsWith("RIFF") && data.slice(8, 12) === "WEBP"],
};

function pathParts(path) {
  if (typeof path !== "string" || !path || /[\\:?#\x00-\x1f\x7f]/.test(path)) return null;
  const parts = path.normalize("NFC").split("/");
  return parts.every(part => part && !part.startsWith(".") && !/[. ]$/.test(part)) ? parts : null;
}

function resolveLocal(base, reference) {
  if (!base) return null;
  const pathname = reference.trim().split(/[?#]/, 1)[0];
  if (!pathname || pathname.startsWith("/") || /[\\:\x00-\x1f\x7f]/.test(pathname)) return null;
  const parts = base.slice(0, -1);
  for (const encoded of pathname.split("/")) {
    let part;
    try { part = decodeURIComponent(encoded).normalize("NFC"); }
    catch { return null; }
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else {
      if (!pathParts(part) || part.includes("/")) return null;
      parts.push(part);
    }
  }
  return parts.length ? parts : null;
}

function packageFiles(files) {
  const entries = new Map(), names = new Map();
  for (const file of files || []) {
    const parts = pathParts(file?.path);
    if (!parts || typeof file.text !== "string") continue;
    const path = parts.join("/");
    const key = path.toLowerCase();
    if (names.has(key)) entries.delete(names.get(key));
    else entries.set(path, file.text);
    names.set(key, path);
  }
  return entries;
}

function rasterSource(path, text) {
  const name = path.split(".").at(-1).toLowerCase();
  const type = Object.hasOwn(raster, name) && raster[name];
  if (!type || typeof text !== "string" || text.length > maxEmbedded) return "";
  const [mime, hasHeader] = type;
  const prefix = "data:" + mime + ";base64,";
  const raw = (text.startsWith(prefix) ? text.slice(prefix.length) : text).replace(/\s/g, "");
  if (!/^[a-z0-9+/]+={0,2}$/i.test(raw)) return "";
  try {
    const bytes = atob(raw);
    return hasHeader(bytes) ? prefix + btoa(bytes) : "";
  } catch { return ""; }
}

const cssToken = /\/\*[\s\S]*?(?:\*\/|$)|"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'|(?:[\w\u0080-\uffff-]|\\(?:[\da-f]{1,6}[ \n\r\t\f]?|[\s\S]))+|[\s\S]/gi;
const cssName = value => value.replace(/\\([\da-f]{1,6})(?:\r\n|[ \n\r\t\f])?|\\(\r\n|[\s\S])/gi, (_, hex, plain) => {
  if (!hex) return /[\r\n\f]/.test(plain) ? "" : plain;
  const point = parseInt(hex, 16);
  return point && point <= 0x10ffff ? String.fromCodePoint(point) : "\ufffd";
});
const quoted = token => /^["']/.test(token || "");
const cssValue = token => cssName(quoted(token) ? token.slice(1, -1) : token);
const ignored = token => /^\s|^\/\*/.test(token || "");
const imageFunctions = new Set(["image", "image-set", "-webkit-image-set"]);

function sanitizeCss(source, base, loadImage, loadStyle, visited = new Set()) {
  const tokens = source.match(cssToken) || [], functions = [], result = [];
  const skip = start => {
    while (ignored(tokens[start])) start++;
    return start;
  };
  function location(start) {
    const token = tokens[start];
    if (quoted(token)) return { reference: cssValue(token), end: start + 1 };
    const begin = skip(start + 1);
    if (cssName(token || "").toLowerCase() !== "url" || tokens[begin] !== "(")
      return { end: start + 1 };
    let end = begin + 1;
    while (end < tokens.length && tokens[end] !== ")" && tokens[end] !== ";") end++;
    const value = tokens.slice(begin + 1, end).filter(token => !token.startsWith("/*")).join("").trim();
    if (tokens[end] !== ")") return { end };
    return { reference: cssValue(value), end: end + 1 };
  }
  for (let index = 0; index < tokens.length;) {
    const token = tokens[index], name = cssName(token).toLowerCase();
    if (token === "@" && cssName(tokens[index + 1] || "").toLowerCase() === "import") {
      const rule = location(skip(index + 2));
      let end = rule.end;
      while (end < tokens.length && ![";", "{", "}"].includes(tokens[end])) end++;
      const condition = tokens.slice(rule.end, end).join("").trim();
      const style = rule.reference && tokens[end] === ";" && !/^(?:layer|supports)\b/i.test(condition)
        ? loadStyle(base, rule.reference, visited) : "";
      if (style) result.push(condition ? "@media " + condition + "{" + style + "}" : style);
      index = end + Number(tokens[end] === ";");
    } else if (name === "url" && tokens[skip(index + 1)] === "(") {
      const { reference, end } = location(index);
      const image = reference && (safeLocalId.test(reference) ? reference : loadImage(base, reference));
      result.push(image ? 'url("' + image + '")' : "none");
      index = end;
    } else if (quoted(token) && imageFunctions.has(functions.at(-1))) {
      const image = loadImage(base, cssValue(token));
      result.push(image ? 'url("' + image + '")' : 'url("data:,")');
      index++;
    } else if (quoted(token) && /^(?:data|blob|file):.+/is.test(cssValue(token).trim())) {
      // Prevent an authored string from becoming an image URL through a custom property.
      result.push('""');
      index++;
    } else {
      if (token === "(") functions.push(cssName(tokens[index - 1] || "").toLowerCase());
      if (token === ")") functions.pop();
      result.push(token);
      index++;
    }
  }
  // Style raw text is serialized into srcdoc. A CSS string cannot end the HTML element.
  return result.join("").replace(/<\/style/gi, "\\3c /style");
}

function allowedAttribute(name, isSvg) {
  return sharedAttrs.has(name) || layoutAttrs.has(name) || (isSvg && svgAttrs.has(name)) ||
    /^aria-[\w-]+$/.test(name) || /^data-(?!daily-)[\w-]+$/.test(name);
}

function copySafeAttributes(from, to) {
  const isSvg = to.namespaceURI === svgNamespace;
  for (const { name, value } of from.attributes)
    if (allowedAttribute(name, isSvg)) to.setAttribute(name, value);
}

function copyRootAttributes(root, source, owner) {
  // The HTML fragment parser keeps head/body attributes but discards the outer html tag.
  let start = source.trimStart();
  while (/^<!--|^<!doctype\b/i.test(start)) {
    const comment = start.startsWith("<!--"), end = start.indexOf(comment ? "-->" : ">");
    if (end < 0) return;
    start = start.slice(end + (comment ? 3 : 1)).trimStart();
  }
  const match = /^<html(?=[\s>])((?:[^>"']|"[^"]*"|'[^']*')*)>/i.exec(start);
  if (!match) return;
  const attributes = owner.createElement("template");
  attributes.innerHTML = "<span" + match[1] + "></span>";
  if (attributes.content.firstElementChild) copySafeAttributes(attributes.content.firstElementChild, root);
}

function safeHead(owner) {
  const charset = owner.createElement("meta");
  charset.setAttribute("charset", "utf-8");
  const csp = owner.createElement("meta");
  csp.httpEquiv = "Content-Security-Policy";
  csp.content = policy;
  const viewport = owner.createElement("meta");
  viewport.name = "viewport";
  viewport.content = "width=device-width, initial-scale=1";
  return [charset, csp, viewport];
}

/** Read only the authorized, already-loaded document revision. Mount with sandbox="allow-same-origin". */
export function htmlPreviewSource(doc, fileIndex) {
  const target = !doc?.deletedAt && documentTarget(doc, fileIndex);
  // Parse in the template owner's inert document, outside any browsing context.
  const owner = document.createElement("template").content.ownerDocument;
  const root = owner.createElement("html");
  const plainFallback = () => {
    const plain = owner.createElement("html"), head = owner.createElement("head"), body = owner.createElement("body");
    head.append(...safeHead(owner));
    if (typeof target?.text === "string") {
      const pre = owner.createElement("pre");
      pre.style.whiteSpace = "pre-wrap";
      pre.textContent = target.text.slice(0, maxSource);
      body.append(pre);
    }
    plain.setAttribute("data-daily-html-unavailable", "");
    plain.append(head, body);
    return "<!doctype html>" + plain.outerHTML;
  };
  if (!target || !htmlFile.test(target.path) || typeof target.text !== "string" || target.text.length > maxSource)
    return plainFallback();

  const files = packageFiles(doc.files);
  const base = pathParts(target.path);
  let remaining = maxEmbedded;
  const consume = text => {
    if (text.length > remaining) return "";
    remaining -= text.length;
    return text;
  };
  function loadImage(from, reference) {
    const resolved = resolveLocal(from, reference);
    if (!resolved) return "";
    const path = resolved.join("/");
    return consume(rasterSource(path, files.get(path)));
  }
  function loadStyle(from, reference, visited = new Set()) {
    const resolved = resolveLocal(from, reference);
    const path = resolved?.join("/");
    const source = files.get(path);
    if (!/\.css$/i.test(path || "") || !source || source.length > maxSource ||
        visited.has(path) || visited.size >= 6 || !consume(source)) return "";
    return sanitizeCss(source, resolved, loadImage, loadStyle, new Set([...visited, path]));
  }
  const css = source => sanitizeCss(source, base, loadImage, loadStyle);
  function cleanAttrs(node) {
    const tag = node.localName, isSvg = node.namespaceURI === svgNamespace;
    const source = node.getAttribute(isSvg ? "href" : "src") || node.getAttribute("xlink:href");
    for (const { name, value } of [...node.attributes]) {
      if (name === "style") node.setAttribute(name, css(value));
      else if (isSvg && svgAttrs.has(name) && /^(?:fill|stroke|clip-path|mask|marker-)/.test(name))
        node.setAttribute(name, css(value));
      else if (!allowedAttribute(name, isSvg)) node.removeAttribute(name);
    }
    if (source && (tag === "img" || tag === "image")) {
      const image = loadImage(base, source);
      if (image) node.setAttribute(isSvg ? "href" : "src", image);
      else if (!isSvg) {
        // Preserve layout hooks and accessible alternatives without adding a
        // text node. Extra text would shift the source offsets for comments.
        const replacement = owner.createElement("span");
        for (const attr of ["id", "class", "style", "lang", "dir", "hidden"])
          if (node.hasAttribute(attr)) replacement.setAttribute(attr, node.getAttribute(attr));
        const alt = node.getAttribute("alt") || node.getAttribute("aria-label");
        replacement.setAttribute("data-daily-image-omitted", "");
        if (alt) {
          replacement.setAttribute("role", "img");
          replacement.setAttribute("aria-label", alt);
        } else replacement.setAttribute("aria-hidden", "true");
        node.replaceWith(replacement);
      }
    } else if (source && isSvg && safeSvgReference.has(tag) && safeLocalId.test(source)) {
      node.setAttribute("href", source);
    }
  }
  function marker() { return owner.createComment("preview"); }
  function suppress(node) {
    const svg = node.parentElement?.namespaceURI === svgNamespace;
    const placeholder = svg ? owner.createElementNS(svgNamespace, "g") : owner.createElement("span");
    placeholder.setAttribute("hidden", "");
    placeholder.setAttribute("style", "display:none!important");
    placeholder.setAttribute("aria-hidden", "true");
    placeholder.setAttribute("data-daily-html-suppressed", "");
    const walker = owner.createTreeWalker(node, 4); // NodeFilter.SHOW_TEXT
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      if (!text.parentElement?.closest("style,script,template,noscript"))
        placeholder.append(owner.createTextNode(text.nodeValue), marker());
    }
    node.replaceWith(placeholder.childNodes.length ? placeholder : marker());
  }
  function clean(node) {
    if (node.nodeType !== 1) return;
    const { localName: tag, namespaceURI } = node;
    if (tag === "style") {
      // Keep SVG style text in its own namespace. The HTML serializer must escape
      // foreign text before srcdoc parses it again.
      const style = owner.createElementNS(namespaceURI, "style");
      style.textContent = css(node.textContent);
      if (node.hasAttribute("media")) style.setAttribute("media", node.getAttribute("media"));
      node.replaceWith(style);
    } else if (tag === "link") {
      const relation = (node.getAttribute("rel") || "").toLowerCase().split(/\s+/);
      const href = node.getAttribute("href");
      const content = href && !node.hasAttribute("disabled") && relation.length === 1 && relation[0] === "stylesheet" && loadStyle(base, href);
      if (content) {
        const style = owner.createElement("style");
        style.textContent = content;
        if (node.hasAttribute("media")) style.media = node.getAttribute("media");
        node.replaceWith(style);
      } else node.replaceWith(marker());
    } else if (textExcluded.has(tag) || ["meta", "base"].includes(tag)) {
      node.replaceWith(marker());
    } else if (suppressed.has(tag) || (namespaceURI !== htmlNamespace && namespaceURI !== svgNamespace) ||
               (namespaceURI === svgNamespace && !safeSvg.has(tag) && tag !== "a")) {
      suppress(node);
    } else {
      if (namespaceURI === svgNamespace ? tag === "a" : !safeHtml.has(tag)) {
        const replacement = namespaceURI === svgNamespace ? owner.createElementNS(svgNamespace, "g") :
          owner.createElement(structural.get(tag) || "span");
        copySafeAttributes(node, replacement);
        while (node.firstChild) replacement.append(node.firstChild);
        node.replaceWith(replacement);
        node = replacement;
      }
      cleanAttrs(node);
      for (const child of [...node.childNodes]) clean(child);
    }
  }

  root.innerHTML = target.text;
  copyRootAttributes(root, target.text, owner);
  const head = root.querySelector("head"), body = root.querySelector("body");
  if (!head || !body) return plainFallback();
  for (const node of [root, head, body]) cleanAttrs(node);
  for (const child of [...head.childNodes, ...body.childNodes]) clean(child);
  head.prepend(...safeHead(owner));
  return "<!doctype html>" + root.outerHTML;
}
