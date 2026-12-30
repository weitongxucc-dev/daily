import { startHostDaemon } from './daemon.ts'
import { HostError } from './errors.ts'

try {
  const { server } = await startHostDaemon({ port: Number(process.env.PORT ?? 0), host: process.env.HOST })
  console.log(JSON.stringify(server.address()))
} catch (error) {
  console.error(error instanceof HostError ? error.userMessage : '工作台未能启动，请检查本机设置。')
  process.exitCode = 1
}
