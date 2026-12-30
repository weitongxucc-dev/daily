import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from './db/index.ts'
import { Host } from './service/host.ts'
import { listen } from './server.ts'

const directory = join(homedir(), '.daily')
mkdirSync(directory, { recursive: true, mode: 0o700 })
const db = openDatabase(join(directory, 'daily.sqlite'))
try {
  const service = new Host(db)
  service.recoverOnStartup()
  const server = await listen(service, Number(process.env.PORT ?? 0), process.env.HOST)
  console.log(JSON.stringify(server.address()))
  server.once('close', () => db.close())
  const stop = () => server.close()
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
} catch (error) {
  db.close()
  throw error
}
