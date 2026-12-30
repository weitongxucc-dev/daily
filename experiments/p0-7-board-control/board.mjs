import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
const columns = ['待安排', '进行中', '待你确认', '已完成'];
const decisions = {
  unknown: '结果待核对', approval: '确认是否允许外发', changed: '确认需求变更',
  rejected: '确认客户退回处理', disputed: '裁决审查分歧', failed: '决定失败后如何继续',
  independent: '待独立审查', permission: '重新选择执行者',
};

function requireState(condition, reason) {
  if (!condition) throw new Error(reason);
}

function validId(id) {
  return typeof id === 'string' && id.trim().length > 0 && !id.includes('\0');
}

// Home and project reads share the same decision rule. No title, evidence,
// draft, source text or client feedback crosses the project boundary.
const decisionSQL = `CASE
  WHEN phase IN ('unknown','approval','changed','rejected','disputed','failed') THEN phase
  WHEN phase='submitted' AND NOT EXISTS(
    SELECT 1 FROM Member m WHERE m.projectId=w.projectId AND m.role='review'
      AND m.enabled=1 AND m.botId<>w.executorId) THEN 'independent'
  WHEN phase IN ('offered','accepted','running') AND executorId<>'self' AND NOT EXISTS(
    SELECT 1 FROM Member m WHERE m.projectId=w.projectId AND m.role='execute'
      AND m.enabled=1 AND m.botId=w.executorId) THEN 'permission'
END`;

function projectRow(row) {
  const { phase, decision } = row;
  let column = '待你确认';
  if (['open','offered','accepted'].includes(phase)) column = '待安排';
  if (['running','manual','sending','linked'].includes(phase)) column = '进行中';
  if (phase === 'done') column = '已完成';
  return { ...row, column, decision: decisions[decision] ?? null };
}

export function openBoard(file, grantedProjects, now = Date.now) {
  requireState(Array.isArray(grantedProjects), 'explicit project grants required');
  const grants = [...new Set(grantedProjects)];
  requireState(grants.length && grants.every(validId), 'explicit project grants required');
  const db = new DatabaseSync(file);
  requireState(db.prepare('PRAGMA journal_mode=WAL').get().journal_mode === 'wal', 'WAL required');
  db.exec(schema);
  const home = db.prepare(`SELECT projectId,itemId,decision FROM (
    SELECT projectId,itemId,${decisionSQL} AS decision FROM WorkItem w
    WHERE projectId IN (${grants.map(() => '?').join(',')})
  ) WHERE decision IS NOT NULL ORDER BY projectId,itemId`);
  return {
    close: () => db.close(),
    home: () => home.all(...grants).map(({ projectId, itemId, decision }) =>
      ({ projectId, itemId, decision: decisions[decision] })),
    project(projectId) {
      requireState(grants.includes(projectId), 'project denied');
      return projectScope(db, projectId, now);
    },
  };
}

function projectScope(db, projectId, now) {
  const rows = (filter = '1', ...args) => db.prepare(`
    SELECT w.*, ${decisionSQL} AS decision FROM WorkItem w
    WHERE w.projectId=? AND ${filter} ORDER BY w.itemId
  `).all(projectId, ...args).map(projectRow);

  function get(id) {
    const [row] = rows('itemId=?', id);
    requireState(row, 'item unavailable');
    return row;
  }

  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }

  // All patch keys below are internal constants, never caller input.
  function update(id, patch) {
    const assignments = Object.keys(patch).map(key => key + '=?').join(',');
    const result = db.prepare(`UPDATE WorkItem SET ${assignments} WHERE projectId=? AND itemId=?`)
      .run(...Object.values(patch), projectId, id);
    requireState(result.changes === 1, 'update failed');
    return get(id);
  }

  const member = botId => db.prepare(
    'SELECT role,enabled FROM Member WHERE projectId=? AND botId=?'
  ).get(projectId, botId);

  function authorize(botId, role) {
    const bot = member(botId);
    requireState(bot?.enabled && bot.role === role, 'permission denied');
  }

  function dependency(row) {
    if (row.dependencyId === null) return null;
    const upstream = get(row.dependencyId);
    requireState(upstream.phase === 'done' &&
      (row.inputRevision === null || row.inputRevision === upstream.revision), 'dependency stale');
    return upstream.revision;
  }

  function assigned(id, assignmentId) {
    const row = get(id);
    requireState(assignmentId && assignmentId === row.assignmentId, 'wrong assignment');
    authorize(row.executorId, 'execute');
    dependency(row);
    return row;
  }

  function active(lease, phase = 'running') {
    requireState(lease.projectId === projectId, 'project denied');
    const row = assigned(lease.itemId, lease.assignmentId);
    requireState(row.phase === phase && row.fencingToken === lease.fencingToken &&
      row.expires > now(), 'stale lease');
    return row;
  }

  return {
    get, member,
    meeting: sourceId => rows("source='meeting' AND sourceId=?", sourceId),
    chat: sourceId => rows("source='chat' AND sourceId=?", sourceId),
    queue: botId => rows("executorId=? AND executorId<>'self'", botId),
    board() {
      const board = Object.fromEntries(columns.map(column => [column, []]));
      for (const row of rows()) board[row.column].push(row);
      return board;
    },
    setMember(botId, role, enabled) {
      requireState(validId(botId) && !['self','Fdeer'].includes(botId) &&
        typeof enabled === 'boolean', 'invalid member');
      db.prepare(`INSERT INTO Member VALUES (?,?,?,?)
        ON CONFLICT(projectId,botId) DO UPDATE SET role=excluded.role,enabled=excluded.enabled`)
        .run(projectId, botId, role, Number(enabled));
    },
    create(itemId, source, sourceId, title, dependencyId = null) {
      requireState(validId(itemId) && validId(sourceId), 'missing reference');
      db.prepare(`INSERT INTO WorkItem(projectId,itemId,source,sourceId,title,dependencyId)
        VALUES (?,?,?,?,?,?)`).run(projectId, itemId, source, sourceId, title, dependencyId);
      return get(itemId);
    },
    confirm(id, executorId, requestId) {
      return transaction(() => {
        const row = get(id);
        requireState(validId(requestId), 'missing request');
        if (row.requestId === requestId && row.executorId === executorId) return row;
        requireState(row.phase === 'open', 'already assigned');
        const inputRevision = dependency(row);
        if (executorId !== 'self') authorize(executorId, 'execute');
        return update(id, { phase: 'offered', executorId, requestId,
          assignmentId: randomUUID(), inputRevision });
      });
    },
    accept(id, assignmentId) {
      return transaction(() => {
        const row = assigned(id, assignmentId);
        requireState(row.phase === 'offered', 'not offered');
        return update(id, { phase: 'accepted', acceptedAt: now() });
      });
    },
    start(id, assignmentId) {
      return transaction(() => {
        const row = assigned(id, assignmentId);
        requireState(row.phase === 'accepted' && row.acceptedAt !== null, 'receipt missing');
        const fencingToken = row.fencingToken + 1;
        update(id, { phase: 'running', fencingToken, expires: now() + 60_000 });
        return { projectId, itemId: id, assignmentId, fencingToken };
      });
    },
    startSelf(id) {
      return transaction(() => {
        const row = get(id);
        requireState(row.executorId === 'self' && row.phase === 'offered', 'not assigned to self');
        dependency(row);
        return update(id, { phase: 'manual', acceptedAt: now() });
      });
    },
    save(lease, draft) {
      return transaction(() => {
        const row = active(lease);
        return update(row.itemId, { draft, revision: row.revision + 1 });
      });
    },
    fail(lease, detail) {
      return transaction(() => update(active(lease).itemId, { phase: 'failed', detail, expires: null }));
    },
    submit(lease) {
      return transaction(() => {
        const row = active(lease);
        requireState(row.draft.trim(), 'no evidence');
        return update(row.itemId, { phase: 'submitted', expires: null });
      });
    },
    submitSelf(id, draft) {
      return transaction(() => {
        const row = get(id);
        requireState(row.phase === 'manual' && draft.trim(), 'missing manual result');
        dependency(row);
        return update(id, { phase: 'submitted', draft, revision: row.revision + 1 });
      });
    },
    review(id, reviewerId, verdict, detail = null) {
      return transaction(() => {
        const row = get(id);
        requireState(row.phase === 'submitted' && reviewerId !== row.executorId, 'independent review required');
        authorize(reviewerId, 'review');
        dependency(row);
        requireState(verdict === 'pass' || (verdict === 'fail' && validId(detail)), 'invalid verdict');
        return update(id, { phase: verdict === 'pass' ? 'done' : 'disputed', reviewerId, detail });
      });
    },
    change(id, detail) {
      return transaction(() => {
        const row = get(id);
        requireState(['offered','accepted','running','submitted','done','approval'].includes(row.phase)
          && validId(detail), 'change blocked');
        return update(id, { phase: 'changed', expires: null, idempotencyKey: null, detail });
      });
    },
    reject(id, detail) {
      return transaction(() => {
        requireState(get(id).phase === 'done' && validId(detail), 'client feedback required');
        return update(id, { phase: 'rejected', detail });
      });
    },
    // The experiment has one external action: publish the exact saved draft.
    // Freeze it until the operator elects to send. No network call in a transaction.
    requestWrite(lease) {
      return transaction(() => {
        const row = active(lease);
        requireState(row.draft.trim(), 'empty draft');
        return update(row.itemId, { phase: 'approval', idempotencyKey: randomUUID() });
      });
    },
    async approveAndSend(lease, key, send) {
      const intent = transaction(() => {
        const row = active(lease, 'approval');
        requireState(key === row.idempotencyKey, 'wrong approval');
        return update(row.itemId, { phase: 'sending' });
      });
      const settle = externalId => transaction(() => {
        const row = get(intent.itemId);
        if (row.phase !== 'sending' || row.idempotencyKey !== key) return row;
        return update(row.itemId, { phase: externalId ? 'linked' : 'unknown', externalId, expires: null });
      });
      let receipt;
      try {
        receipt = await send({ projectId, key, draft: intent.draft });
      } catch (error) {
        settle(null);
        throw error;
      }
      return settle(validId(receipt) ? receipt : null);
    },
    reconcile(id, key, externalId) {
      return transaction(() => {
        const row = get(id);
        requireState(row.phase === 'unknown' && key === row.idempotencyKey &&
          validId(externalId), 'manual reconciliation required');
        return update(id, { phase: 'linked', externalId });
      });
    },
    recover() {
      return transaction(() => {
        const expired = rows('expires<=?', now());
        for (const row of expired) {
          // Requeue only local work. An unspent approval must be requested afresh.
          const sent = row.phase === 'sending';
          update(row.itemId, { phase: sent ? 'unknown' : 'accepted', expires: null,
            fencingToken: row.fencingToken + 1, idempotencyKey: sent ? row.idempotencyKey : null });
        }
        return expired.length;
      });
    },
  };
}
