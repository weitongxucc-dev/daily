import { notify } from './events.ts'
import { createHash, randomUUID } from 'node:crypto'
import { type DB, transaction } from '../db/index.ts'
import { check, fields, required } from '../errors.ts'
import { available, type Delivery, event, gate, independent, record } from './delivery-record.ts'

type Input = Record<string, unknown>
const proofFields: Record<string, string[]> = {
  online_software: ['mergeSha','testSha','mergeRef','testRef','tests','deployment','runtime','smoke'],
  offline_artifact: ['handover','install'],
  system_update: ['activeConfig','approval','rollbackPlan'],
  business_rule: ['ruleVersion','approval','businessConfirmation'],
  policy_process: ['approvedVersion','basis','businessConfirmation']
}

function validateProof(d: Delivery, item: Delivery['items'][number], proof: Input) {
  const keys = proofFields[item.kind]
  fields(proof, ['digest','ref', ...keys])
  gate(proof.digest === item.digest, '凭据与当前交付件不一致。')
  for (const key of ['ref', ...keys]) required(proof[key], '请补全本项生效凭据。')
  if (item.kind === 'offline_artifact') gate(proof.install === 'pass', '请先确认安装成功。')
  if (item.kind !== 'online_software') return
  gate(proof.tests === 'pass' && proof.smoke === 'pass' && proof.mergeRef !== proof.testRef && proof.mergeSha === proof.testSha &&
    /^[a-f0-9]{40}$/.test(String(proof.mergeSha)), '请核对合并版本、测试和上线检查。')
  const attempts = d.attempts.filter(a => a.itemId === item.itemId)
  if (attempts.length) {
    const test = item.latestTest
    gate(test?.sha === proof.mergeSha && test.total > 0 && test.passed === test.total &&
      attempts.some(a => a.action === 'integrate' && a.status === 'succeeded' && a.head === proof.mergeSha),
      '请先核对实际合并结果和最新测试。')
  }
}

function ready(d: Delivery) {
  gate(d.clauses.length && d.clauses.every(c => c.status === 'pass' && c.evidence && (!c.defect || c.greenRef)),
    '请先处理退回、环境阻塞和待复核条款。')
  gate(d.handovers.length && d.handovers.every(h => h.receipt && h.recipient), '请先完成各角色交接。')
  gate(d.items.length && d.items.every(i => i.proof), '请逐件补全生效凭据。')
  for (const i of d.items) validateProof(d, i, i.proof)
}

function digest(d: Delivery) {
  return createHash('sha256').update(JSON.stringify([d.deliveryId, d.version, d.artifactId, d.artifactVersion,
    d.issue, d.scope, d.clientId, d.items, d.clauses, d.handovers])).digest('hex')
}

function resetGates(db: DB, d: Delivery) {
  check(db.prepare("UPDATE delivery_packages SET stage='produced',manifestDigest=NULL WHERE deliveryId=?")
    .run(d.deliveryId).changes === 1)
}

function clause(db: DB, d: Delivery, input: Input) {
  const { clauseId, status, actorId, evidence, sample, result } = input
  fields(input, ['clauseId','status','actorId','evidence','sample','result','itemId'])
  const id = d.deliveryId, ref = required(evidence, '请填写核验依据。')
  const c = d.clauses.find(c => c.clauseId === clauseId)
  check(c)
  if (result === 'red') {
    gate(d.stale && c.status === 'return' && c.defect && !c.redRef && actorId === d.reviewerId &&
      status === 'return' && ref !== c.evidence, '请由独立复验人记录原版本的复现结果。')
    const test = d.items.find(i => i.itemId === c.defectItemId)?.latestTest
    if (d.attempts.some(a => a.itemId === c.defectItemId)) {
      gate(test && test.passed < test.total && test.reproduction, '请先在退回的版本上复现问题。')
    }
    check(db.prepare('UPDATE delivery_clauses SET redRef=?,redTotal=? WHERE deliveryId=? AND clauseId=?')
      .run(ref, test?.total ?? null, id, c.clauseId).changes === 1)
    return
  }
  available(db, d)
  check(['pass','return','env_blocked','needs_review'].includes(required(status)))
  if (status === 'return') {
    gate(actorId === d.clientId && ['verified','effective'].includes(d.stage), '请由客户核对当前试用版本。')
    const defect = required(sample, '请补充复现样本。')
    const itemId = input.itemId ?? (d.items.length === 1 ? d.items[0].itemId : undefined)
    check(d.items.some(i => i.itemId === itemId), '请指定退回的交付件。')
    check(db.prepare(`INSERT INTO work_item_transitions(projectId,itemId,actorId,decision,from_status,to_status,detail,decided_at)
      VALUES(?,?,?,'rejected','done','review',?,?)`).run(d.projectId, d.upstreamId, d.clientId,
        JSON.stringify({ deliveryId: id, clauseId, defect, ref }), Date.now()).changes === 1)
    // The same trigger also invalidates #44 when #42 is reopened outside delivery.
    check(db.prepare("UPDATE work_items SET status='review',decision_reason='rejected' WHERE projectId=? AND itemId=?")
      .run(d.projectId, d.upstreamId).changes === 1)
    check(db.prepare(`UPDATE delivery_clauses SET status='return',evidence=?,defect=?,defectItemId=?,
      redRef=NULL,redTotal=NULL,greenRef=NULL WHERE deliveryId=? AND clauseId=?`)
      .run(ref, defect, required(itemId), id, c.clauseId).changes === 1)
    return
  }
  gate(actorId === d.reviewerId || (actorId === d.clientId && status === 'env_blocked'), '请由独立复验人核对。')
  if (status === 'pass' && c.defect) {
    gate(c.redRef && result === 'green' && ref !== c.redRef, '请先复现问题，再核验修复结果。')
    if (c.redTotal) {
      const test = d.items.find(i => i.itemId === c.defectItemId)?.latestTest
      gate(test && test.total >= Number(c.redTotal) && test.passed === test.total, '请重新跑完修复后的全部检查。')
    }
  } else check(result === undefined)
  resetGates(db, d)
  check(db.prepare('UPDATE delivery_clauses SET status=?,evidence=?,greenRef=? WHERE deliveryId=? AND clauseId=?')
    .run(required(status), ref, result === 'green' ? ref : null, id, c.clauseId).changes === 1)
  const passed = !db.prepare("SELECT 1 FROM delivery_clauses WHERE deliveryId=? AND status<>'pass'").get(id)
  check(db.prepare('UPDATE work_items SET status=?,delivery_review=? WHERE itemId=?')
    .run(passed ? 'done' : 'todo', passed ? 'pass' : 'needs_review', d.reviewItemId).changes === 1)
}

function observe(db: DB, d: Delivery, input: Input) {
  fields(input, ['baseline','target','observed','evidence'])
  gate(d.frozenAt, '请先完成客户签收。')
  const { baseline, target, observed, evidence } = input
  check(typeof baseline === 'number' && typeof target === 'number' && Number.isFinite(baseline) &&
    Number.isFinite(target) && target !== baseline, '请提供可比较的基线和目标。')
  const first = db.prepare('SELECT baseline,target FROM delivery_outcomes WHERE deliveryId=? ORDER BY seq LIMIT 1')
    .get(d.deliveryId)
  gate(!first || (first.baseline === baseline && first.target === target), '请使用原定的基线与目标。')
  check(observed === undefined || (typeof observed === 'number' && Number.isFinite(observed)))
  const ref = evidence === undefined ? null : required(evidence)
  const direction = Math.sign(target - baseline)
  const state = observed === undefined ? 'pending_observation' : !ref ? 'insufficient_evidence'
    : observed === baseline ? 'unchanged' : (observed - baseline) * direction < 0 ? 'worsened'
    : (observed - target) * direction < 0 ? 'improved_below_target' : 'improved_on_target'
  check(db.prepare('INSERT INTO delivery_outcomes VALUES(NULL,?,?,?,?,?,?,?)')
    .run(d.deliveryId, state, baseline, target, observed ?? null, ref, Date.now()).changes === 1)
  return { deliveryId: d.deliveryId, state, stage: state === 'improved_on_target' ? 'improved' : 'signed' }
}

function advance(db: DB, d: Delivery, input: Input) {
  fields(input, ['stage','actorId','evidence'])
  const { stage, actorId } = input
  required(input.evidence)
  if (stage === 'rollback') {
    gate(actorId === 'fde' && ['verified','effective'].includes(d.stage), '当前无法回滚。')
    resetGates(db, d)
    db.prepare('UPDATE delivery_items SET proof=NULL WHERE deliveryId=?').run(d.deliveryId)
    return
  }
  ready(d)
  const stages = ['produced','accepted','verified','effective']
  gate(stage === stages[stages.indexOf(d.stage) + 1] && stage !== undefined, '请按顺序完成各项核验。')
  gate(actorId === (stage === 'effective' ? 'fde' : d.reviewerId), '请由对应负责人确认。')
  check(db.prepare('UPDATE delivery_packages SET stage=?,manifestDigest=? WHERE deliveryId=?')
    .run(required(stage), digest(d), d.deliveryId).changes === 1)
}

export function signable(db: DB, d: Delivery) {
  independent(db, d.projectId, d.reviewerId, d.authorId)
  available(db, d)
  gate(d.stage === 'effective' && digest(d) === d.manifestDigest, '请先核对当前版本和生效结果。')
  ready(d)
}

function sign(db: DB, d: Delivery, input: Input) {
  fields(input, ['source','signerId','manifestDigest','receipt'])
  const { source, signerId, manifestDigest, receipt } = input
  signable(db, d)
  gate(d.manifestDigest === manifestDigest, '请核对当前签收清单。')
  const client = source === 'client_in_person' || source === 'external_receipt'
  check(client || source === 'fde_recorded' || source === 'internal_acceptance')
  gate(signerId === (client ? d.clientId : 'fde'), '请核对签收人和凭据来源。')
  const now = Date.now()
  check(db.prepare('INSERT INTO delivery_signatures VALUES(?,?,?,?,?,?,?)')
    .run(randomUUID(), d.deliveryId, required(source), required(signerId), required(manifestDigest),
      required(receipt), now).changes === 1)
  if (client) check(db.prepare("UPDATE delivery_packages SET stage='signed',frozenAt=? WHERE deliveryId=?")
    .run(now, d.deliveryId).changes === 1)
}

export function updateDelivery(db: DB, projectId: string, id: string, action: string, input: Input) {
  return transaction(db, () => {
    const d = record(db, projectId, id)
    if (action === 'outcomes') {
      const result = observe(db, d, input)
      notify(db, { type: 'delivery.updated', projectId, deliveryId: id })
      return result
    }
    gate(!d.frozenAt, '已签收版本不可更改。')
    if (action === 'sign') {
      event(db, id, action, input)
      sign(db, d, input)
      return record(db, projectId, id)
    }
    if (action === 'clauses') {
      if (input.actorId !== d.clientId) independent(db, projectId, d.reviewerId, d.authorId)
      clause(db, d, input)
    } else {
      available(db, d)
      if (action === 'proofs') {
        fields(input, ['itemId','proof'])
        const item = d.items.find(i => i.itemId === input.itemId)
        check(item)
        validateProof(d, item, input.proof as Input)
        resetGates(db, d)
        check(db.prepare('UPDATE delivery_items SET proof=? WHERE deliveryId=? AND itemId=?')
          .run(JSON.stringify(input.proof), id, item.itemId).changes === 1)
      } else if (action === 'handovers') {
        fields(input, ['role','recipient','receipt'])
        resetGates(db, d)
        check(db.prepare('UPDATE delivery_handovers SET recipient=?,receipt=? WHERE deliveryId=? AND role=?')
          .run(required(input.recipient), required(input.receipt), id, required(input.role)).changes === 1)
      } else if (action === 'advance') {
        if (input.stage !== 'rollback') independent(db, projectId, d.reviewerId, d.authorId)
        advance(db, d, input)
      } else check(false)
    }
    event(db, id, action, input)
    return record(db, projectId, id)
  })
}
