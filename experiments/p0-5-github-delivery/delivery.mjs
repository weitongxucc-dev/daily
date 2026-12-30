import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { digest } from './git.mjs'

const software = kind => ['online_software', 'existing_repo'].includes(kind)
const criteria = ['AC1', 'AC2', 'AC3', 'AC4']
const present = value => typeof value === 'string' && value.trim().length > 0
function requireThat(ok, message) {
  if (!ok) throw Error(message)
}

function effective(item, proof, mergeSha) {
  if (!proof || proof.digest !== item.digest || !present(proof.ref)) return false
  switch (item.kind) {
    case 'online_software':
      return proof.sha === mergeSha && present(proof.deployment) && present(proof.runtime)
        && proof.smoke === 'pass' && proof.state === 'deployed'
    case 'existing_repo':
      return proof.sha === mergeSha && present(proof.environment) && proof.integration === 'pass'
    case 'offline_artifact':
      return present(proof.handover) && proof.install === 'pass'
    case 'controlled_config':
      return present(proof.activeConfig) && present(proof.approval) && present(proof.rollbackPlan)
    case 'policy_process':
      return present(proof.approvedVersion) && present(proof.basis) && present(proof.businessConfirmation)
    default: return false
  }
}

function fresh(version, previous) {
  return {
    version, stage: 0, task: { issue: 42, owner: 'dev' },
    review: { issue: 44, owner: 'reviewer', bound: previous?.version ?? null,
      stale: !!previous, status: previous ? 'needs_review' : 'pending' },
    ac: Object.fromEntries(criteria.map(id => [id, previous ? 'needs_recheck' : 'pending'])),
    outcome: '待观察'
  }
}

function at(state, stage) {
  requireThat(state.stage === stage, 'wrong stage')
}

function current(state) {
  const { review, version, ac } = state
  requireThat(!review.stale && review.bound === version && review.status === 'pass', 'needs_review')
  requireThat(criteria.every(id => ac[id] === 'pass'), 'unresolved AC')
}

function independent(state, actor) {
  requireThat(actor === state.review.owner && actor !== state.task.owner, 'independent reviewer required')
}

// One database per isolated delivery. Each event appends a complete snapshot,
// so reopening, rollback and sign-off never mutate historical receipts.
export class Delivery {
  #db
  #git

  constructor(path, git) {
    this.#git = git
    this.#db = new DatabaseSync(path)
    this.#db.exec(`
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS events (
        seq INTEGER PRIMARY KEY, version INTEGER, stage INTEGER, action TEXT,
        snapshot TEXT NOT NULL, recordedAt TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS attempts (
        version INTEGER, action TEXT, sha TEXT, status TEXT, PRIMARY KEY(version,action)
      );
    `)
    requireThat(this.#db.prepare('PRAGMA journal_mode').get().journal_mode === 'wal', 'WAL required')
  }

  close() { if (this.#db.isOpen) this.#db.close() }
  get state() {
    const row = this.#db.prepare('SELECT snapshot FROM events ORDER BY seq DESC LIMIT 1').get()
    return row ? JSON.parse(row.snapshot) : fresh(1)
  }

  attempts() { return this.#db.prepare('SELECT * FROM attempts ORDER BY rowid').all() }
  history() {
    return this.#db.prepare('SELECT * FROM events ORDER BY seq').all()
      .map(row => ({ ...row, snapshot: JSON.parse(row.snapshot) }))
  }

  #record(action, change) {
    this.#db.exec('BEGIN IMMEDIATE')
    try {
      const state = this.state
      const pending = this.#db.prepare("SELECT * FROM attempts WHERE status='unknown'").get()
      requireThat(!pending || action === 'receipt', 'unknown: manual reconciliation required')
      change(state, pending)
      this.#db.prepare('INSERT INTO events(version,stage,action,snapshot) VALUES(?,?,?,?)')
        .run(state.version, state.stage, action, JSON.stringify(state))
      this.#db.exec('COMMIT')
      return state
    } catch (error) {
      if (this.#db.isTransaction) this.#db.exec('ROLLBACK')
      throw error
    }
  }

  claim(actor) {
    return this.#record('claim #42', s => {
      at(s, 0)
      requireThat(actor === s.task.owner && !s.lease, 'branch unavailable')
      s.lease = randomUUID()
    }).lease
  }

  produce(actor, items, lease) {
    return this.#record('产出完成', s => {
      at(s, 0)
      requireThat(actor === s.task.owner, 'only original developer')
      requireThat(items.length && new Set(items.map(i => i.id)).size === items.length, 'invalid manifest')
      s.items = items.map(({ id, kind, content }) => {
        requireThat(present(id) && present(content) && (software(kind) ||
          ['controlled_config', 'policy_process', 'offline_artifact'].includes(kind)), 'invalid item')
        return { id, kind, digest: digest(content) }
      })
      if (s.rework) {
        requireThat(s.rework.previous.items.every(old =>
          s.items.some(item => item.id === old.id && item.kind === old.kind)), 'missing rework item')
      }
      const code = items.filter(i => software(i.kind))
      if (code.length) {
        requireThat(s.lease && lease === s.lease, 'branch unavailable')
        requireThat(code.every(i => i.content === code[0].content), 'one repository per experiment')
        s.change = this.#git.update(code[0].content, s.version)
      }
      delete s.lease
      s.stage = 1
    })
  }

  // Persist uncertainty BEFORE sending. A lost reply or process death leaves
  // the same durable fence. Only read-back of the intended SHA settles it.
  transfer(action) {
    const before = this.#record('start ' + action, s => {
      at(s, 1)
      requireThat(s.change && ['submit', 'merge'].includes(action), 'software only')
      requireThat(action === 'submit' ? !s.submitted : !s.mergeSha, 'already sent')
      if (action === 'merge') {
        requireThat(s.approved === s.change.head && s.branch?.sha === s.change.head
          && !s.branch.failed.length, 'branch checks or approval missing')
      }
      const sha = action === 'submit' ? s.change.head : this.#git.integrate(s.change)
      this.#db.prepare("INSERT INTO attempts VALUES(?,?,?,'unknown')").run(s.version, action, sha)
      s.intended = sha
    })
    this.#git.transfer(action, before.intended)
    return this.#record('receipt', (s, pending) => {
      requireThat(pending?.sha === before.intended && pending.action === action, 'receipt mismatch')
      this.#git.assertRemote(action, pending.sha)
      this.#db.prepare("UPDATE attempts SET status='succeeded' WHERE version=? AND action=?")
        .run(s.version, action)
      if (action === 'submit') s.submitted = pending.sha
      else s.mergeSha = pending.sha
      delete s.intended
    })
  }

  reproduce(actor) {
    return this.#record('reproduce #44', s => {
      independent(s, actor)
      at(s, 0)
      const sha = s.rework?.previous.mergeSha
      requireThat(sha, 'no earlier integration')
      s.reproduction = this.#git.check(sha, s.version)
    })
  }

  check(actor) {
    // An interrupted rerun must not leave the last green check eligible.
    const started = this.#record('start check #44', s => {
      independent(s, actor)
      at(s, 1)
      requireThat(s.submitted, 'unsubmitted')
      if (!s.mergeSha) delete s.approved
      delete s[s.mergeSha ? 'integrated' : 'branch']
      s.checkId = randomUUID()
    })
    const sha = started.mergeSha ?? started.submitted
    this.#git.assertRemote(started.mergeSha ? 'merge' : 'submit', sha)
    const result = this.#git.check(sha, started.version)
    return this.#record('check #44', s => {
      requireThat(s.checkId === started.checkId && result.sha === sha, 'superseded run')
      s[s.mergeSha ? 'integrated' : 'branch'] = result
      delete s.checkId
    })
  }

  approve(actor, head) {
    return this.#record('approve #44', s => {
      independent(s, actor)
      at(s, 1)
      requireThat(!s.mergeSha && s.branch && head === s.branch.sha && !s.branch.failed.length,
        'branch not green')
      s.approved = head
    })
  }

  #integrated(s) {
    if (!s.change) return
    requireThat(s.mergeSha && s.integrated?.sha === s.mergeSha && !s.integrated.failed.length,
      'merged regression required')
    this.#git.assertRemote('merge', s.mergeSha)
    this.#git.assertRemote('submit', s.change.head)
    requireThat(s.items.every(i => !software(i.kind) || i.digest === s.integrated.digest), 'artifact drift')
  }

  accept(actor, version, ac) {
    return this.#record('任务验收', s => {
      independent(s, actor)
      at(s, 1)
      requireThat(version === s.version && criteria.every(id => ac[id] === 'pass'), 'unresolved AC')
      this.#integrated(s)
      s.ac = { ...ac }
      Object.assign(s.review, { bound: version, stale: false, status: 'pass' })
      s.stage = 2
    })
  }

  verify(actor, reports) {
    return this.#record('制品核验', s => {
      independent(s, actor)
      at(s, 2)
      current(s)
      this.#integrated(s)
      for (const item of s.items) {
        const result = reports[item.id]
        requireThat(result?.digest === item.digest && result.verdict === 'pass' && present(result.ref),
          'missing verification: ' + item.id)
      }
      s.reports = reports
      s.packageId = randomUUID()
      s.manifestDigest = digest(JSON.stringify([s.version, s.items, s.mergeSha, s.ac, reports]))
      s.frozenAt = new Date().toISOString()
      s.stage = 3
    })
  }

  publish(actor, proofs) {
    return this.#record('正式生效', s => {
      at(s, 3)
      requireThat(actor === 'fde', 'approval required')
      current(s)
      this.#integrated(s)
      for (const item of s.items) {
        requireThat(effective(item, proofs[item.id], s.mergeSha), 'ineffective: ' + item.id)
      }
      s.proofs = proofs
      s.stage = 4
    })
  }

  rollback(ref) {
    return this.#record('rollback', s => {
      at(s, 4)
      requireThat(present(ref), 'rollback evidence required')
      s.rollback = ref
      delete s.proofs
      s.stage = 3
    })
  }

  sign(actor, source, manifestDigest, ref) {
    return this.#record('客户签收', s => {
      current(s)
      at(s, 4)
      this.#integrated(s)
      requireThat(actor === 'client' && ['client_in_person', 'external_written_receipt'].includes(source)
        && present(ref) && manifestDigest === s.manifestDigest, 'client confirmation required')
      requireThat(s.items.every(i => effective(i, s.proofs[i.id], s.mergeSha)), 'ineffective')
      s.signature = { actor, source, ref, manifestDigest, packageId: s.packageId, signedAt: new Date().toISOString() }
      s.stage = 5
    })
  }

  proxy(actor, ref) {
    return this.#record('FDE 代录', s => {
      at(s, 4)
      requireThat(actor === 'fde' && present(ref), 'proxy evidence required')
      s.proxy = { actor, source: 'fde_recorded_proxy', ref }
    })
  }

  observe({ before, after, target, ref }) {
    return this.#record('业务观察', s => {
      at(s, 5)
      requireThat([before, after, target].every(Number.isFinite) && target < before && present(ref),
        'measurement required')
      s.measurement = { before, after, target, ref }
      s.outcome = after > before ? '已恶化' : after === before ? '未改善'
        : after > target ? '已改善未达标' : '已改善且达标'
      if (after <= target) s.stage = 6
    })
  }

  reopen(actor, reason, defect, packageId) {
    return this.#record('reopen #42', s => {
      requireThat(present(reason) && s.stage >= 2, 'reopen requires reason and prior acceptance')
      if (actor === 'client') {
        requireThat([3, 4].includes(s.stage) && criteria.includes(defect?.ac) && present(defect.sample),
          'rejection requires AC and sample')
        requireThat(packageId === s.packageId, 'superseded package')
      } else requireThat(actor === 'fde' && !defect, 'unauthorized reopen')
      const previous = { version: s.version, packageId: s.packageId, mergeSha: s.mergeSha, items: s.items }
      const next = fresh(s.version + 1, previous)
      next.rework = { previous, actor, reason, defect, issue: 42, owner: s.task.owner }
      if (defect) next.ac[defect.ac] = 'rejected'
      for (const key of Object.keys(s)) delete s[key]
      Object.assign(s, next)
    })
  }
}
