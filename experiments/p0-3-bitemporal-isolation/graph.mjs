import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

export function createStore(path) {
  const db = new DatabaseSync(path);
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  for (const table of ['revision','support','evidence','receipt','edge','retired_edge','impact','dissent','audit']) {
    for (const op of ['UPDATE','DELETE']) {
      db.exec(`CREATE TRIGGER protect_${table}_${op} BEFORE ${op} ON ${table}
        BEGIN SELECT RAISE(ABORT,'immutable snapshot'); END`);
    }
  }
  return db;
}

export function atomic(db, action) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

// Resolve time first. Filtering status or matching FTS before this step resurrects stale rows.
const snapshot = `WITH ranked AS (
  SELECT r.*, e.kind, row_number() OVER (
    PARTITION BY r.nodeId ORDER BY recordedAt DESC, rev DESC
  ) AS pos FROM revision r JOIN entity e USING(projectId,nodeId)
  WHERE projectId=$projectId AND recordedAt<=$recordedAt AND validFrom<=$validAt
    AND (validTo IS NULL OR $validAt<validTo)
), visible AS (
  SELECT * FROM ranked WHERE pos=1 AND ($internal OR status='confirmed')
), links AS (
  SELECT edge.* FROM edge
  JOIN visible a ON a.nodeId=edge.src JOIN visible b ON b.nodeId=edge.dst
  WHERE edge.projectId=$projectId AND edge.recordedAt<=$recordedAt
    AND edge.validFrom<=$validAt AND (edge.validTo IS NULL OR $validAt<edge.validTo)
    AND NOT EXISTS (SELECT 1 FROM retired_edge x WHERE x.projectId=edge.projectId
      AND x.edgeId=edge.edgeId AND x.validTo<=$validAt AND x.recordedAt<=$recordedAt)
)`;

export function graph(db, projectId, {validAt=Date.now(), recordedAt=Date.now(),
  nodeId, query, internal=false} = {}) {
  const params = {projectId, validAt, recordedAt, internal:Number(internal)};
  let filter = '';
  if (nodeId !== undefined) {
    filter = 'WHERE nodeId=$nodeId';
    params.nodeId = nodeId;
  } else if (query !== undefined) {
    if (!query.trim() || query.includes('\0')) throw new Error('invalid query');
    if ([...query].length < 3) {
      filter = 'WHERE instr(title,$term)>0 OR instr(description,$term)>0';
      params.term = query;
    } else {
      filter = 'WHERE rev IN (SELECT rowid FROM search_index WHERE projectId=$projectId AND search_index MATCH $term)';
      params.term = '"' + query.replaceAll('"','""') + '"';
    }
  }
  const rows = db.prepare(`${snapshot}
    SELECT v.*,
      (SELECT json_group_array(json_object('ref',ref,'anchor',anchor,'sourceId',sourceId,
        'version',version)) FROM support JOIN evidence USING(projectId,ref,stance)
       WHERE projectId=v.projectId AND rev=v.rev) AS refs,
      (SELECT json_group_array(json_object('edgeId',edgeId,'src',src,'dst',dst,'relation',relation))
       FROM links WHERE src=v.nodeId OR dst=v.nodeId) AS edges
    FROM visible v ${filter} ORDER BY nodeId`).all(params);
  return rows.map(({pos, refs, edges, ...row}) => {
    const links = JSON.parse(edges);
    return {...row, evidenceRefs: JSON.parse(refs), links,
      ...(row.kind === 'criterion' && row.status === 'needs_review' ? {verdict:'needs_recheck'} : {}),
      conflictFlag: links.some(edge => edge.relation === 'conflicts_with')};
  });
}

// Host-only append inside a transaction. Old revisions and their evidence never change.
export function append(db, projectId, node, refs) {
  const {nodeId,title,description,status,validFrom,validTo=null,recordedAt,
    humanLocked=0,humanEdited=0,rev=null} = node;
  if (!refs.length) throw new Error('missing evidence');
  const {lastInsertRowid} = db.prepare(`INSERT INTO revision
    (projectId,nodeId,title,description,status,humanLocked,humanEdited,validFrom,validTo,recordedAt,supersedes)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(projectId,nodeId,title,description,status,humanLocked,humanEdited,
      validFrom,validTo,recordedAt,rev);
  for (const ref of refs) {
    const result = db.prepare(`INSERT INTO support SELECT projectId,?,ref,stance FROM evidence
      WHERE projectId=? AND ref=? AND recordedAt<=? AND stance IN ('quote','record')`)
      .run(lastInsertRowid,projectId,ref,recordedAt);
    if (!result.changes) throw new Error('unsupported evidence');
  }
  return lastInsertRowid;
}

export function updatePolicy(db, projectId, nodeId, ref, validFrom, recordedAt) {
  return atomic(db, () => {
    const rows = graph(db,projectId,{validAt:validFrom,recordedAt});
    const rule = rows.find(n => n.nodeId === nodeId && n.kind === 'rule');
    const next = db.prepare(`SELECT * FROM evidence WHERE projectId=? AND ref=?`).get(projectId,ref);
    if (!rule || !next || !rule.evidenceRefs.some(e =>
      e.sourceId === next.sourceId && e.version < next.version)) throw new Error('invalid policy change');
    const dependencies = rule.links.filter(e => e.dst === nodeId && e.relation === 'depends_on');
    const ids = new Set(dependencies.map(e => e.src));
    const affected = [rule, ...rows.filter(n => ids.has(n.nodeId))];
    let sourceRev;
    for (const row of affected) {
      const updated = {...row, validFrom, recordedAt, status:'needs_review'};
      let refs = row.evidenceRefs.map(e => e.ref);
      if (row === rule) {
        if (!row.humanLocked && !row.humanEdited) {
          updated.description = next.original;
          refs = row.evidenceRefs.filter(e => e.sourceId !== next.sourceId).map(e => e.ref);
        }
        refs.push(ref);
      }
      const rev = append(db,projectId,updated,refs);
      if (row === rule) sourceRev = rev;
      db.prepare('INSERT INTO impact VALUES (?,?,?)').run(projectId,sourceRev,rev);
    }
    for (const edge of dependencies) {
      db.prepare('INSERT INTO retired_edge VALUES (?,?,?,?)')
        .run(projectId,edge.edgeId,validFrom,recordedAt);
    }
    return affected.map(n => n.nodeId);
  });
}

export function humanEdit(db, projectId, nodeId, description, at, locked) {
  return atomic(db, () => {
    const [base] = graph(db,projectId,{nodeId,validAt:at,recordedAt:at});
    if (!base) throw new Error('missing confirmed node');
    return append(db,projectId,{...base,description,validFrom:at,recordedAt:at,
      humanEdited:1,humanLocked:Number(locked)},base.evidenceRefs.map(e => e.ref));
  });
}

export function propose(db, projectId, nodeId, proposalId, text, ref) {
  return atomic(db, () => {
    const [base] = graph(db,projectId,{nodeId});
    if (!base) throw new Error('missing confirmed node');
    db.prepare(`INSERT INTO proposal VALUES (?,?,?,?,?,?,'draft')`)
      .run(projectId,proposalId,base.rev,base.description,text,ref);
  });
}
