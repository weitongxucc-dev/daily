import { Mail } from './mail.mjs'
import { tools } from './tools.mjs'
import { pathToFileURL } from 'node:url'

export const ref = 'BX-0681@1'
export const draft = { artifactId: 'BX-0681', body: '2 / 478', evidenceRefs: [ref] }
export const question = { to: 'b', kind: 'Consult', question: 'BX-0681 写入与通知各耗时多少？' }

export function seed(path) {
  const db = new Mail(path)
  db.transaction(() => {
    for (const session of ['a', 'b', 'c', 'd', 'x']) {
      const project = session === 'x' ? 'B' : 'A'
      const grants = {
        memoryRefs: [project + '/BX'], skillRefs: [session + '/核对'],
        mcpGrants: tools.map(t => t.name), repoGrant: { projectId: project, access: 'sandbox' }
      }
      const state = ['a', 'x'].includes(session) ? 'running' : 'ready'
      db.write('INSERT INTO sessions VALUES(?,?,?,?,?,?,?)',
        session, project, 'bot-' + session, 'fde/' + session, JSON.stringify(grants), state, 'start')
    }
    for (const [id, project, times] of [[ref, 'A', [0, 2, 480]], ['BX-0682@1', 'A', [0, 5, 24]],
      ['BX-0683@1', 'B', [0, 3, 9]]]) {
      db.write('INSERT INTO evidence VALUES(?,?,?)', id, project, JSON.stringify(times))
    }
  })
  return db
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  seed(process.argv[2]).db.close()
}
