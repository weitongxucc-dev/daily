import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createLicense, signInvite, verifyInvite } from "../license.mjs";
import { initial, runCommand, complete } from "../model.mjs";
import { checkout, checkpoint } from "../worktrees.mjs";

const DAY = 86_400_000;
const iso = (time) => new Date(time).toISOString();
const root = new URL("../", import.meta.url);

function fixture(t) {
  const folder = mkdtempSync(join(tmpdir(), "daily-license-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  let time = Date.now();
  const payload = (fields) => ({
    codeId: randomUUID(),
    plan: "monthly-1m",
    tier: "personal",
    durationDays: 30,
    issuedAt: iso(time),
    ...fields,
  });
  return {
    folder,
    publicKey,
    now: () => time,
    setTime(value) { time = value; },
    payload,
    issue: (fields) => signInvite(payload(fields), privateKey),
    load: () => createLicense({ folder, publicKey, clock: () => time }),
  };
}

test("30 天和 60 天邀请码按 Ed25519 签发验签，拒绝篡改、错误签发者与非法字段", (t) => {
  const f = fixture(t);
  const [month, twoMonths] = [
    f.issue(),
    f.issue({ plan: "bimonthly-2m", durationDays: 60, tier: "team" }),
  ];
  assert.equal(verifyInvite(month, f.publicKey).durationDays, 30);
  const decoded = verifyInvite(twoMonths, f.publicKey);
  assert.equal(decoded.durationDays, 60);
  assert.equal(decoded.plan, "bimonthly-2m");
  assert.equal(decoded.tier, "team");
  const changed = Buffer.from(JSON.stringify({ ...decoded, durationDays: 365 })).toString("base64url");
  const signature = twoMonths.split(".")[1];
  assert.throws(() => verifyInvite("DAILY-" + changed + "." + signature, f.publicKey), { code: "invalid_invite" });
  assert.throws(() => verifyInvite(month, fixture(t).publicKey), { code: "invalid_invite" });
  assert.throws(() => f.issue({ durationDays: -1 }), { code: "invalid_invite" });
});

test("有效期内续期顺延，跨越 3 天和到期边界，重启后拒绝同 codeId 并可重新激活", (t) => {
  const f = fixture(t);
  const start = f.now();
  const id = randomUUID();
  let license = f.load();
  assert.equal(license.status().state, "unactivated");
  assert.throws(() => license.requireExecution(), { code: "license_required", httpStatus: 402 });
  assert.equal(license.activate(f.issue({ codeId: id })).expiresAt, iso(start + 30 * DAY));
  f.setTime(start + 20 * DAY);
  const renewal = license.activate(f.issue({ plan: "bimonthly-2m", durationDays: 60 }));
  assert.equal(renewal.remainingDays, 70);
  assert.equal(renewal.expiresAt, iso(start + 90 * DAY));
  license = f.load();
  assert.deepEqual(license.status(), renewal);
  assert.throws(() => license.activate(f.issue({ codeId: id, durationDays: 365 })), {
    code: "invite_redeemed",
    httpStatus: 409,
  });
  f.setTime(start + 87 * DAY - 1);
  assert.equal(license.status().state, "active");
  f.setTime(start + 87 * DAY);
  assert.equal(license.status().state, "expiring_soon");
  assert.equal(license.status().remainingDays, 3);
  assert.doesNotThrow(() => license.requireExecution());
  f.setTime(start + 90 * DAY);
  assert.equal(license.status().remainingDays, 0);
  assert.throws(() => license.requireExecution(), { code: "license_expired", httpStatus: 402 });
  assert.equal(license.activate(f.issue({ durationDays: 365 })).expiresAt, iso(start + 455 * DAY));
});

test("固定到期时间和兑换截止分别生效，拒绝吞掉剩余有效期", (t) => {
  const f = fixture(t);
  const start = f.now();
  const license = f.load();
  const expiresAt = iso(start + 60 * DAY + 123);
  const bounded = f.issue({ durationDays: 0, expiresAt, notAfter: iso(start + DAY) });
  const lapsed = f.issue({ notAfter: iso(start + DAY) });
  assert.equal(license.activate(bounded).expiresAt, expiresAt);
  assert.throws(() => license.activate(f.issue({
    durationDays: 0,
    expiresAt: iso(start + 59 * DAY),
  })), { code: "invite_no_extension" });
  f.setTime(start + DAY);
  assert.throws(() => license.activate(lapsed), { code: "invite_expired" });
  assert.throws(() => license.activate(f.issue({
    issuedAt: iso(f.now() + DAY),
  })), { code: "invite_not_yet_valid" });
  assert.equal(f.load().status().expiresAt, expiresAt);
});

test("持久化高水位阻止重启时回拨，编辑或单独删除授权文件失败关闭", (t) => {
  const f = fixture(t);
  const start = f.now();
  const license = f.load();
  const code = f.issue();
  license.activate(code);
  f.setTime(start + 30 * DAY);
  assert.equal(license.status().state, "expired");
  f.setTime(start + 29 * DAY);
  assert.equal(f.load().status().reason, "clock_rollback");
  assert.throws(() => f.load().activate(f.issue()), { code: "license_clock" });
  f.setTime(start + 30 * DAY);
  const path = join(f.folder, "license.json");
  const record = JSON.parse(readFileSync(path, "utf8"));
  assert.equal(record.lastCheckedAt, f.now());
  const changed = { ...record, expiresAt: f.now() + 365 * DAY, redeemedCodeIds: [] };
  writeFileSync(path, JSON.stringify(changed));
  assert.equal(f.load().status().reason, "storage");
  rmSync(path);
  assert.equal(f.load().status().canExecute, false);
  assert.throws(() => f.load().activate(code), { code: "license_storage" });
});

async function startHost(f) {
  const issuer = join(f.folder, "test-issuer.pem");
  const clock = join(f.folder, "test-clock");
  writeFileSync(issuer, f.publicKey.export({ type: "spki", format: "pem" }));
  writeFileSync(clock, String(f.now()));
  const child = spawn(process.execPath, ["test/host-fixture.mjs", issuer, clock], {
    cwd: root,
    env: {
      ...process.env,
      DAILY_WORKBENCH_DATA: f.folder,
      DAILY_WORKBENCH_PORT: "0",
      DAILY_WORKBENCH_LAN_IP: "",
      DAILY_WORKBENCH_SITE_PORT: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const exited = once(child, "exit");
  let stderr = "";
  child.stderr.on("data", (bytes) => (stderr += bytes));
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(Error("宿主启动超时 " + stderr));
    }, 10_000);
    child.once("exit", () => {
      clearTimeout(timer);
      reject(Error(stderr || "宿主退出"));
    });
    child.stdout.on("data", (bytes) => {
      const url = String(bytes).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (url) {
        clearTimeout(timer);
        resolve(url);
      }
    });
  });
  return {
    request: (path, body) => fetch(base + path, body === undefined ? {} : {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    setTime(value) {
      f.setTime(value);
      writeFileSync(clock + ".tmp", String(value));
      renameSync(clock + ".tmp", clock);
    },
    async stop() {
      if (!child.killed) child.kill();
      await exited;
    },
  };
}

test("宿主门禁覆盖派活、继续、工具和定时执行，到期仍可读取和导出，续期与重启恢复", { timeout: 25_000 }, async (t) => {
  const f = fixture(t);
  const data = initial();
  const space = data.spaces[0];
  const channel = space.channels[0].id;
  const assistant = space.assistants.find((a) => a.engine === "local").id;
  const params = { space: space.id, channel, assistant };
  const history = runCommand(data, "task.create", { ...params, text: "已有会话记录" });
  const historicalTask = space.tasks.find((task) => task.id === history);
  complete(space, historicalTask, "已有交付正文");
  historicalTask.status = "paused";
  const delivery = space.docs.find((doc) => doc.task === history);
  delivery.commit = checkpoint(checkout(f.folder, space.id, historicalTask), history, 1, delivery.body, []);
  const libraryDoc = runCommand(data, "doc.save", {
    space: space.id, title: "已有资料", body: "资料库正文",
  });
  const queued = runCommand(data, "task.create", { ...params, text: "停机前排队的任务" });
  const jobId = runCommand(data, "schedule.create", {
    ...params,
    prompt: "停机期间到点的自动化",
    at: iso(Date.now() + DAY),
  });
  space.schedules[0].at = Date.now() - 1000;
  space.toolbox = { "text-metrics": { assistants: [] } };
  space.connectors = [{ id: "fixture", url: "http://127.0.0.1:1/", name: "Fixture" }];
  writeFileSync(join(f.folder, "workspace.json"), JSON.stringify(data));

  let host = await startHost(f);
  const snapshot = async () => (await (await host.request("/api/state")).json()).spaces[0];
  const command = (op, extra = {}) => host.request("/api/command", {
    op, params: { ...params, ...extra }, requestId: randomUUID(),
  });
  const readStatus = async () => (await host.request("/api/license")).json();
  async function waitFor(predicate) {
    for (let attempt = 0; attempt < 60; attempt++) {
      const state = await snapshot();
      if (predicate(state)) return state;
      await delay(50);
    }
    assert.fail("宿主未及时完成预期状态转换");
  }
  async function checkLocked(code) {
    const before = await snapshot();
    const dm = before.channels.find((room) => room.assistantId);
    const about = await command("message.post", { channel: dm.id, text: "你能做什么？" });
    assert.equal(about.status, 200);
    assert.equal((await snapshot()).tasks.length, before.tasks.length);
    for (const [op, extra] of [
      ["message.post", { channel: dm.id, text: "请整理本周现场记录" }],
      ["message.post", { channel: before.channels[0].id, text: "@研究助手 请核实来源" }],
      ["task.create", { text: "不能派发" }],
      ["task.resume", { id: history }],
      ["session.enqueue", { id: history, text: "不能继续" }],
      ["session.holdQueue", { id: history, hold: false }],
      ["task.handback", { id: history, outcome: "done" }],
      ["item.dispatch", { id: "item" }],
      ["item.delegate", { id: "item" }],
      ["item.inviteReviewer", { id: "item" }],
      ["schedule.run", { id: jobId }],
    ]) {
      const response = await command(op, extra);
      assert.equal(response.status, 402, op);
      assert.equal((await response.json()).code, code);
    }
    for (const [path, body] of [
      ["/api/tool-preview", { space: space.id, tool: "text-metrics", text: "输入" }],
      ["/api/connector", { space: space.id, id: "fixture", action: "list" }],
    ]) {
      const response = await host.request(path, body);
      assert.equal(response.status, 402, path);
      assert.equal((await response.json()).code, code);
    }
    const saved = await snapshot();
    assert.ok(saved.tasks.some((task) => task.id === history && task.events.length));
    assert.ok(saved.channels.flatMap((room) => room.messages).some((message) => message.artifact === delivery.id));
    const library = await host.request("/api/library?" + new URLSearchParams({
      space: space.id, id: libraryDoc, to: "1",
    }));
    assert.equal(library.status, 200);
    assert.equal((await library.json()).body, "资料库正文");
    const file = await host.request("/files/" + delivery.id);
    assert.equal(file.status, 200);
    assert.equal(await file.text(), "已有交付正文");
    const bundle = await host.request("/bundles/" + delivery.id);
    assert.equal(bundle.status, 200);
    assert.equal(Buffer.from(await bundle.arrayBuffer()).readUInt16LE(0), 0x4b50);
  }

  try {
    assert.equal((await readStatus()).state, "unactivated");
    await checkLocked("license_required");
    assert.equal((await snapshot()).tasks.find((task) => task.id === queued).status, "queued");
    assert.equal((await snapshot()).schedules[0].runs.length, 0);

    const code = f.issue();
    const results = await Promise.all([
      host.request("/api/license/activate", { code }),
      host.request("/api/license/activate", { code }),
    ]);
    assert.deepEqual(results.map((response) => response.status).sort(), [200, 409]);
    const active = await readStatus();
    assert.equal(active.state, "active");
    await waitFor((s) => s.schedules[0].runs.length === 1 &&
      s.tasks.find((task) => task.id === queued).status === "review");

    host.setTime(Date.parse(active.expiresAt));
    assert.equal((await readStatus()).state, "expired");
    await checkLocked("license_expired");
    const due = await command("schedule.create", {
      prompt: "授权到期后到点的自动化", at: iso(Date.now() + 250),
    });
    assert.equal(due.status, 200);
    const { id: dueJob } = await due.json();
    await delay(1250);
    assert.equal((await snapshot()).schedules.find((job) => job.id === dueJob).runs.length, 0);

    const renewed = await host.request("/api/license/activate", {
      code: f.issue({ plan: "bimonthly-2m", durationDays: 60 }),
    });
    assert.equal(renewed.status, 200);
    assert.equal((await renewed.json()).remainingDays, 60);
    assert.equal((await command("task.resume", { id: history })).status, 200);
    assert.equal((await command("schedule.run", { id: jobId })).status, 200);
    await host.stop();
    host = await startHost(f);
    assert.equal((await readStatus()).remainingDays, 60);
    const replay = await host.request("/api/license/activate", { code });
    assert.equal(replay.status, 409);
    assert.equal((await replay.json()).code, "invite_redeemed");
  } finally {
    await host.stop();
  }
});
