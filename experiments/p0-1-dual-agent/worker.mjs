import { Mail } from './mail.mjs'
import { draft, question, ref } from './fixture.mjs'

const mail = new Mail(process.argv[2])
const { checkpoint } = mail.session('a')
if (checkpoint === 'start') {
  const saved = mail.call('a', 'daily.submit_artifact', draft)
  const asked = mail.call('a', 'daily.ask_peer', question)
  await mail.externalWrite('b', ref, async () => {
    // Simulate death between external dispatch and receipt, during another local edit.
    mail.db.exec('BEGIN IMMEDIATE')
    mail.write('UPDATE artifacts SET body=? WHERE id=?', 'unfinished', saved.id)
    process.send({ id: saved.id, messageId: asked.messageId })
    process.stdin.resume()
    return new Promise(() => {})
  })
} else {
  mail.recoverAttempts('b')
  const inbox = mail.call('b', 'daily.read_inbox', {})
  const pending = inbox.messages.find(m => m.status === 'sent')
  if (pending) mail.call('b', 'daily.reply', {
    messageId: pending.messageId, kind: 'answer', text: draft.body, evidenceRefs: [ref]
  })
  const resumed = mail.call('a', 'daily.read_inbox', {})
  mail.db.close()
  process.send(resumed)
}
