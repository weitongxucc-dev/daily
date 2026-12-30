import { createHash } from 'node:crypto'
import type { Host } from '../src/service/host.ts'
import { decide } from '../src/service/board.ts'
import { updateDelivery } from '../src/service/delivery.ts'
import { type Delivery, record } from '../src/service/delivery-record.ts'
import type { DB } from '../src/db/index.ts'

export const reviewerId = 'zhiwei', clientId = '周总'
export const privateText = '内部轨迹 terminal diff 旁白 prompt Bot讨论 cost /Users/private C:\\secret'
export const digest = (source: string) => createHash('sha256').update(source).digest('hex')

export function manifest(upstreamId: string, source = '交接手册', software = false) {
  const items = software ? ['online_software','offline_artifact','system_update','business_rule','policy_process']
    : ['offline_artifact']
  return { upstreamId, sourceItemId: upstreamId, reviewerId, clientId, issue: 'H-07 · BX-0681 提醒延迟', scope: 'S-01',
    items: items.map(kind => ({ itemId: kind, kind, digest: digest(kind === items[0] ? source : kind) })),
    clauses: ['60秒送达','重放不重发，二次退单不漏发','最多重试两次','授权后补发'].map((criterion, i) =>
      ({ criterion, clauseId: 'AC' + (i + 1) })), roles: ['业务','运维'] }
}

export function human(db: DB, projectId: string, itemId: string, decision: string) {
  return decide(db, itemId, { projectId, actor: 'human', decision, detail: '实测并核对交付件' })
}

export async function produce(host: Host, projectId: string, itemId: string) {
  host.patchBot(reviewerId, { active: true })
  host.patchBot(reviewerId, { projectId, member: true })
  await host.run(projectId, itemId)
  human(host.db, projectId, itemId, 'verify')
  human(host.db, projectId, itemId, 'accept')
}

export function proofFor(kind: string, digest: string, sha?: string) {
  const proof: Record<string, object> = {
    online_software: { mergeSha: sha, testSha: sha, mergeRef: '合并回读', testRef: '测试报告',
      tests: 'pass', deployment: '发布记录', runtime: '运行回读', smoke: 'pass' },
    offline_artifact: { handover: '签领单', install: 'pass' },
    system_update: { activeConfig: '运行配置', approval: '变更批准', rollbackPlan: '回退说明' },
    business_rule: { ruleVersion: '规则二', approval: '主管审批', businessConfirmation: '财务确认' },
    policy_process: { approvedVersion: '制度二', basis: '内控要求', businessConfirmation: '业务确认' }
  }
  return { ref: privateText, digest, ...proof[kind] }
}

export const confirm = (stage: string) => ({ stage, actorId: stage === 'effective' ? 'fde' : reviewerId, evidence: '核验报告' })
export const returned = { clauseId: 'AC2', actorId: clientId, status: 'return', sample: 'RET-02', evidence: '同单二次退单未送达' }
export const sign = (d: Delivery) => ({ source: 'client_in_person', signerId: clientId, manifestDigest: d.manifestDigest,
  receipt: privateText })

export function actions(db: DB, d: Delivery) {
  const read = () => record(db, d.projectId, d.deliveryId)
  const change = (action: string, data: Record<string, unknown>) => updateDelivery(db, d.projectId, d.deliveryId, action, data)
  const proofs = (sha?: string) => {
    for (const i of d.items) change('proofs', { itemId: i.itemId, proof: proofFor(i.kind, i.digest, sha) })
  }
  const pass = () => {
    for (const c of d.clauses) change('clauses', { clauseId: c.clauseId, status: 'pass', actorId: reviewerId,
      evidence: c.defect ? '7/7' : privateText, ...(c.defect ? { result: 'green' } : {}) })
  }
  const handover = () => {
    for (const h of d.handovers) change('handovers', { role: h.role, recipient: '接手人', receipt: privateText })
  }
  const advance = () => {
    for (const stage of ['accepted','verified','effective']) change('advance', confirm(stage))
    return read()
  }
  function complete(sha?: string) {
    proofs(sha)
    pass()
    handover()
    return advance()
  }
  return { read, change, proofs, pass, handover, advance, complete }
}
