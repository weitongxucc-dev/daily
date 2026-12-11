import defaults from "./local-defaults.cjs";
import http from "node:http";
import { checkoutGate } from "./checkout.mjs";
import { readPublication, servePublication } from "./publications.mjs";

export function publicSource(space, version) {
  const doc = space.docs.find((d) => d.id === version?.doc);
  if (!doc || doc.privateOwner || doc.blob) return false;
  const task = doc.task && space.tasks.find((t) => t.id === doc.task);
  if (doc.task && (!task || task.privateOwner)) return false;
  const channel = task?.channel || doc.channel;
  if (!channel) return true;
  const room = space.channels.find((c) => c.id === channel);
  return Boolean(
    room &&
    !room.assistantId &&
    !room.privateOwner &&
    !room.private &&
    !room.participantIds,
  );
}
export function allowSiteVersion(space, id, params) {
  const idx = space.publications?.findIndex((p) => p.id === id) ?? -1;
  const pub = idx >= 0 ? readPublication(space.publications[idx]) : null;
  if (
    !pub ||
    pub.revision !== params.expectedRevision ||
    typeof params.enabled !== "boolean"
  )
    throw Error("发布已更新，请重新核对当前版本");
  const v = pub.versions?.find((v) => v.number === pub.current);
  if (
    params.enabled &&
    (pub.clientDelivery || pub.privateOwner || !pub.active || !publicSource(space, v))
  )
    throw Error("只能开放已上线的空间公共资料");
  if (
    params.enabled &&
    params.price &&
    !/^price_[A-Za-z0-9]{1,100}$/.test(params.price)
  )
    throw Error("Stripe Price ID 无效");
  if (params.enabled && pub.clientLinks?.some((r) => r.version === pub.current && !r.revokedAt && Date.parse(r.expiresAt) > Date.now()))
    throw Error("此稿仍有指定收件人的有效链接，请先撤回。");
  pub.sitePrice = params.enabled ? params.price || null : null;
  pub.publicVersion = params.enabled ? pub.current : null;
  pub.revision++;
  pub.events.push({
    kind: params.enabled ? "share" : "unshare",
    version: pub.current,
    at: new Date().toISOString(),
  });
  space.publications[idx] = pub;
  return pub.id;
}
// Dedicated read-only origin. The editor, device pairing and host commands
// are never registered on this HTTP server.
export function siteListener(getSpaces, env = process.env) {
  const sitePort = defaults.readEnv("SITE_PORT", env);
  if (!sitePort) return null;
  const port = Number(sitePort);
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw Error("静态发布端口无效");
  const siteOrigin = defaults.readEnv("SITE_ORIGIN", env);
  const origin = siteOrigin && new URL(siteOrigin);
  if (
    origin &&
    (origin.protocol !== "https:" ||
      origin.username ||
      origin.password ||
      origin.pathname !== "/" ||
      origin.search ||
      origin.hash)
  )
    throw Error("公开站点地址需要独立 HTTPS 域名");
  const gate = checkoutGate(origin?.origin, defaults.readEnv("STRIPE_SECRET", env));
  const server = http.createServer(async (req, res) => {
    try {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      const path = req.url.split("?")[0],
        match = /^\/p\/([a-zA-Z0-9-]+)(?:\/|$)/.exec(path);
      if (match)
        for (const space of getSpaces()) {
          const entry = space.publications?.find((p) => p.id === match[1]);
          if (!entry) continue;
          const p = readPublication(entry);
          if (
            !p.privateOwner &&
            p.active &&
            p.publicVersion === p.current &&
            publicSource(
              space,
              p.versions.find((v) => v.number === p.current),
            )
          ) {
            if (await gate.check(req, res, p, path)) return;
            if (!["GET", "HEAD"].includes(req.method)) {
              res.writeHead(405, { Allow: "GET, HEAD" });
              return res.end();
            }
            // A delayed payment check must not outlive a revocation or rollback.
            const latest = getSpaces().find((s) => s.id === space.id);
            const now = latest?.publications?.find((row) => row.id === p.id);
            if (
              !now?.active ||
              now.privateOwner ||
              now.revision !== p.revision ||
              now.publicVersion !== p.current ||
              !publicSource(
                latest,
                now.versions.find((v) => v.number === p.current),
              )
            )
              break;
            return servePublication(path, [{ publications: [p] }], res);
          }
          break;
        }
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("未开放此地址");
    } catch {
      if (!res.headersSent) res.writeHead(503);
      res.end("站点暂时不可用");
    }
  });
  server.on("error", (e) => console.error("静态发布入口未启动：" + e.message));
  server.listen(port, "127.0.0.1");
  return {
    server,
    checkout: gate.available,
    get origin() {
      const address = server.address();
      return address
        ? origin?.origin || "http://127.0.0.1:" + address.port
        : null;
    },
  };
}
