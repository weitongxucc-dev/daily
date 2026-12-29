import { randomUUID } from 'node:crypto'
import { Ledger, Refusal, requireThat } from './ledger.mjs'
import { tools, validate } from './tools.mjs'

const escalations = new Set(['hop_limit', 'deadlock', 'peer_out_of_scope',
  'evidence_out_of_scope', 'inbox_out_of_scope'])

export class Mail extends Ledger {
  call(sessionId, name, args) {
    const start = Date.now()
    const result = this.transaction(() => {
      const actor = this.session(sessionId)
      const parent = this.one("SELECT * FROM mail WHERE projectId=? AND recipient=? AND status='sent'",
        actor.projectId, sessionId)
      if (parent) {
        const granted = JSON.parse(parent.capabilitySnapshot).mcpGrants
        actor.capabilitySnapshot.mcpGrants = actor.capabilitySnapshot.mcpGrants.filter(g => granted.includes(g))
      }
      const tool = tools.find(t => t.name === name)
      this.db.exec('SAVEPOINT action')
      try {
        requireThat(tool, 'unknown_tool')
        requireThat(actor.capabilitySnapshot.mcpGrants.includes(name), 'access_denied')
        validate(tool.inputSchema, args)
        const output = this.perform(actor, parent, name, args)
        this.trace(actor, name, output.status ?? output.ref ?? output.id ?? 'read',
          output.messageId ?? parent?.messageId, 'done', start)
        return output
      } catch (error) {
        if (!(error instanceof Refusal)) throw error
        this.db.exec('ROLLBACK TO action')
        if (escalations.has(error.message)) this.escalate(actor, error.message)
        this.trace(actor, tool?.name ?? 'unknown_tool', error.message, parent?.messageId, 'error', start)
        return error
      }
    })
    // Domain refusals must commit their audit, persistence errors must escape.
    if (result instanceof Refusal) throw result
    return result
  }

  escalate(actor, reason) {
    // One active chain per project. Release every waiter, leaving no orphan wait.
    const { projectId } = actor
    this.write(`UPDATE sessions SET status='needs_fde' WHERE projectId=?
      AND (status IN ('waiting_for_peer','running') OR sessionId=?)`, projectId, actor.sessionId)
    for (const row of this.rows(`UPDATE mail SET status='escalated'
      WHERE projectId=? AND status='sent' RETURNING messageId`, projectId)) {
      this.trace(actor, 'needs_fde', reason, row.messageId, 'error')
    }
    this.trace(actor, 'fde_inbox', reason, null, 'pending')
  }

  perform(actor, parent, name, args) {
    const { projectId, sessionId } = actor
    if (name === 'daily.read_inbox') {
      requireThat(!args.sessionId || args.sessionId === sessionId, 'inbox_out_of_scope')
      const messages = this.rows(`SELECT m.*, h.versionId, h.status AS handoffStatus, h.checks,
        a.body, a.evidenceRefs AS artifactRefs FROM mail m
        LEFT JOIN handoffs h USING(messageId) LEFT JOIN artifacts a ON a.id=h.versionId
        WHERE m.projectId=? AND (m.recipient=? OR (m.sender=? AND m.status='replied'))
        ORDER BY m.rowid`, projectId, sessionId, sessionId)
      return { status: actor.status, checkpoint: actor.checkpoint, messages: messages.map(m => ({
        ...m, capabilitySnapshot: JSON.parse(m.capabilitySnapshot), checks: JSON.parse(m.checks),
        evidenceRefs: JSON.parse(m.evidenceRefs), artifactRefs: JSON.parse(m.artifactRefs)
      })) }
    }
    requireThat(actor.status === 'running', 'no_slot')
    if (name === 'daily.get_evidence') return this.evidence(actor, args.ref)
    if (name === 'daily.reply') return this.reply(actor, parent, args)
    if (name === 'daily.submit_artifact') {
      requireThat(!parent || parent.kind === 'Work', 'read_only_assignment')
      return this.submit(actor, parent?.origin ?? actor.origin, args)
    }
    return this.ask(actor, parent, args)
  }

  ask(actor, parent, args) {
    const { projectId, sessionId } = actor
    const peer = this.one('SELECT * FROM sessions WHERE projectId=? AND sessionId=?', projectId, args.to)
    requireThat(peer, 'peer_out_of_scope')
    const kind = args.versionId ? 'Review' : args.kind
    if (kind === 'Review') {
      const artifact = this.one('SELECT * FROM artifacts WHERE projectId=? AND id=?', projectId, args.versionId)
      requireThat(artifact?.author === sessionId, 'not_author')
      requireThat(peer.botId !== actor.botId, 'self_review')
      requireThat(!this.one(`SELECT 1 FROM artifacts WHERE projectId=? AND artifactId=? AND version>?`,
        projectId, artifact.artifactId, artifact.version), 'stale_version')
    }
    const hopCount = (parent?.hopCount ?? 0) + 1
    requireThat(hopCount <= 2, 'hop_limit')
    requireThat(peer.status === 'ready', 'deadlock')
    requireThat(!parent || parent.kind === 'Work' || kind === 'Consult', 'read_only_assignment')
    const messageId = randomUUID()
    const origin = parent?.origin ?? actor.origin
    const snapshot = JSON.parse(peer.capabilitySnapshot)
    // Work may narrow the recipient's tools, never amplify the origin's authority.
    snapshot.mcpGrants = snapshot.mcpGrants.filter(g => actor.capabilitySnapshot.mcpGrants.includes(g))
    requireThat(['daily.read_inbox', 'daily.reply'].every(g => snapshot.mcpGrants.includes(g)), 'access_denied')
    this.write(`INSERT INTO mail VALUES(?,?,?,?,?,?,?,?,?,?,'sent',NULL,NULL,NULL)`,
      messageId, projectId, parent?.threadId ?? messageId, sessionId, peer.sessionId, origin,
      hopCount, kind, args.question ?? args.versionId, JSON.stringify(snapshot))
    if (kind === 'Review') this.write("INSERT INTO handoffs VALUES(?,?,'offered',NULL)", messageId, args.versionId)
    this.write("UPDATE sessions SET status='waiting_for_peer' WHERE sessionId=?", sessionId)
    this.write("UPDATE sessions SET status='running' WHERE sessionId=?", peer.sessionId)
    this.trace(actor, 'suspend', actor.checkpoint, messageId)
    return { status: 'waiting_for_peer', messageId, origin, hopCount, capabilitySnapshot: snapshot }
  }

  reply(actor, parent, args) {
    requireThat(parent?.messageId === args.messageId, 'not_recipient')
    const { messageId, sender } = parent
    if (args.kind === 'status') {
      requireThat(!args.checks && !args.evidenceRefs, 'invalid_arguments')
      return { status: 'waiting_for_peer', messageId }
    }
    const review = parent.kind === 'Review'
    requireThat(review ? args.kind === 'verdict' && args.checks && !args.evidenceRefs
      : args.kind === 'answer' && !args.checks, 'invalid_reply')
    const refs = review ? args.checks.flatMap(c => c.evidenceRefs) : args.evidenceRefs ?? []
    for (const ref of refs) this.evidence(actor, ref)
    const grade = refs.length ? 'anchored' : 'unverified_peer_note'
    const handoff = review ? this.verdict(actor, messageId, args.checks) : undefined
    this.write(`UPDATE mail SET status='replied',answer=?,evidenceRefs=?,evidenceGrade=?
      WHERE messageId=?`, args.text, JSON.stringify(refs), grade, messageId)
    this.write("UPDATE sessions SET status='ready' WHERE sessionId=?", actor.sessionId)
    this.write("UPDATE sessions SET status='running' WHERE sessionId=?", sender)
    const caller = this.session(sender)
    this.trace(caller, 'resume', caller.checkpoint, messageId)
    return { status: 'replied', messageId, evidenceGrade: grade, handoff }
  }

  verdict(actor, messageId, checks) {
    const row = this.one(`SELECT a.*,h.status FROM handoffs h JOIN artifacts a ON a.id=h.versionId
      WHERE messageId=? AND projectId=?`, messageId, actor.projectId)
    requireThat(row?.status === 'offered', 'stale_version')
    requireThat(row.author !== actor.sessionId, 'self_review')
    const originals = JSON.parse(row.evidenceRefs)
    for (const check of checks) {
      if (check.status !== 'verified') continue
      requireThat(check.evidenceRefs.length && check.evidenceRefs.every(ref => originals.includes(ref)),
        'missing_original')
      for (const ref of check.evidenceRefs) {
        requireThat(this.one(`SELECT 1 FROM spans WHERE projectId=? AND sessionId=? AND messageId=?
          AND title='daily.get_evidence' AND status='done' AND detail=?`,
          actor.projectId, actor.sessionId, messageId, ref), 'original_not_read')
      }
    }
    const covered = originals.every(ref => checks.some(c => c.evidenceRefs.includes(ref)))
    const status = covered && checks.every(c => c.status === 'verified') ? 'accepted' : 'needs_review'
    this.write('UPDATE handoffs SET status=?,checks=? WHERE messageId=?', status, JSON.stringify(checks), messageId)
    return status
  }

  submit(actor, origin, { artifactId, body, evidenceRefs }) {
    for (const ref of evidenceRefs) this.evidence(actor, ref)
    const { projectId, sessionId } = actor
    const last = this.one('SELECT * FROM artifacts WHERE projectId=? AND artifactId=? ORDER BY version DESC',
      projectId, artifactId)
    requireThat(!last || last.author === sessionId, 'not_author')
    const version = (last?.version ?? 0) + 1
    const id = randomUUID()
    this.write('INSERT INTO artifacts VALUES(?,?,?,?,?,?,?,?)',
      id, projectId, sessionId, origin, artifactId, version, body, JSON.stringify(evidenceRefs))
    if (last) this.write("UPDATE handoffs SET status='stale' WHERE versionId=?", last.id)
    this.write('UPDATE sessions SET checkpoint=? WHERE sessionId=?', id, sessionId)
    return { id, version, artifactId }
  }
}
