import defaults from "./local-defaults.cjs";
import https from "node:https";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { isIP } from "node:net";

export function pairedListener(localHandler, federation) {
  const address = defaults.readEnv("LAN_IP");
  if (!address) return null;
  if (!isIP(address) || address.includes(":") || address === "0.0.0.0")
    throw new Error("手机接入需指定本机的具体 IPv4 地址");
  const port = Number(defaults.readEnv("LAN_PORT") || 43822);
  const authority = address + ":" + port,
    origin = "https://" + authority;
  const sessions = new Map();
  const invitations = new Map();
  function drop(token) {
    const session = sessions.get(token);
    if (!session) return;
    session.revoked = true;
    sessions.delete(token);
    clearTimeout(session.timer);
    for (const res of session.streams) res.end();
  }
  const page =
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Daily 设备配对</title><main><h1>连接工作空间</h1><form method="post" action="/pair"><label>本机显示的配对码 <input name="code" required autocomplete="one-time-code" autofocus></label><button>连接</button></form></main></html>';
  const server = https.createServer(
    {
      cert: readFileSync(defaults.readEnv("TLS_CERT")),
      key: readFileSync(defaults.readEnv("TLS_KEY")),
    },
    async (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; form-action 'self'; frame-ancestors 'none'",
      );
      const deny = (n, m) => {
        res.writeHead(n, { "content-type": "text/plain; charset=utf-8" });
        res.end(m);
      };
      if (
        req.headers.host !== authority ||
        (req.headers.origin && req.headers.origin !== origin)
      )
        return deny(403, "来源无效");
      const path = new URL(req.url, origin).pathname;
      if (path === "/federation/v1" && federation && req.method === "POST" &&
        !req.headers.origin && req.headers["content-type"] === "application/json")
        return federation(req, res);
      if (path === "/pair" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(page);
      }
      if (path === "/pair" && req.method === "POST") {
        try {
          let input = "";
          for await (const chunk of req) {
            input += chunk;
            if (input.length > 800) return deny(413, "输入过长");
          }
          const value = Buffer.from(
            new URLSearchParams(input).get("code") || "",
          );
          let invitation;
          for (const [key, entry] of invitations) {
            if (Date.now() >= entry.expires) invitations.delete(key);
            else if (value.length === entry.code.length && timingSafeEqual(value, entry.code)) {
              invitation = entry.device;
              invitations.delete(key);
              break;
            }
          }
          if (!invitation) return deny(403, "配对码无效或已过期，请返回重试。");
          const token = randomBytes(32).toString("hex");
          const session = {
            ...invitation,
            id: randomUUID(),
            joined: new Date().toISOString(),
            expires: Date.now() + 24 * 3600000,
            streams: new Set(),
          };
          session.timer = setTimeout(() => drop(token), 24 * 3600000).unref();
          sessions.set(token, session);
          res.setHeader(
            "Set-Cookie",
            "__Host-miradesk=" +
              token +
              "; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=86400",
          );
          res.writeHead(303, { location: session.clientLink ? "/client-copy/" + session.clientLink : "/" });
          return res.end();
        } catch {
          return deny(400, "配对请求无效");
        }
      }
      if (path === "/api/pairing") return deny(403, "仅限本机生成配对码");
      const token = (req.headers.cookie || "")
        .split(";")
        .map((s) => s.trim())
        .find((s) => s.startsWith("__Host-miradesk="))
        ?.split("=")[1];
      const device = sessions.get(token);
      if (!device || device.expires <= Date.now()) {
        if (token) drop(token);
        if (req.method === "GET" && path === "/") {
          res.writeHead(303, { location: "/pair" });
          return res.end();
        }
        return deny(401, "请先在 /pair 配对");
      }
      if (path === "/api/events") {
        device.streams.add(res);
        res.once("close", () => device.streams.delete(res));
      }
      await localHandler(req, res, device);
    },
  );
  server.on("error", (err) => {
    console.error("手机监听失败：" + err.message);
  });
  server.listen(port, address);
  return {
    origin,
    issue({ space, member, label, clientLink }) {
      if (!server.listening) throw new Error("手机监听未就绪");
      for (const [key, entry] of invitations)
        if (entry.expires <= Date.now()) invitations.delete(key);
      const code = randomBytes(8).toString("hex"), expires = Date.now() + 180000;
      invitations.set(clientLink || "workspace", { code: Buffer.from(code), expires,
        device: { space, member, label, clientLink } });
      return { url: origin + "/pair", code, expires };
    },
    list(space) {
      return [...sessions.values()]
        .filter((d) => d.space === space)
        .map(({ id, label, member, joined, expires }) => ({
          id,
          label,
          member,
          joined,
          expires,
        }));
    },
    revoke(space, id) {
      for (const [token, d] of sessions)
        if (d.space === space && d.id === id) {
          drop(token);
          return true;
        }
      return false;
    },
    removeMember(space, member) {
      for (const [key, entry] of invitations)
        if (entry.device.space === space && entry.device.member === member) invitations.delete(key);
      for (const [token, d] of sessions)
        if (d.space === space && d.member === member) drop(token);
    },
  };
}
