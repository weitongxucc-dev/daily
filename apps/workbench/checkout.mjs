import { createHash, randomBytes } from "node:crypto";
const escape = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const hash = (s) => createHash("sha256").update(s).digest("hex");
function reply(res, status, body, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy":
      "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    "Referrer-Policy": "no-referrer",
    ...headers,
  });
  res.end(body);
}
// Each independent site has a scoped grant. Stripe owns card entry, currency,
// price and receipts. Old grants cannot unlock a different site or version.
export function checkoutGate(origin, key, transport = fetch) {
  const cache = new Map(),
    checkouts = new Map(),
    available = Boolean(key && origin?.startsWith("https://"));
  async function stripe(path, params) {
    const res = await transport("https://api.stripe.com/v1/" + path, {
      method: params ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(9000),
      headers: {
        authorization: "Bearer " + key,
        ...(params
          ? { "content-type": "application/x-www-form-urlencoded" }
          : {}),
      },
      body: params,
    });
    if (res.status === 404) return null;
    if (!res.ok) throw Error("支付服务暂时不可用");
    return res.json();
  }
  return {
    available,
    async check(req, res, p, path) {
      const root = "/p/" + p.id + "/",
        buy = root + "__checkout";
      if (!p.sitePrice) return false;
      if (!available) {
        reply(res, 503, "支付入口尚未配置");
        return true;
      }
      if (req.method === "POST" && path === buy) {
        if (req.headers.origin !== origin) {
          reply(res, 403, "来源无效");
          return true;
        }
        const minute = Math.floor(Date.now() / 60000),
          address = req.socket?.remoteAddress || "local";
        const rate = checkouts.get(address);
        if (rate?.minute === minute && rate.count >= 20) {
          reply(res, 429, "请求过于频繁，请稍后再试");
          return true;
        }
        checkouts.set(address, {
          minute,
          count: rate?.minute === minute ? rate.count + 1 : 1,
        });
        if (checkouts.size > 2000)
          checkouts.delete(checkouts.keys().next().value);
        const nonce = randomBytes(32).toString("hex");
        const body = new URLSearchParams({
          mode: "payment",
          "payment_method_types[0]": "card",
          "line_items[0][price]": p.sitePrice,
          "line_items[0][quantity]": "1",
          success_url: origin + root,
          cancel_url: origin + root,
          client_reference_id: hash(nonce),
          "metadata[site]": p.id,
          "metadata[version]": String(p.current),
        });
        const session = await stripe("checkout/sessions", body);
        const checkoutURL = new URL(session.url);
        if (
          checkoutURL.origin !== "https://checkout.stripe.com" ||
          !/^cs_(?:test_|live_)?[A-Za-z0-9]+$/.test(session.id)
        )
          throw Error("支付链接无效");
        reply(res, 303, "", {
          Location: checkoutURL.href,
          "Set-Cookie":
            "__Secure-miradesk-access=" +
            nonce +
            "." +
            session.id +
            "; Path=" +
            root +
            "; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000",
        });
        return true;
      }
      if (!["GET", "HEAD"].includes(req.method)) {
        reply(res, 405, "", { Allow: "GET, HEAD" });
        return true;
      }
      if (path === root.slice(0, -1)) {
        reply(res, 302, "", { Location: root });
        return true;
      }
      const m =
        /(?:^|;\s*)__Secure-miradesk-access=([a-f0-9]{64})\.(cs_(?:test_|live_)?[A-Za-z0-9]+)(?:;|$)/.exec(
          req.headers.cookie || "",
        );
      if (m) {
        const subject = hash(m[1]),
          cacheKey = [subject, m[2], p.id, p.current, p.sitePrice].join(":");
        if ((cache.get(cacheKey) || 0) > Date.now()) return false;
        const session = await stripe(
          "checkout/sessions/" +
            m[2] +
            "?expand%5B%5D=line_items&expand%5B%5D=payment_intent.latest_charge",
        );
        const item = session?.line_items?.data?.[0],
          charge = session?.payment_intent?.latest_charge;
        const expires = Number.isSafeInteger(session?.created)
          ? (session.created + 2592000) * 1000
          : 0;
        if (
          expires > Date.now() &&
          session?.status === "complete" &&
          session.payment_status === "paid" &&
          session.mode === "payment" &&
          session.client_reference_id === subject &&
          session.metadata?.site === p.id &&
          session.metadata.version === String(p.current) &&
          item?.price?.id === p.sitePrice &&
          item.quantity === 1 &&
          charge?.paid === true &&
          charge.amount_refunded === 0 &&
          !charge.disputed
        ) {
          cache.set(cacheKey, Math.min(expires, Date.now() + 30000));
          if (cache.size > 2000) cache.delete(cache.keys().next().value);
          return false;
        }
      }
      reply(
        res,
        402,
        '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>购买访问权限</title><main><h1>' +
          escape(p.title) +
          "</h1><p>购买第 " +
          p.current +
          ' 版在当前浏览器的 30 天浏览权限。更新或撤回公开版本后，此入口将关闭。请在此浏览器中完成支付，价格及币种以结账页面为准。</p><form method="post" action="' +
          buy +
          '"><button>前往 Stripe 查看价格与支付</button></form></main></html>',
      );
      return true;
    },
  };
}
