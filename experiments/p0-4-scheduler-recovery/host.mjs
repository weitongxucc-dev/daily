import { DatabaseSync } from 'node:sqlite';
import * as A from './A.mjs';
import * as B from './B.mjs';
import * as C from './C.mjs';
import { exchange } from './http.mjs';

const routes = { A, B, C };
const ttl = 60_000;

export class Host {
  constructor(file, now = Date.now) {
    this.now = now;
    this.db = new DatabaseSync(file);
    if (this.db.prepare('PRAGMA journal_mode=WAL').get().journal_mode !== 'wal') {
      throw new Error('WAL unavailable');
    }
    this.db.exec(`
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS runs(
        id TEXT PRIMARY KEY, route TEXT NOT NULL, status TEXT NOT NULL,
        fencingToken INTEGER NOT NULL, expires INTEGER, checkpoint TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS ToolAttempt(
        runId TEXT PRIMARY KEY REFERENCES runs, idempotencyKey TEXT UNIQUE NOT NULL,
        status TEXT NOT NULL, receipt TEXT);
      CREATE TABLE IF NOT EXISTS audit(
        id TEXT, stale INTEGER, current INTEGER, submission TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS inbox(deliveryId TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS cursor(singleton INTEGER PRIMARY KEY CHECK(singleton=1), seq INTEGER, etag TEXT);
      INSERT OR IGNORE INTO cursor VALUES (1,0,NULL);
    `);
  }

  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      throw error;
    }
  }

  start(id, route, budget) {
    const checkpoint = JSON.stringify(routes[route].initial(budget));
    this.db.prepare("INSERT INTO runs VALUES (?,?,'active',1,?,?)")
      .run(id, route, this.now() + ttl, checkpoint);
    return { id, fencingToken: 1 };
  }

  read(id) {
    const row = this.db.prepare('SELECT * FROM runs WHERE id=?').get(id);
    if (!row) throw new Error('Missing run');
    row.checkpoint = JSON.parse(row.checkpoint);
    return row;
  }

  attempt(id) {
    return this.db.prepare('SELECT * FROM ToolAttempt WHERE runId=?').get(id);
  }

  #save(run) {
    const expires = ['active', 'sending'].includes(run.status) ? this.now() + ttl : null;
    const changed = this.db.prepare(`UPDATE runs SET status=?, fencingToken=?, expires=?, checkpoint=?
      WHERE id=?`).run(run.status, run.fencingToken, expires, JSON.stringify(run.checkpoint), run.id);
    if (changed.changes !== 1) throw new Error('Checkpoint not saved');
    return run.status;
  }

  // Called only under BEGIN IMMEDIATE. Invalidate the writer and settle any open intent together.
  #revoke(run, status) {
    if (run.status === 'sending') this.#settle(run.id, 'unknown', null);
    run.status = status;
    run.fencingToken++;
    return this.#save(run);
  }

  intervene(id, action, manual) {
    return this.transaction(() => {
      const run = this.read(id);
      if (action === 'continue' && run.status === 'paused') {
        const attempt = this.attempt(id);
        if (attempt && attempt.status !== 'succeeded') throw new Error('Reconciliation required');
        const next = run.checkpoint.pausedFrom ?? 'active';
        delete run.checkpoint.pausedFrom;
        this.#revoke(run, next);
        return { id, fencingToken: run.fencingToken };
      }
      if (!['paused', 'stopped', 'takeover', 'replace'].includes(action) ||
          !['active', 'waiting', 'sending', 'budget_paused'].includes(run.status)) {
        throw new Error('Invalid intervention');
      }
      if (action === 'takeover') run.checkpoint.manual = manual;
      if (action === 'replace' && run.status !== 'active') throw new Error('Cannot replace');
      if (action === 'paused' && ['waiting', 'budget_paused'].includes(run.status)) {
        run.checkpoint.pausedFrom = run.status;
      }
      this.#revoke(run, action === 'replace' ? 'active' : action);
      return { id, fencingToken: run.fencingToken };
    });
  }

  // Single host startup, after the previous process is confirmed dead.
  recover() {
    this.transaction(() => {
      for (const { id } of this.db.prepare("SELECT id FROM runs WHERE status IN ('sending','active')").all()) {
        const run = this.read(id);
        this.#revoke(run, run.status === 'sending' ? 'reconcile' : 'paused');
      }
    });
  }

  wake() {
    return this.transaction(() => {
      const expired = this.db.prepare('SELECT id FROM runs WHERE expires <= ?').all(this.now());
      for (const { id } of expired) this.#revoke(this.read(id), 'paused');
      return expired.length;
    });
  }

  #guarded(lease, submission, apply) {
    const result = this.transaction(() => {
      const run = this.read(lease.id);
      if (run.expires !== null && run.expires <= this.now()) this.#revoke(run, 'paused');
      if (run.fencingToken !== lease.fencingToken) {
        this.db.prepare('INSERT INTO audit VALUES (?,?,?,?,?)')
          .run(run.id, lease.fencingToken, run.fencingToken, JSON.stringify(submission), this.now());
        return 'stale';
      }
      return apply(run);
    });
    // The rejection must not roll back the audit.
    if (result === 'stale') throw new Error('Stale lease');
    return result;
  }

  #settle(id, status, receipt) {
    const update = this.db.prepare("UPDATE ToolAttempt SET status=?,receipt=? WHERE runId=? AND status='pending'");
    if (update.run(status, receipt, id).changes !== 1) throw new Error('Missing pending intent');
  }

  async tick({ id, fencingToken }, { text = 'BX-0681', resume, port, timeout } = {}) {
    const lease = { id, fencingToken };
    const intent = this.#guarded(lease, { text, resume }, run => {
      if (resume !== undefined) {
        if (run.status !== 'waiting' || resume !== true) throw new Error('Invalid resume');
      } else if (run.status !== 'active') {
        return null;
      }
      const state = run.checkpoint;
      run.status = routes[run.route].step(state, { text, resume });
      this.#save(run);
      if (run.status !== 'sending') return null;
      if (!state.approved || !state.review.verified || state.review.version !== state.draft.version) {
        throw new Error('Missing approval');
      }
      const key = run.id + ':publish:v' + state.draft.version;
      this.db.prepare("INSERT INTO ToolAttempt VALUES (?,?,'pending',NULL)").run(run.id, key);
      return { key, body: JSON.stringify(state.draft) };
    });
    if (!intent) return this.read(lease.id).status;

    // No transaction across I/O. Never retry, including on a missing or malformed receipt.
    let receipt = null;
    let failure;
    try {
      const res = await exchange(port, '/publish', { 'Idempotency-Key': intent.key }, intent.body, timeout);
      if (res.status !== 201 || res.data !== intent.key) throw new Error('Unconfirmed write');
      receipt = res.data;
    } catch (error) {
      failure = error;
    }
    const status = this.#guarded(lease, { receipt }, run => {
      if (run.status !== 'sending') throw new Error('Unexpected receipt');
      if (failure) return this.#revoke(run, 'reconcile');
      this.#settle(run.id, 'succeeded', receipt);
      run.checkpoint.receipt = receipt;
      run.status = 'active';
      return this.#save(run);
    });
    if (failure) throw failure;
    return status;
  }
}
