import { randomUUID } from "node:crypto";

function requireValue(test, message) {
  if (!test) throw new Error(message);
}
function pickDoc(space, id) {
  const doc = space.docs.find((d) => d.id === id);
  requireValue(doc && !doc.blob, "请选择当前空间中的文本资料或静态站点交付。");
  return doc;
}
function snapshot(doc, number, at) {
  return {
    number,
    doc: doc.id,
    sourceRevision: doc.version || doc.revision || 1,
    title: doc.title,
    body: doc.body,
    files: structuredClone(doc.files || []),
    created: at,
  };
}
export function readPublication(pub) {
  if (Array.isArray(pub.versions)) return pub;
  const first = {
    number: 1,
    doc: pub.doc,
    title: pub.title,
    body: pub.body,
    files: pub.files || [],
    created: pub.created,
  };
  return {
    id: pub.id,
    title: pub.title,
    created: pub.created,
    current: 1,
    active: true,
    revision: 1,
    versions: [first],
    events: [{ kind: "live", version: 1, at: pub.created }],
  };
}

export function publicationSummary(pub, includeClients = false) {
  const p = readPublication(pub);
  return {
    ...p,
    clientLinks: includeClients ? p.clientLinks : undefined,
    versions: p.versions.map(({ number, doc, title, created, files, sourceRevision }) => ({
      sourceRevision,
      number,
      doc,
      title,
      created,
      kind: files?.some((f) => f.path === "index.html") ? "site" : "text",
    })),
  };
}

export function createPublication(doc, title, { version = 1, clientDelivery = false } = {}) {
  const name = String(title || doc.title).trim();
  requireValue(name.length > 0 && name.length <= 160, "发布名称需要 1–160 个字。");
  const at = new Date().toISOString();
  return {
    id: randomUUID(),
    title: name,
    created: at,
    current: version,
    active: true,
    revision: 1,
    ...(clientDelivery ? { clientDelivery } : {}),
    versions: [snapshot(doc, version, at)],
    events: [{ kind: "live", version, at }],
  };
}

export function managePublication(space, op, params) {
  const pubs = (space.publications ??= []);
  if (op === "publish.create") {
    const pub = createPublication(pickDoc(space, params.id), params.title);
    pubs.push(pub);
    return pub.id;
  }
  const at = new Date().toISOString();
  const index = pubs.findIndex((p) => p.id === params.id);
  requireValue(index >= 0, "当前空间没有此发布。");
  const p = readPublication(pubs[index]);
  requireValue(
    params.expectedRevision === undefined ||
      params.expectedRevision === p.revision,
    "发布记录已变化，请刷新后重试。",
  );
  requireValue(!p.clientDelivery || op === "publish.revoke", "请从资料库交付所选定稿。");
  let kind, version;
  switch (op) {
    case "publish.stage":
    case "publish.update": {
      const d = pickDoc(space, params.doc);
      version = p.versions.at(-1).number + 1;
      p.versions.push(snapshot(d, version, at));
      kind = op === "publish.stage" ? "stage" : "live";
      if (kind === "live") {
        p.active = true;
        p.current = version;
      }
      break;
    }
    case "publish.promote":
    case "publish.rollback": {
      version = params.version;
      requireValue(
        Number.isSafeInteger(version) &&
          p.versions.some((v) => v.number === version),
        "此发布没有所选版本。",
      );
      if (op === "publish.rollback")
        requireValue(
          p.events.some((e) => e.kind === "live" && e.version === version),
          "待发布版本请使用上线操作。",
        );
      requireValue(!p.active || p.current !== version, "所选版本已经在线。");
      p.current = version;
      p.active = true;
      kind = op === "publish.rollback" ? "rollback" : "live";
      break;
    }
    case "publish.revoke":
      requireValue(p.active, "发布已撤回。");
      version = p.current;
      p.active = false;
      for (const link of p.clientLinks || []) link.revokedAt ??= at;
      kind = "revoke";
      break;
    default:
      throw new Error("未知发布操作。");
  }
  p.revision++;
  if(kind!=="stage")p.publicVersion=null;
  p.events.push({ kind, version, at });
  pubs[index] = p;
  return p.id;
}

export function servePublication(path, spaces, res) {
  const [, route, id, ...parts] = path.split("/");
  const source = spaces
    .flatMap((s) => s.publications || [])
    .find((p) => p.id === id);
  function missing() {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("此内容已撤回或不存在");
  }
  if (!source) return missing();
  const p = readPublication(source);
  const historical = route === "pv";
  const n = historical ? parts.shift() : String(p.current);
  const v = p.versions.find((v) => String(v.number) === n);
  if (p.clientDelivery || !p.active || !v) return missing();
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Content-Security-Policy",
    "sandbox; default-src 'none'; style-src 'self' 'unsafe-inline'; img-src data:; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
  );
  if (!v.files?.some((f) => f.path === "index.html")) {
    if (parts.join("/")) return missing();
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    return res.end(v.title + "\n\n" + v.body);
  }
  if (!parts.length) {
    res.writeHead(302, { location: path + "/" });
    return res.end();
  }
  let member;
  try {
    member = decodeURIComponent(parts.join("/")) || "index.html";
  } catch {
    return missing();
  }
  const asset = v.files.find((f) => f.path === member);
  if (!asset) return missing();
  const ext = member.slice(member.lastIndexOf(".") + 1).toLowerCase();
  const mime =
    ext === "html" ? "text/html" : ext === "css" ? "text/css" : "text/plain";
  res.writeHead(200, { "content-type": mime + "; charset=utf-8" });
  return res.end(asset.text);
}
