import { type DB, item, transaction } from '../db/index.ts'
import { check, fields, HostError, required } from '../errors.ts'

type Dependency = { projectId: string, dependsOnItemId: string,
  requiredArtifactId?: string, requiredArtifactVersion?: number }

// The scheduler and human acceptance both call this inside their write transaction.
// Re-read every ancestor. A still-completed intermediate item cannot mask a stale input.
export function verifyDependencies(db: DB, projectId: string, itemId: string) {
  const blocked = db.prepare(`WITH RECURSIVE inputs(id) AS (
    SELECT ? UNION SELECT d.dependsOnItemId FROM work_item_dependencies d
      JOIN inputs i ON d.itemId=i.id WHERE d.projectId=?
  )
  SELECT 1 FROM inputs i JOIN work_item_dependencies d ON d.itemId=i.id
    JOIN work_items w ON w.projectId=d.projectId AND w.itemId=d.dependsOnItemId
    WHERE d.projectId=? AND (w.itemId=? OR w.status<>'done' OR w.decision_reason IS NOT NULL OR
      (d.required_artifact_id IS NOT NULL AND NOT EXISTS(
        SELECT 1 FROM artifacts a JOIN runs r USING(projectId,runId)
        WHERE a.projectId=d.projectId AND a.artifactId=d.required_artifact_id
          AND a.version=d.required_artifact_version AND r.itemId=w.itemId AND r.status='completed'
          AND r.fencing_token=(SELECT max(fencing_token) FROM runs WHERE projectId=w.projectId AND itemId=w.itemId)
      ))) LIMIT 1`).get(itemId, projectId, projectId, itemId)
  if (blocked) throw new HostError('DEPENDENCY_BLOCKED', '请先核对上游工作和所需的成果版本。', 409)
}

export function planDependency(db: DB, itemId: string, input: Dependency) {
  fields(input, ['projectId','dependsOnItemId','requiredArtifactId','requiredArtifactVersion'])
  const { projectId, dependsOnItemId, requiredArtifactId, requiredArtifactVersion } = input
  check(itemId !== dependsOnItemId)
  if (requiredArtifactId !== undefined || requiredArtifactVersion !== undefined) {
    required(requiredArtifactId)
    check(Number.isSafeInteger(requiredArtifactVersion) && requiredArtifactVersion! > 0)
  }
  return transaction(db, () => {
    const target = item(db, projectId, itemId)
    check(target.status === 'todo', '请先将工作重新安排到待办。')
    item(db, projectId, dependsOnItemId)
    // Default to the latest output of the completed run. Manual work may have no artifact.
    const artifact = db.prepare(`SELECT a.artifactId,a.version FROM artifacts a JOIN runs r USING(projectId,runId)
      WHERE r.projectId=? AND r.itemId=? AND r.status='completed'
      ORDER BY r.fencing_token DESC,a.rowid DESC LIMIT 1`).get(projectId, dependsOnItemId)
    const id = requiredArtifactId ?? artifact?.artifactId ?? null
    const version = requiredArtifactVersion ?? artifact?.version ?? null
    if (id !== null) check(db.prepare(`SELECT 1 FROM artifacts a JOIN runs r USING(projectId,runId)
      WHERE a.projectId=? AND r.itemId=? AND a.artifactId=?`).get(projectId, dependsOnItemId, id))
    db.prepare(`INSERT INTO work_item_dependencies VALUES(?,?,?,?,?)
      ON CONFLICT(projectId,itemId,dependsOnItemId) DO UPDATE SET
      required_artifact_id=excluded.required_artifact_id,required_artifact_version=excluded.required_artifact_version`)
      .run(projectId, itemId, dependsOnItemId, id, version)
    verifyDependencies(db, projectId, itemId)
    return { projectId, itemId, dependsOnItemId, requiredArtifactId: id, requiredArtifactVersion: version }
  })
}
