import { type DB, transaction } from '../db/index.ts'
import { HostError } from '../errors.ts'
import { record } from './delivery-record.ts'
import { signable } from './delivery.ts'

// Never project free text, even names, evidence references and stakeholder IDs.
// Only database-constrained enums, ordinal numbers and receipt times leave this view.
export function portal(db: DB, projectId: string, id: string) {
  return transaction(db, () => {
    const p = record(db, projectId, id)
    let canSign = false
    if (p.stage === 'effective' && !p.stale) {
      try {
        signable(db, p)
        canSign = true
      } catch (error) {
        if (!(error instanceof HostError)) throw error
      }
    }
    const items = db.prepare(`SELECT row_number() OVER (ORDER BY itemId) position,kind,
      proof IS NOT NULL AS documented FROM delivery_items WHERE deliveryId=? ORDER BY itemId`).all(id)
    const clauses = db.prepare(`SELECT row_number() OVER (ORDER BY clauseId) position,status
      FROM delivery_clauses WHERE deliveryId=? ORDER BY clauseId`).all(id)
    const handovers = db.prepare(`SELECT count(*) total,count(receipt) completed FROM delivery_handovers
      WHERE deliveryId=?`).get(id)!
    const signature = db.prepare(`SELECT source,signedAt FROM delivery_signatures WHERE deliveryId=?
      AND source IN ('client_in_person','external_receipt')`).get(id) ?? null
    const outcome = db.prepare('SELECT state FROM delivery_outcomes WHERE deliveryId=? ORDER BY seq DESC LIMIT 1')
      .get(id)?.state ?? 'pending_observation'
    return { version: p.version, stage: outcome === 'improved_on_target' ? 'improved' : p.stage,
      stale: Boolean(p.stale), items, clauses, handovers, signature, outcome,
      canSign: canSign && !signature }
  }, 'read')
}
