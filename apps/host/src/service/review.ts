import { randomUUID } from 'node:crypto'
import { type DB, bot, membership, project, transaction } from '../db/index.ts'
import { check, denied, fields, HostError, required } from '../errors.ts'

type Check = { item: string, status: 'verified' | 'conflict' | 'insufficient' | 'uncovered', evidenceRefs: string[] }
type Review = { artifactId: string, targetArtifactVersion: number, reviewerId: string, checks: Check[] }

export function reviews(db: DB, projectId: string) {
  return db.prepare(`SELECT verdictId,projectId,artifactId,targetArtifactVersion,reviewerId,
    author_bot_id authorBotId,checks,verdict FROM reviews WHERE projectId=? ORDER BY rowid`)
    .all(project(db, projectId)).map(row => ({ ...row, verdictId: row.verdictId, checks: JSON.parse(String(row.checks)) }))
}

export function submitReview(db: DB, projectId: string, input: Review) {
  fields(input, ['artifactId','targetArtifactVersion','reviewerId','checks'])
  const { artifactId, targetArtifactVersion, reviewerId, checks } = input
  check(Number.isSafeInteger(targetArtifactVersion) && targetArtifactVersion > 0)
  check(Array.isArray(checks))
  for (const entry of checks) {
    fields(entry, ['item','status','evidenceRefs'])
    required(entry.item)
    check(['verified','conflict','insufficient','uncovered'].includes(entry.status))
    check(Array.isArray(entry.evidenceRefs))
    for (const ref of entry.evidenceRefs) required(ref)
  }
  return transaction(db, () => {
    const author = db.prepare(`SELECT r.botId FROM artifacts a JOIN runs r USING(projectId,runId)
      WHERE a.projectId=? AND a.artifactId=? AND a.version=?`)
      .get(required(projectId), required(artifactId), targetArtifactVersion) ?? denied()
    if (author.botId === reviewerId) throw new HostError('SELF_REVIEW', '请由另一位助手复核。', 409)
    membership(db, projectId, reviewerId)
    if (!bot(db, reviewerId).active) denied()
    const verdict = checks.length && checks.every(c => c.status === 'verified' && c.evidenceRefs.length)
      ? 'approved' : 'needs_review'
    const verdictId = randomUUID()
    const result = db.prepare(`INSERT INTO reviews(verdictId,projectId,artifactId,targetArtifactVersion,
      reviewer_id,author_bot_id,checks,verdict) VALUES(?,?,?,?,?,?,?,?)`)
      .run(verdictId, projectId, artifactId, targetArtifactVersion, reviewerId, author.botId, JSON.stringify(checks), verdict)
    check(result.changes === 1)
    return { ...input, projectId, verdictId, authorBotId: author.botId, verdict }
  })
}
