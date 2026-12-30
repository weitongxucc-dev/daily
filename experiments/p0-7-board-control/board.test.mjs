import assert from 'node:assert/strict';
import { createHook } from 'node:async_hooks';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { openBoard } from './board.mjs';

const projects = ['A', 'B', 'C'];
const title = (p, i) => '仅限客户' + p + '的记录' + i;

function fixture(t) {
  const dir = mkdtempSync(fileURLToPath(new URL('./.drill-', import.meta.url)));
  const file = join(dir, 'test.db');
  let clock = 1000;
  const now = () => clock;
  let host = openBoard(file, projects, now);
  t.after(() => {
    host.close();
    rmSync(dir, { recursive: true });
  });
  for (const id of projects) {
    const p = host.project(id);
    p.setMember('取证', 'execute', true);
    p.setMember('计算', 'execute', true);
    p.setMember('紫烟', 'review', true);
  }
  return {
    file, host, now,
    sleep() { clock += 120_000; },
    reopen() {
      host.close();
      host = openBoard(file, projects, now);
      return host;
    },
  };
}

function start(p, id, bot = '取证') {
  const { assignmentId } = p.confirm(id, bot, 'req-' + id);
  p.accept(id, assignmentId);
  return p.start(id, assignmentId);
}

function complete(p, id) {
  const lease = start(p, id);
  p.save(lease, '已核实 · ' + p.get(id).title);
  p.submit(lease);
  p.review(id, '紫烟', 'pass');
}

test('meeting/chat, board, queue and Home follow one committed item', t => {
  const { file, host } = fixture(t);
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
    assert.deepEqual(db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all().map(r => r.name), ['Member', 'WorkItem']);
    const p = host.project('A');
    for (const source of ['meeting','chat']) {
      const id = source === 'meeting' ? '1' : '2';
      p.create(id, source, 'ref', '原始材料');
      const check = column => {
        const row = p.get(id);
        assert.equal(row.column, column);
        assert.deepEqual(p[source]('ref'), [row]);
        assert.deepEqual(p.board()[column].find(r => r.itemId === id), row);
        if (row.executorId) assert.deepEqual(p.queue('取证').find(r => r.itemId === id), row);
        assert.deepEqual(host.home().filter(r => r.itemId === id), row.decision
          ? [{ projectId: 'A', itemId: id, decision: row.decision }] : []);
      };
      check('待安排');
      const lease = start(p, id);
      check('进行中');
      p.save(lease, '可核查的草稿');
      p.submit(lease);
      check('待你确认');
      p.review(id, '紫烟', 'pass');
      check('已完成');
      p.reject(id, '二次退回漏通知');
      check('待你确认');
    }
    assert.equal(db.prepare('SELECT count(*) AS n FROM WorkItem').get().n, 2);
  } finally {
    db.close();
  }
});

test('admission, permission withdrawal, dependency fences and duplicate windows', t => {
  const { host, file, now } = fixture(t);
  const p = host.project('A');
  const other = openBoard(file, ['A'], now);
  t.after(() => other.close());
  const q = other.project('A');
  p.create('42', 'meeting', '1', '修复');
  for (const id of ['44','45','46']) p.create(id, 'board', id, '复验', '42');
  assert.throws(() => p.confirm('44', '计算', 'r'), /dependency/);
  complete(p, '42');
  const offer = p.confirm('44', '计算', 'r');
  assert.equal(offer.inputRevision, p.get('42').revision);
  assert.deepEqual(q.confirm('44', '计算', 'r'), offer);
  assert.throws(() => q.confirm('44', '取证', 'r2'), /already assigned/);
  assert.equal(offer.acceptedAt, null);
  assert.throws(() => q.start('44', offer.assignmentId), /receipt missing/);
  assert.throws(() => q.accept('44', 'foreign'), /wrong assignment/);
  const accepted = p.accept('44', offer.assignmentId);
  assert.equal(accepted.column, '待安排');
  assert.equal(accepted.acceptedAt, now());
  q.setMember('计算', 'execute', false);
  assert.throws(() => p.start('44', offer.assignmentId), /permission/);
  assert.equal(p.get('44').fencingToken, 0);
  assert.equal(host.home()[0].decision, '重新选择执行者');
  q.setMember('计算', 'execute', true);
  const lease = start(p, '45', '计算');
  p.save(lease, '已检查');
  const submitted = start(p, '46', '计算');
  p.save(submitted, '已检查');
  p.submit(submitted);
  q.change('42', '三笔扩大到五笔');
  assert.equal(p.get('42').draft, '已核实 · 修复');
  assert.throws(() => p.start('44', offer.assignmentId), /dependency/);
  assert.throws(() => p.submit(lease), /dependency/);
  assert.throws(() => p.review('46', '紫烟', 'pass'), /dependency/);
  assert.equal(p.get('45').draft, '已检查');
});

test('self work and solo Fdeer never dispatch, create a workspace or re-enable 紫烟', t => {
  const f = fixture(t);
  const p = f.host.project('A');
  for (const bot of ['计算','取证']) p.setMember(bot, 'execute', false);
  p.setMember('紫烟', 'review', false);
  p.create('1', 'chat', 'a', '待指派');
  for (const bot of ['Fdeer','紫烟','取证']) {
    assert.throws(() => p.confirm('1', bot, 'r'), /permission/);
  }
  assert.equal(p.get('1').executorId, null);
  assert.equal(p.get('1').column, '待安排');
  p.create('2', 'board', 'b', '关键结论');
  const launches = [];
  const hook = createHook({ init(_, type) {
    if (type === 'WORKER' || type === 'PROCESSWRAP') launches.push(type);
  } });
  const contents = () => readdirSync(dirname(f.file)).sort();
  const before = contents();
  hook.enable();
  try {
    const { assignmentId } = p.confirm('2', 'self', 'mine');
    assert.deepEqual(f.host.home(), []);
    assert.throws(() => p.accept('2', assignmentId), /permission/);
    assert.throws(() => p.start('2', assignmentId), /permission/);
    assert.equal(p.startSelf('2').column, '进行中');
    p.submitSelf('2', '本人核对稿');
  } finally {
    hook.disable();
  }
  assert.deepEqual(launches, []);
  assert.deepEqual(contents(), before);
  assert.throws(() => p.review('2', 'self', 'pass'), /independent/);
  assert.throws(() => p.review('2', '紫烟', 'pass'), /permission/);
  const h = f.reopen();
  const q = h.project('A');
  q.recover();
  assert.equal(q.member('紫烟').enabled, 0);
  assert.deepEqual(h.home(), [{ projectId: 'A', itemId: '2', decision: '待独立审查' }]);
  assert.equal(q.get('2').fencingToken, 0);
  assert.equal(q.get('2').expires, null);
  for (const bot of ['self','Fdeer','取证','计算','紫烟']) assert.deepEqual(q.queue(bot), []);
  q.setMember('复核员', 'review', true);
  q.review('2', '复核员', 'pass');
  assert.equal(q.member('紫烟').enabled, 0);
  assert.deepEqual(h.home(), []);
});

test('project grants, same local IDs, foreign dependencies, stale writes and persistence errors', t => {
  const { host, file, now } = fixture(t);
  assert.throws(() => openBoard(file, 'AB'), /grants/);
  const limited = openBoard(file, ['B'], now);
  t.after(() => limited.close());
  for (const id of [undefined, '', 'A', 'C']) assert.throws(() => limited.project(id), /denied/);
  const b = limited.project('B');
  const a = host.project('A');
  for (const p of projects) host.project(p).create('1', 'meeting', 'm', title(p, 1));
  a.create('2', 'chat', 'c', '不可见');
  assert.deepEqual(b.chat('c'), []);
  assert.throws(() => b.create('3', 'chat', 'd', '非法依赖', '2'), /FOREIGN KEY/);
  const lease = start(a, '1');
  const other = start(b, '1');
  assert.throws(() => b.save(lease, '串写'), /project denied/);
  assert.throws(() => b.save({ ...lease, projectId: 'B' }, '串写'), /assignment/);
  b.save(other, '原稿');
  assert.throws(() => b.save(other, null), /NOT NULL/);
  assert.equal(b.get('1').draft, '原稿');
  a.fail(lease, '不可见的诊断');
  assert.deepEqual(limited.home(), []);
  assert.equal(b.meeting('m')[0].title, title('B', 1));
  assert.equal(b.queue('取证').length, 1);
  assert.throws(() => b.get('2'), /unavailable/);
});

test('an unspent approval cannot authorize a changed scope or a new lease', async t => {
  const f = fixture(t);
  const p = f.host.project('A');
  let sends = 0;
  const send = () => { sends++; return '#44'; };
  for (const id of ['1', '2']) {
    p.create(id, 'board', id, '三笔');
    const lease = start(p, id);
    p.save(lease, '三笔原稿');
    const { idempotencyKey: key } = p.requestWrite(lease);
    if (id === '1') {
      p.change(id, '扩大到五笔');
      assert.equal(p.get(id).decision, '确认需求变更');
    } else {
      f.sleep();
      assert.equal(p.recover(), 1);
      const fresh = p.start(id, lease.assignmentId);
      assert.notEqual(p.requestWrite(fresh).idempotencyKey, key);
      await assert.rejects(p.approveAndSend(fresh, key, send), /wrong approval/);
    }
    await assert.rejects(p.approveAndSend(lease, key, send), /stale/);
    assert.equal(p.get(id).draft, '三笔原稿');
  }
  assert.equal(sends, 0);
});

test('sleep during a durable intent, late receipt, manual reconciliation and no replay', async t => {
  const f = fixture(t);
  const p = f.host.project('A');
  p.create('1', 'board', '1', '外发');
  const lease = start(p, '1');
  p.save(lease, '唯一外发稿');
  const { idempotencyKey: key } = p.requestWrite(lease);
  assert.equal(f.host.home()[0].decision, '确认是否允许外发');
  assert.throws(() => p.save(lease, '偷换'), /stale/);
  let sent = 0;
  const remote = Promise.withResolvers();
  const send = () => { sent++; return remote.promise; };
  await assert.rejects(p.approveAndSend(lease, 'wrong', send), /wrong approval/);
  assert.equal(sent, 0);
  const pending = p.approveAndSend(lease, key, send);
  const second = openBoard(f.file, ['A'], f.now);
  t.after(() => second.close());
  const q = second.project('A');
  assert.equal(q.get('1').phase, 'sending');
  f.sleep();
  assert.equal(q.recover(), 1);
  remote.resolve('#44');
  assert.equal((await pending).phase, 'unknown');
  assert.equal(q.recover(), 0);
  await assert.rejects(q.approveAndSend(lease, key, send), /stale/);
  assert.equal(sent, 1);
  assert.throws(() => q.reconcile('1', 'other', '#44'), /reconciliation/);
  assert.equal(q.reconcile('1', key, '#44').externalId, '#44');
  assert.deepEqual(second.home(), []);
  assert.equal(q.get('1').phase, 'linked');
});

function seed(p, projectId) {
  for (let i = 1; i <= 12; i++) {
    const id = String(i);
    p.create(id, ['meeting','chat','board'][(i - 1) % 3], id, title(projectId, i));
    if (i === 4 || i === 5) {
      const { assignmentId } = p.confirm(id, '计算', id);
      if (i === 5) p.accept(id, assignmentId);
    } else if (i === 6) {
      p.confirm(id, 'self', id);
      p.startSelf(id);
    } else if (i === 7) {
      const lease = start(p, id);
      p.save(lease, title(projectId, i));
      p.submit(lease); // A reviewer is available. No FDE decision here.
    } else if (i >= 8) {
      complete(p, id);
    }
  }
}

async function parallelRuns({ host, file, now }) {
  const workers = [];
  try {
    for (const projectId of projects) {
      const p = host.project(projectId);
      for (const itemId of ['1','2']) {
        const bot = itemId === '1' ? '取证' : '计算';
        const { assignmentId } = p.confirm(itemId, bot, itemId);
        const worker = new Worker(new URL('./bot.mjs', import.meta.url), {
          workerData: { file, projectId, itemId, assignmentId, now: now() },
        });
        workers.push(worker);
      }
    }
    const ready = await Promise.all(workers.map(w => once(w, 'message')));
    const leases = {};
    for (const [lease] of ready) {
      const { projectId, itemId } = lease;
      const row = host.project(projectId).get(itemId);
      assert.equal(row.phase, 'running');
      assert.equal(row.draft, row.executorId + ' 核对稿 · ' + title(projectId, itemId));
      leases[projectId + itemId] = lease;
    }
    assert.equal(Object.keys(leases).length, 6);
    await Promise.all(workers.map(async worker => {
      const exit = once(worker, 'exit');
      worker.postMessage('close');
      assert.deepEqual(await exit, [0]);
    }));
    return leases;
  } finally {
    await Promise.all(workers.map(worker => worker.terminate()));
  }
}

function snapshot(host) {
  return projects.flatMap(projectId => {
    const board = host.project(projectId).board();
    assert.deepEqual(Object.keys(board), ['待安排','进行中','待你确认','已完成']);
    const rows = Object.values(board).flat();
    assert.equal(rows.length, 12);
    for (const row of rows) {
      assert.equal(row.projectId, projectId);
      assert.equal(row.title, title(projectId, row.itemId));
      if (row.draft) assert.ok(row.draft.includes(row.title));
    }
    return rows;
  });
}

// Independent oracle, including exact local IDs and human actions. No LIMIT 5.
const expected = [
  { projectId: 'A', itemId: '1', decision: '确认需求变更' },
  { projectId: 'B', itemId: '1', decision: '决定失败后如何继续' },
  { projectId: 'B', itemId: '2', decision: '确认客户退回处理' },
  { projectId: 'C', itemId: '1', decision: '裁决审查分歧' },
  { projectId: 'C', itemId: '2', decision: '结果待核对' },
];

test('three concurrent clients, five incidents, WAL reopen and timed Home localization', async t => {
  const f = fixture(t);
  for (const id of projects) seed(f.host.project(id), id);
  const leases = await parallelRuns(f);
  const [a, b, c] = projects.map(id => f.host.project(id));
  a.change('1', '核对范围从三笔扩大到五笔');
  assert.throws(() => a.submit(leases.A1), /stale/);
  b.fail(leases.B1, '取证失败，需要决定是否换来源');
  b.submit(leases.B2);
  b.review('2', '紫烟', 'pass');
  b.reject('2', '二次退回未通知，样本二');
  c.submit(leases.C1);
  assert.throws(() => c.review('1', '取证', 'pass'), /independent/);
  c.review('1', '紫烟', 'fail', '两套时钟不一致，请裁决');
  const { idempotencyKey: key } = c.requestWrite(leases.C2);
  const writes = [];
  const send = request => {
    writes.push(request);
    throw new Error('receipt lost');
  };
  await assert.rejects(c.approveAndSend(leases.C2, key, send), /receipt lost/);
  const drafts = host => snapshot(host).filter(r => r.draft)
    .map(r => [r.projectId, r.itemId, r.draft]).sort();
  const before = drafts(f.host);
  assert.equal(before.length, 24);
  f.sleep();
  const host = f.reopen();
  assert.deepEqual(projects.map(id => host.project(id).recover()), [1,0,0]);
  const resumed = host.project('A');
  assert.throws(() => resumed.save(leases.A2, '迟到稿'), /stale/);
  const lease = resumed.start('2', leases.A2.assignmentId);
  assert.ok(lease.fencingToken > leases.A2.fencingToken);
  assert.throws(() => resumed.save(leases.A2, '迟到稿'), /stale/);
  const unknown = host.project('C');
  assert.equal(unknown.get('2').phase, 'unknown');
  assert.throws(() => unknown.confirm('2', 'self', 'takeover'), /already assigned/);
  assert.throws(() => unknown.change('2', '改范围'), /change blocked/);
  assert.throws(() => unknown.start('2', leases.C2.assignmentId), /receipt missing/);
  await assert.rejects(unknown.approveAndSend(leases.C2, key, send), /stale/);
  assert.deepEqual(writes, [{ projectId: 'C', key, draft: unknown.get('2').draft }]);
  assert.deepEqual(drafts(host), before);
  const rows = snapshot(host);
  assert.equal(rows.length, 36);
  const counts = Object.values(Object.groupBy(rows, r => r.column)).map(group => group.length);
  assert.deepEqual(counts, [9,4,8,15]);
  const timings = [];
  for (let i = 0; i < 200; i++) {
    const startTime = performance.now();
    const actual = host.home();
    const elapsed = performance.now() - startTime;
    assert.deepEqual(actual, expected);
    assert.ok(elapsed < 30_000);
    timings.push(elapsed);
  }
  const first = timings[0];
  timings.sort((a,b) => a - b);
  const reduction = 100 * (1 - expected.length / rows.length);
  t.diagnostic(`projects=3 parallel=6 items=${rows.length} columns=${counts} drafts=${before.length}/${before.length} writes=${writes.length} replays=0`);
  t.diagnostic(`Home=${expected.length}/${rows.length} FP=0 FN=0 reduction=${reduction.toFixed(2)}% n=${timings.length} ms first=${first.toFixed(4)} p50=${timings[99].toFixed(4)} p95=${timings[189].toFixed(4)} max=${timings.at(-1).toFixed(4)}`);
  resumed.change('4', '新增第六项决策');
  assert.equal(host.home().length, 6);
  assert.deepEqual(host.home().filter(r => r.itemId !== '4'), expected);
});
