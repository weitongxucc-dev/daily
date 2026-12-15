import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import https from "node:https";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { excelWorkbook } from "../public/office-export.js";

const root = new URL("../", import.meta.url);
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export async function until(read, accept) {
  const end = Date.now() + 20000;
  let value;
  do { value = await read(); if (accept(value)) return value; await delay(150); } while (Date.now() < end);
  throw Error("等待双端状态超时：" + JSON.stringify(value));
}
export async function fixtureTLS(folder, address = "127.0.0.1") {
  const exe = process.platform === "win32" && existsSync("C:/Program Files/Git/usr/bin/openssl.exe")
    ? "C:/Program Files/Git/usr/bin/openssl.exe" : "openssl";
  const key = join(folder, "tls.key"), cert = join(folder, "tls.crt");
  assert.equal(net.isIPv4(address), true, "需要具体的 IPv4 地址");
  const config = join(folder, "tls.cnf");
  writeFileSync(config, "[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\nCN=" + address +
    "\n[ext]\nbasicConstraints=critical,CA:TRUE\nsubjectAltName=IP:" + address + "\n");
  execFileSync(exe, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-config", config,
    "-keyout", key, "-out", cert], { stdio: "ignore", windowsHide: true });
  const socket = net.createServer();
  socket.listen(0,address);
  await once(socket,"listening");
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  return { port, cert, key };
}

export async function host(label, address = "127.0.0.1", hostPath) {
  const folder = mkdtempSync(join(tmpdir(), "daily-network-" + label + "-"));
  const { port, cert, key } = await fixtureTLS(folder, address);
  let child, base, space;
  async function start({ reusePort = false } = {}) {
    child = spawn(process.execPath, ["test/host-fixture.mjs","--regression-license", ...(hostPath ? [hostPath] : [])], { cwd: root, windowsHide: true,
      stdio: ["ignore","pipe","pipe"], env: { ...process.env, DAILY_WORKBENCH_DATA: folder, DAILY_WORKBENCH_PORT: reusePort && base ? new URL(base).port : "0",
        DAILY_WORKBENCH_LAN_IP: address, DAILY_WORKBENCH_LAN_PORT: String(port), DAILY_WORKBENCH_TLS_CERT: cert,
        DAILY_WORKBENCH_TLS_KEY: key } });
    base = await new Promise((resolve,reject) => {
      child.stdout.on("data",(chunk) => { const url = String(chunk).match(/Daily (http:\/\/127\.0\.0\.1:\d+)/); if (url) resolve(url[1]); });
      child.once("exit",(code) => reject(Error("宿主退出 " + code)));
    });
    space = (await snapshot()).id;
  }
  async function stop() {
    if (!child || child.exitCode !== null) return;
    const done = once(child,"exit"); child.kill(); await done; child = null;
  }
  async function snapshot() { return (await (await fetch(base + "/api/state")).json()).spaces[0]; }
  async function post(path, data) {
    const res = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
    const value = await res.json();
    assert.ok(res.ok, value.error);
    return value;
  }
  const packet = (op, params) => ({ requestId: crypto.randomUUID(), op, params: { space, ...params } });
  async function command(op,p) { return (await post("/api/command",packet(op,p))).id; }
  async function upload(name,bytes) {
    const res = await fetch(base + "/api/upload?" + new URLSearchParams({ space, name }), { method: "POST",
      headers: { "content-type": "application/octet-stream" }, body: bytes });
    assert.equal(res.status,201);
    return (await res.json()).id;
  }
  async function paired(member) {
    const tls = (path, method, body, headers) => new Promise((resolve,reject) => {
      const req = https.request("https://" + address + ":" + port + path, { method, headers, ca: readFileSync(cert) }, (res) => {
        const chunks = []; res.on("data",(b) => chunks.push(b)); res.on("end",() => resolve({ code:res.statusCode, headers:res.headers, body:Buffer.concat(chunks).toString() }));
      });
      req.once("error",reject); req.end(body);
    });
    const { code } = await post("/api/pairing",{ space, member });
    const auth = await tls("/pair","POST","code="+code,{ "content-type":"application/x-www-form-urlencoded" });
    assert.equal(auth.code,303);
    const cookie = auth.headers["set-cookie"][0].split(";")[0];
    return {
      async snapshot() { const r=await tls("/api/state","GET",undefined,{cookie}); return JSON.parse(r.body); },
      async command(op,p) { const r=await tls("/api/command","POST",JSON.stringify(packet(op,p)),{cookie,"content-type":"application/json"});
        const data=JSON.parse(r.body); if(r.code!==200) throw Error(data.error); return data.id; }
    };
  }
  await start();
  const pairClient = ({ space, recipient, link }) =>
    post("/api/pairing", { space, member: recipient, clientLink: link, label: "现场 Mac 客户验收" });
  return {
    get base() { return base; },
    origin: "https://" + address + ":" + port,
    folder, cert, key, start, stop, snapshot, command, upload, paired, pairClient,
    close: async () => { await stop(); rmSync(folder,{recursive:true,force:true,maxRetries:5}); },
  };
}


export async function seedOriginals(target, integrated = false) {
  const d = await target.snapshot();
  const sample = integrated ? "i01-local-asr.wav" : "i01-synthetic-interview.wav";
  const audio = await target.upload("I-01.wav", readFileSync(new URL("./fixtures/" + sample, import.meta.url)));
  const workbook = await target.upload("W-17.xlsx",await excelWorkbook({ cols:["工单","提交","首次人工响应","时限（分钟）"],
    rows:[["W-17","09:00","09:12","30"]] }).arrayBuffer());
  const transcript = integrated ? "00:09 主管回忆，昨天每条工单的首次人工响应都超过了三十分钟。" :
    "00:03 主管回忆：昨天工单全部超过三十分钟。";
  await target.command("doc.transcript", { id: audio, expectedRevision: 1, text: transcript });
  return { channel:d.channels[0].id, assistant:d.assistants.find((a)=>a.engine==="local").id,
    interview:{doc:audio,ref:"I-01"},workbook:{doc:workbook,ref:"W-17"} };
}

export async function seedEvidence(target, integrated = false) {
  const evidence = await seedOriginals(target, integrated);
  await target.command("message.send", { channel: evidence.channel, text: "现场核对材料",
    docs: [evidence.interview.doc, evidence.workbook.doc] });
  return evidence;
}
