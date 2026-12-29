import { atomic, graph } from './graph.mjs';

function active(db, projectId, entityId) {
  const row = db.prepare(`SELECT * FROM person WHERE projectId=? AND entityId=? AND archived=0`)
    .get(projectId,entityId);
  if (!row) throw new Error('invalid active person');
  return row;
}

export function canReview(db, projectId, entityId) {
  const person = active(db,projectId,entityId);
  return person.external === 0 && person.role === 'fde';
}

export function sign(db, projectId, receiptId, criterion, signerId, contactId, signedAt) {
  return atomic(db, () => {
    const signer = active(db,projectId,signerId);
    const contact = active(db,projectId,contactId);
    if (!signer.external || signer.role !== 'decision_maker') throw new Error('not a client signer');
    const [item] = graph(db,projectId,{nodeId:criterion,validAt:signedAt,recordedAt:signedAt});
    if (item?.kind !== 'criterion') throw new Error('criterion not confirmed');
    db.prepare('INSERT INTO receipt VALUES (?,?,?,?,?,?,?,?)').run(projectId,receiptId,
      item.rev,signerId,signer.displayName,contactId,contact.displayName,signedAt);
  });
}

export function workList(db, projectId) {
  return db.prepare(`SELECT itemId,kind,ownerId,displayName,department,state FROM work
    LEFT JOIN person ON work.projectId=person.projectId AND ownerId=entityId
    WHERE work.projectId=? ORDER BY itemId`).all(projectId);
}

// A missing decision is not an explicit decision to unassign.
export function offboard(db, projectId, entityId, transfers = new Map()) {
  return atomic(db, () => {
    active(db,projectId,entityId);
    const pending = workList(db,projectId).filter(w => w.ownerId === entityId && w.state === 'open');
    if (transfers.size !== pending.length) throw new Error('incomplete handover');
    for (const {itemId} of pending) {
      if (!transfers.has(itemId)) throw new Error('incomplete handover');
      const owner = transfers.get(itemId);
      if (owner === entityId) throw new Error('self transfer');
      if (owner !== null) active(db,projectId,owner);
      db.prepare('UPDATE work SET ownerId=? WHERE projectId=? AND itemId=?')
        .run(owner,projectId,itemId);
    }
    db.prepare('UPDATE person SET archived=1 WHERE projectId=? AND entityId=?')
      .run(projectId,entityId);
  });
}
