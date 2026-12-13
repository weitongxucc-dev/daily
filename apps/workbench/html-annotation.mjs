// Use the HTML parser's source positions. Other nodes and bundle files are never serialized.
import { parse, parseFragment } from "parse5";

export const isHtmlAnnotationPath = path => /\.html?$/i.test(path || "");
const excluded = new Set(["script", "style", "template", "noscript"]);
const blocked = new Set(["iframe", "object", "select", "option", "textarea", "title", "xmp", "plaintext"]);
const htmlNamespace = "http://www.w3.org/1999/xhtml";
const invalidAnchor = "HTML 批注锚点已变化，请重新圈选";
const escapeText = value => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
function requireMatch(condition, message = invalidAnchor) {
  if (!condition) throw Error(message);
}

function nodesOf(source) {
  const parsed = parse(source, { sourceCodeLocationInfo: true });
  const body = parsed.childNodes.find(node => node.tagName === "html")?.childNodes.find(node => node.tagName === "body");
  const nodes = [];
  const stack = body ? [{ node: body, hidden: false }] : [];
  while (stack.length) {
    const { node, hidden } = stack.pop();
    if (excluded.has(node.tagName)) continue;
    if (node.nodeName === "#text") {
      if (node.value.trim()) nodes.push({ node, hidden });
      continue;
    }
    const inactive = hidden || blocked.has(node.tagName) || (node.namespaceURI && node.namespaceURI !== htmlNamespace) ||
      node.attrs?.some(({ name, value }) => name === "hidden" || name === "inert" ||
        (name === "style" && /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(value)));
    for (let i = (node.childNodes?.length || 0) - 1; i >= 0; --i) stack.push({ node: node.childNodes[i], hidden: inactive });
  }
  return nodes;
}

function sourceNode(source, nodes, part) {
  const found = nodes[part.index];
  requireMatch(found && !found.hidden && found.node.value.trim() === part.text);
  const { node } = found;
  const loc = node.sourceCodeLocation;
  requireMatch(loc && Number.isSafeInteger(loc.startOffset) && loc.endOffset > loc.startOffset &&
    loc.endOffset <= source.length);
  const raw = source.slice(loc.startOffset, loc.endOffset);
  if (raw !== node.value) {
    // Foster parenting can merge text across tags. Such a node has no contiguous
    // source representation and cannot safely be replaced by one text patch.
    const fragment = parseFragment(raw);
    requireMatch(fragment.childNodes.length === 1 && fragment.childNodes[0].nodeName === "#text" &&
      fragment.childNodes[0].value === node.value);
  }
  return { raw, value: node.value, offset: loc.startOffset, leading: node.value.length - node.value.trimStart().length };
}

export function verifyHtmlAnchor(source, anchor, quote, nodes = nodesOf(source)) {
  const { kind, rect, width, parts } = anchor || {};
  requireMatch(["area", "element"].includes(kind) && Array.isArray(rect) && rect.length === 4 &&
    rect.every(value => Number.isFinite(value) && Math.abs(value) <= 1e7) && rect[2] > 0 && rect[3] > 0 &&
    Number.isFinite(width) && width > 0 && width <= 1e5 &&
    Array.isArray(parts) && parts.length > 0 && parts.length <= 1000 &&
    typeof quote === "string" && quote.length > 0 && quote.length <= 20000);
  let last = -1;
  const canonical = parts.map(part => {
    requireMatch(Number.isSafeInteger(part?.index) && part.index > last && typeof part.text === "string" &&
      Boolean(part.text) && part.text === part.text.trim());
    last = part.index;
    sourceNode(source, nodes, part);
    return { index: part.index, text: part.text };
  });
  requireMatch(canonical.map(part => part.text).join("\n") === quote);
  return { kind, rect: [...rect], width, parts: canonical };
}

export function locateHtmlFeedback(parts, before, nodeIndex) {
  requireMatch(nodeIndex === undefined || Number.isSafeInteger(nodeIndex), "助手建议的 HTML 节点无效");
  const hits = parts.filter(part => (nodeIndex === undefined || nodeIndex === part.index) && part.text.includes(before));
  requireMatch(hits.length === 1 && hits[0].text.indexOf(before) === hits[0].text.lastIndexOf(before),
    "助手建议无法唯一定位到单个获准文字节点");
  return { nodeIndex: hits[0].index, start: hits[0].text.indexOf(before) };
}

export function applyHtmlFeedback(source, accepted) {
  const nodes = nodesOf(source);
  const patches = new Map();
  for (const { row, changes } of accepted) {
    const { parts } = verifyHtmlAnchor(source, row.htmlAnchor, row.quote, nodes);
    for (const change of changes) {
      const part = parts.find(part => part.index === change.nodeIndex);
      requireMatch(part && Number.isSafeInteger(change.start) && change.start >= 0 && typeof change.before === "string" &&
        typeof change.after === "string" && part.text.slice(change.start, change.start + change.before.length) === change.before);
      if (!patches.has(part.index)) patches.set(part.index, { ...sourceNode(source, nodes, part), changes: [] });
      patches.get(part.index).changes.push(change);
    }
  }
  let result = source, endOfPreviousNode = source.length;
  for (const patch of [...patches.values()].sort((a, b) => b.offset - a.offset)) {
    const { raw, value, offset, leading, changes } = patch;
    const endOfNode = offset + raw.length;
    requireMatch(endOfNode <= endOfPreviousNode, "HTML 修改的源码范围有重叠");
    // The original spelling of untouched source remains byte-for-byte identical
    // for plain nodes. Entities and CRLF may require re-encoding this node only.
    const plain = raw === value && !/[<&]/.test(raw);
    let revised = value, end = value.length;
    for (const change of changes.sort((a, b) => b.start - a.start)) {
      const start = leading + change.start, finish = start + change.before.length;
      requireMatch(finish <= end, "已接受的 HTML 修改有重叠，请重新取舍");
      revised = revised.slice(0, start) + (plain ? escapeText(change.after) : change.after) + revised.slice(finish);
      end = start;
    }
    result = result.slice(0, offset) + (plain ? revised : escapeText(revised)) + result.slice(endOfNode);
    endOfPreviousNode = offset;
  }
  return result;
}
