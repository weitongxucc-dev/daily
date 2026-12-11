import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { request } from "node:https";
import net from "node:net";
import { verifyClientReceipts } from "./client-receipts.mjs";
import { verifyPairedPrivacy } from "./paired-privacy.mjs";
const openssl =
  process.platform === "win32" &&
  existsSync("C:/Program Files/Git/usr/bin/openssl.exe")
    ? "C:/Program Files/Git/usr/bin/openssl.exe"
    : "openssl";
test("HTTPS 配对、一次性码、同源读写及远程权限", async (t) => {
  try {
    execFileSync(openssl, ["version"], { stdio: "ignore" });
  } catch {
    return t.skip("未安装 OpenSSL");
  }
  const data = mkdtempSync(join(tmpdir(), "miradesk-tls-")),
    key = join(data, "key.pem"),
    cert = join(data, "cert.pem");
  let child;
  try {
    execFileSync(
      openssl,
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-days",
        "1",
        "-subj",
        "/CN=127.0.0.1",
        "-addext",
        "subjectAltName=IP:127.0.0.1",
        "-keyout",
        key,
        "-out",
        cert,
      ],
      { stdio: "ignore", windowsHide: true },
    );
    const sock = net.createServer();
    sock.listen(0, "127.0.0.1");
    await once(sock, "listening");
    const port = sock.address().port;
    sock.close();
    await once(sock, "close");
    child = spawn(process.execPath, ["test/host-fixture.mjs", "--regression-license"], {
      cwd: new URL("../", import.meta.url),
      windowsHide: true,
      env: {
        ...process.env,
        MIRADESK_DATA: data,
        MIRADESK_PORT: "0",
        MIRADESK_LAN_IP: "127.0.0.1",
        MIRADESK_LAN_PORT: String(port),
        MIRADESK_TLS_CERT: cert,
        MIRADESK_TLS_KEY: key,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const base = await new Promise((resolve, reject) => {
      child.stdout.on("data", (b) => {
        const m = String(b).match(/http:\/\/127.0.0.1:\d+/);
        if (m) resolve(m[0]);
      });
      child.once("exit", () => reject(new Error("host exited")));
    });
    const cred = await (
      await fetch(base + "/api/pairing", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      })
    ).json();
    assert.ok(cred.code);
    const origin = "https://127.0.0.1:" + port;
    function https(path, method = "GET", body = "", headers = {}) {
      return new Promise((resolve, reject) => {
        const req = request(
          origin + path,
          { method, ca: readFileSync(cert), headers },
          (r) => {
            const parts = [];
            r.on("data", (b) => parts.push(b));
            r.on("end", () =>
              resolve({
                status: r.statusCode,
                headers: r.headers,
                body: Buffer.concat(parts).toString(),
              }),
            );
          },
        );
        req.on("error", reject);
        req.end(body);
      });
    }
    assert.equal((await https("/api/state")).status, 401);
    const paired = await https("/pair", "POST", "code=" + cred.code, {
      "content-type": "application/x-www-form-urlencoded",
      origin,
    });
    assert.equal(paired.status, 303);
    assert.equal(
      (await https("/pair", "POST", "code=" + cred.code)).status,
      403,
    );
    const cookie = paired.headers["set-cookie"][0].split(";")[0],
      state = JSON.parse(
        (await https("/api/state", "GET", "", { cookie })).body,
      );
    assert.equal(state.localClient, false);
    const s = state.spaces[0],
      p = { space: s.id, channel: s.channels[0].id, text: "配对客户端消息" };
    const op = (name) =>
      JSON.stringify({ op: name, params: p, requestId: crypto.randomUUID() });
    assert.equal(
      (
        await https("/api/command", "POST", op("message.send"), {
          cookie,
          origin,
          "content-type": "application/json",
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await https("/api/pairing", "POST", "{}", {
          cookie,
          origin,
          "content-type": "application/json",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await https("/api/command", "POST", op("workspace.detach"), {
          cookie,
          origin,
          "content-type": "application/json",
        })
      ).status,
      403,
    );
    assert.ok(
      (
        await (await fetch(base + "/api/state")).json()
      ).spaces[0].channels[0].messages.some((m) => m.body === p.text),
    );
    const localPost = async (path, data) => {
      const res = await fetch(base + path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(data),
      });
      assert.equal(res.status, 200);
      return res.json();
    };
    const command = (op, params) => ({
      op,
      params,
      requestId: crypto.randomUUID(),
    });
    const hostCmd = (op, params) =>
      localPost("/api/command", command(op, params));
    const another = await hostCmd("space.create", { name: "独立项目" });
    const member = await hostCmd("member.save", {
      space: s.id,
      name: "审阅员",
      role: "viewer",
    });
    const note = await hostCmd("doc.save", {
      space: another.id,
      title: "另一空间文件",
      body: "单独存储",
    });
    const grant = await localPost("/api/pairing", {
      space: s.id,
      member: member.id,
      label: "测试平板",
    });
    const login = await https("/pair", "POST", "code=" + grant.code, {
      "content-type": "application/x-www-form-urlencoded",
      origin,
    });
    const viewer = login.headers["set-cookie"][0].split(";")[0],
      headers = { cookie: viewer, origin, "content-type": "application/json" };
    const remoteCmd = (op, params) =>
      https(
        "/api/command",
        "POST",
        JSON.stringify(command(op, params)),
        headers,
      );
    const snapshot = JSON.parse(
      (await https("/api/state", "GET", "", { cookie: viewer })).body,
    );
    assert.deepEqual(
      snapshot.spaces.map((s) => s.id),
      [s.id],
    );
    assert.equal(snapshot.actorRole, "viewer");
    assert.equal((await remoteCmd("doc.finalize", { space: s.id, id: note.id, revision: 1, expectedFinal: null })).status, 403);
    assert.equal(
      (await https("/files/" + note.id, "GET", "", { cookie: viewer })).status,
      404,
    );
    assert.equal((await remoteCmd("message.send", p)).status, 403);
    assert.equal(
      (
        await remoteCmd("mailbox.pref", {
          space: s.id,
          channel: p.channel,
          key: "pinned",
          value: true,
        })
      ).status,
      200,
    );
    const owner = (await (await fetch(base + "/api/state")).json()).spaces[0];
    assert.equal(owner.channels[0].mailboxes?.["u:" + member.id], undefined);
    await hostCmd("member.save", {
      space: s.id,
      id: member.id,
      name: "审阅员",
      role: "member",
    });
    assert.equal(
      (
        await remoteCmd("message.send", {
          ...p,
          text: "已核对",
          actorId: "owner",
        })
      ).status,
      200,
    );
    const sent = (
      await (await fetch(base + "/api/state")).json()
    ).spaces[0].channels[0].messages.at(-1);
    assert.equal(sent.authorId, member.id);
    assert.equal(sent.author, "审阅员");
    await t.test("两个配对身份与宿主的私信、附件、交付和管理写入相互隔离",()=>
      verifyPairedPrivacy({s,base,https,origin,hostCmd,localPost,cookie:viewer}));
    let audit;
    await t.test("I-01 / W-17 客户设备只读固定稿，签收、退回与链接到期可复核", async () => {
      audit = await verifyClientReceipts({ base, https, origin, hostCmd, localPost, data });
    });
    const devices = await (
      await fetch(base + "/api/devices?space=" + s.id)
    ).json();
    await localPost("/api/devices/revoke", {
      space: s.id,
      id: devices.devices.find((d) => d.member === member.id).id,
    });
    assert.equal(
      (await https("/api/state", "GET", "", { cookie: viewer })).status,
      401,
    );
    if (audit) await t.test("重启后在宿主回查已撤回的原稿与回执", async () => {
      const done = once(child, "exit");
      child.kill();
      await done;
      child = spawn(process.execPath, ["test/host-fixture.mjs", "--regression-license"], {
        cwd: new URL("../", import.meta.url), windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, DAILY_WORKBENCH_DATA: data, DAILY_WORKBENCH_PORT: "0", DAILY_WORKBENCH_LAN_IP: "" },
      });
      const [chunk] = await Promise.race([once(child.stdout, "data"), once(child, "exit").then(() => { throw Error("host exited"); })]);
      const restarted = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
      const snapshot = await (await fetch(restarted + "/api/state")).json();
      const p = snapshot.spaces.find((s) => s.id === audit.space).publications.find((p) => p.id === audit.id);
      assert.equal(p.active, false);
      assert.deepEqual(p.clientLinks.slice(0, 2).map((r) => r.receipt), audit.receipts);
      const copy = await fetch(restarted + "/api/publication-copy?" +
        new URLSearchParams({ space: audit.space, pub: p.id, version: 2 }));
      assert.match(await copy.text(), /W-17 第2行：提交09:00/);
    });
  } finally {
    if (child && !child.exitCode && !child.signalCode) {
      const done = once(child, "exit");
      child.kill();
      await done;
    }
    rmSync(data, {
      recursive: true,
      force: true,
      maxRetries: 4,
      retryDelay: 200,
    });
  }
});
