import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Host } from './host.mjs';
import { poll } from './http.mjs';
import { loopback } from './loopback.mjs';
import { approved, suspended, checkDraft } from './workload.mjs';

const routes = ['A', 'B', 'C'];
const root = mkdtempSync(join(import.meta.dirname, '.run-'));
const worker = new URL('./worker.mjs', import.meta.url);
const held = server => once(server, 'held', { signal: AbortSignal.timeout(3000) });

async function sleep({ host, route, port, posts, advance }) {
  const lease = await approved(host, 'sleep', route);
  assert.equal(await host.tick(lease, { port }), 'active');
  const before = host.read('sleep');
  assert.equal(host.attempt('sleep').status, 'succeeded');
  advance(45 * 60_000);
  assert.equal(host.wake(), 1);
  const paused = host.read('sleep');
  assert.equal(paused.status, 'paused');
  assert.ok(paused.fencingToken > lease.fencingToken);
  assert.deepEqual(paused.checkpoint, before.checkpoint);
  for (let i = 0; i < 5; i++) {
    assert.equal(host.wake(), 0);
    assert.equal(await host.tick(paused, { port }), 'paused');
  }
  await assert.rejects(host.tick(lease, { port }), /Stale lease/);
  const fresh = host.intervene('sleep', 'continue');
  assert.equal(await host.tick(fresh, { port }), 'done');
  checkDraft(host.read('sleep').checkpoint);
  assert.deepEqual(posts, [{ key: 'sleep:publish:v1', body: before.checkpoint.draft }]);
}

async function reconnect(ctx) {
  const { port, server, events, gets, route, posts } = ctx;
  const append = id => events.push({ seq: events.length + 1, id, value: 'event-' + id });
  const lease = await suspended(ctx.host, 'watch', route);
  append('a');
  assert.deepEqual(await poll(ctx.host, port), { status: 200, seq: 1, inserted: 1 });
  assert.deepEqual(await poll(ctx.host, port), { status: 304, bytes: 0 });
  assert.deepEqual(gets[1], { after: 1, condition: '"1"' });
  server.mode = 'offline';
  append('b');
  append('b');
  append('c');
  await assert.rejects(poll(ctx.host, port), { code: 'ECONNRESET' });
  const host = ctx.restart();
  server.mode = 'online';
  assert.deepEqual(await poll(host, port), { status: 200, seq: 4, inserted: 2 });
  assert.deepEqual(gets[3], { after: 1, condition: '"1"' });
  assert.deepEqual(await poll(host, port), { status: 304, bytes: 0 });
  assert.deepEqual(host.db.prepare('SELECT value FROM inbox ORDER BY deliveryId').all().map(r => r.value),
    ['event-a', 'event-b', 'event-c']);
  assert.equal(host.read('watch').status, 'waiting');
  assert.equal(posts.length, 0);
  assert.equal(await host.tick(lease, { resume: true }), 'active');
  assert.equal(await host.tick(lease, { port }), 'active');
  assert.equal(await host.tick(lease), 'done');
  assert.equal(posts.length, 1);
}

async function expiry({ host, route, port, server, posts, advance }) {
  const lease = await approved(host, 'expired', route);
  server.mode = 'hold';
  const received = held(server);
  const pending = host.tick(lease, { port });
  const [reply] = await received;
  advance(45 * 60_000);
  reply(); // The receipt races ahead of the wake scan.
  await assert.rejects(pending, /Stale lease/);
  const paused = host.read('expired');
  assert.equal(paused.status, 'paused');
  assert.equal(host.attempt('expired').status, 'unknown');
  assert.throws(() => host.intervene('expired', 'continue'), /Reconciliation required/);
  assert.equal(await host.tick(paused, { port }), 'paused');
  assert.equal(host.wake(), 0);
  checkDraft(paused.checkpoint);
  assert.equal(posts.length, 1);
}

async function crash({ route, server, port, posts, file }) {
  const args = mode => [file + '-child', route, mode, String(port)];
  server.mode = 'hold';
  const received = held(server);
  const child = fork(worker, args('write'));
  const exit = once(child, 'exit');
  try {
    await Promise.race([received, exit.then(([code]) => { throw new Error('Early exit ' + code); })]);
    assert.equal(child.kill('SIGKILL'), true);
    assert.deepEqual(await exit, [null, 'SIGKILL']);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }
  server.mode = 'online';
  const restarted = fork(worker, args('recover'));
  assert.deepEqual(await once(restarted, 'exit'), [0, null]);
  assert.deepEqual(posts.map(p => p.key), ['crash:publish:v1', 'interrupt:publish:v1']);
}

async function uncertain(ctx, mode) {
  const { port, route, server, posts } = ctx;
  server.mode = mode;
  const lease = await approved(ctx.host, mode, route);
  const error = mode === 'drop' ? { code: 'ECONNRESET' } : { code: 'ABORT_ERR' };
  await assert.rejects(ctx.host.tick(lease, { port, timeout: 200 }), error);
  assert.equal(ctx.host.attempt(mode).status, 'unknown');
  const host = ctx.restart();
  assert.equal(host.attempt(mode).status, 'unknown');
  server.mode = 'online';
  assert.equal(await host.tick(host.read(mode), { port }), 'reconcile');
  assert.deepEqual(await poll(host, port), { status: 200, seq: 0, inserted: 0 });
  assert.equal(posts.length, 1);
}

async function fencing({ host, route, port, server, posts }) {
  const waiting = await suspended(host, 'gate', route);
  host.intervene('gate', 'paused');
  const resumed = host.intervene('gate', 'continue');
  await assert.rejects(host.tick(waiting, { resume: true }), /Stale lease/);
  assert.equal(host.read('gate').status, 'waiting');
  assert.equal(await host.tick(resumed, { resume: true }), 'active');
  assert.equal(posts.length, 0);
  for (const action of ['paused', 'stopped', 'takeover', 'replace']) {
    const old = host.start(action, route);
    const fresh = host.intervene(action, action, 'manual');
    assert.ok(fresh.fencingToken > old.fencingToken);
    if (action === 'replace') await host.tick(fresh, { text: 'new draft' });
    const before = host.read(action);
    await assert.rejects(host.tick(old, { text: 'late draft' }), /Stale lease/);
    assert.deepEqual(host.read(action), before);
    const audit = host.db.prepare('SELECT * FROM audit WHERE id=?').get(action);
    assert.equal(audit.stale, old.fencingToken);
    assert.equal(audit.current, fresh.fencingToken);
    assert.equal(JSON.parse(audit.submission).text, 'late draft');
    if (action === 'replace') assert.equal(before.checkpoint.draft.text, 'new draft');
    else assert.equal(await host.tick(fresh), action);
    if (action === 'takeover') assert.equal(before.checkpoint.manual, 'manual');
  }
  const lease = await approved(host, 'late', route);
  server.mode = 'hold';
  const received = held(server);
  const pending = host.tick(lease, { port });
  const [reply] = await received;
  host.intervene('late', 'takeover', 'protected edit');
  reply();
  await assert.rejects(pending, /Stale lease/);
  assert.equal(host.attempt('late').status, 'unknown');
  assert.equal(host.read('late').checkpoint.manual, 'protected edit');
  assert.equal(host.db.prepare("SELECT count(*) AS n FROM audit WHERE id='late'").get().n, 1);
  assert.equal(posts.length, 1);
}

async function abort(ctx) {
  const { host, port, posts, route, events } = ctx;
  const fail = clause => host.db.exec(`CREATE TRIGGER fault BEFORE ${clause}
    BEGIN SELECT RAISE(ABORT,'disk fault'); END`);
  const clear = () => host.db.exec('DROP TRIGGER fault');
  const lease = host.start('disk', route);
  fail('UPDATE OF checkpoint ON runs');
  await assert.rejects(host.tick(lease), /disk fault/);
  assert.throws(() => host.intervene('disk', 'takeover', 'edit'), /disk fault/);
  assert.equal(host.read('disk').checkpoint.draft, undefined);
  assert.equal(host.read('disk').fencingToken, 1);
  clear();
  events.push({ seq: 1, id: 'a', value: 'one' });
  fail('UPDATE ON cursor');
  await assert.rejects(poll(host, port), /disk fault/);
  assert.equal(host.db.prepare('SELECT seq FROM cursor').get().seq, 0);
  assert.equal(host.db.prepare('SELECT count(*) AS n FROM inbox').get().n, 0);
  clear();
  assert.deepEqual(await poll(host, port), { status: 200, seq: 1, inserted: 1 });

  const send = await approved(host, 'send', route);
  fail('INSERT ON ToolAttempt');
  await assert.rejects(host.tick(send, { port }), /disk fault/);
  assert.equal(host.read('send').status, 'active');
  assert.equal(host.attempt('send'), undefined);
  assert.equal(posts.length, 0);
  clear();
  fail("UPDATE ON runs WHEN OLD.status='sending' AND NEW.status='active'");
  await assert.rejects(host.tick(send, { port }), /disk fault/);
  assert.equal(host.attempt('send').status, 'pending');
  assert.equal(host.attempt('send').receipt, null);
  assert.equal(host.read('send').checkpoint.receipt, undefined);
  clear();
  fail('UPDATE ON ToolAttempt');
  assert.throws(() => host.recover(), /disk fault/);
  assert.equal(host.read('send').status, 'sending');
  clear();
  const restarted = ctx.restart();
  assert.equal(restarted.attempt('send').status, 'unknown');
  assert.equal(await restarted.tick(restarted.read('send'), { port }), 'reconcile');
  assert.equal(posts.length, 1);
}

async function budget({ host, port, posts }) {
  assert.throws(() => host.start('invalid', 'A', -1), /Invalid budget/);
  const lease = await approved(host, 'budget', 'A', 2);
  assert.equal(await host.tick(lease, { port }), 'budget_paused');
  assert.equal(host.read('budget').checkpoint.remaining, 0);
  host.intervene('budget', 'paused');
  const fresh = host.intervene('budget', 'continue');
  assert.equal(await host.tick(fresh, { port }), 'budget_paused');
  checkDraft(host.read('budget').checkpoint);
  assert.equal(posts.length, 0);
  assert.equal(await host.tick(host.start('other', 'A')), 'active');
}

async function fixture(name, route, test) {
  const file = join(root, name + route + '.sqlite');
  let now = 0;
  const clock = () => now;
  const ctx = {
    route, file, host: new Host(file, clock), ...await loopback(),
    advance(ms) { now += ms; },
    restart() {
      this.host.db.close();
      this.host = new Host(file, clock);
      this.host.recover();
      return this.host;
    }
  };
  try {
    await test(ctx);
  } finally {
    ctx.host.db.close();
    ctx.server.closeAllConnections();
    await new Promise(resolve => ctx.server.close(resolve));
  }
}

const scenarios = { sleep, expiry, reconnect, crash, disconnect: ctx => uncertain(ctx, 'drop'),
  timeout: ctx => uncertain(ctx, 'hold'), fencing, abort };
const loc = file => readFileSync(new URL(file + '.mjs', import.meta.url), 'utf8')
  .split('\n').filter(line => line.trim()).length;

async function benchmark() {
  const times = { A: [], B: [], C: [] };
  const count = 30;
  const shared = ['host', 'http', 'agents'].reduce((n, name) => n + loc(name), 0);
  const deps = Object.keys(JSON.parse(readFileSync(new URL('package.json', import.meta.url))).dependencies ?? {}).length;
  await fixture('bench', '', async ({ host, posts, port }) => {
    for (let i = 0; i <= count; i++) {
      for (let j = 0; j < routes.length; j++) {
        const route = routes[(i + j) % routes.length];
        const id = route + i;
        const start = performance.now();
        const lease = await approved(host, id, route);
        assert.equal(await host.tick(lease, { port }), 'active');
        assert.equal(await host.tick(lease), 'done');
        const ms = performance.now() - start;
        assert.equal(host.attempt(id).status, 'succeeded');
        assert.equal(posts.at(-1).key, id + ':publish:v1');
        if (i) times[route].push(ms);
      }
    }
    assert.equal(posts.length, (count + 1) * routes.length);
  });
  console.log('n=' + count + ' sharedLOC=' + shared + ' externalDeps=' + deps);
  for (const route of routes) {
    const ms = times[route].sort((a, b) => a - b);
    const percentile = q => ms[Math.ceil(q * count) - 1].toFixed(2);
    console.log(route, 'routeLOC=' + loc(route), 'p50/p95(ms)=' + percentile(.5) + '/' + percentile(.95),
      'runs/s=' + (count * 1000 / ms.reduce((a, b) => a + b)).toFixed(1));
  }
}

try {
  for (const route of routes) {
    let passed = 0;
    for (const [name, test] of Object.entries(scenarios)) {
      await fixture(name, route, test);
      passed++;
    }
    console.log(route, passed + '/' + Object.keys(scenarios).length, Object.keys(scenarios).join(' '));
  }
  await fixture('budget', 'A', budget);
  console.log('A budget halt passed');
  await benchmark();
} finally {
  rmSync(root, { recursive: true, force: true });
}
