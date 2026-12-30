import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { events, failure, HostRejection, requestHost, type Method } from '../electron/transport.ts'
import type { HostSupervisor } from '../electron/host-supervisor.ts'

// Serve only the compiled application. Keep the host's origin checks intact.
export async function serve(host: HostSupervisor) {
  const server = createServer(async (req, res) => {
    const authority = '127.0.0.1:' + req.socket.localPort
    if (req.headers.host !== authority || (req.headers.origin && req.headers.origin !== 'http://' + authority)
      || (req.method !== 'GET' && req.headers['content-type'] !== 'application/json')) {
      res.writeHead(403).end()
      return
    }
    res.setHeader('Cache-Control', 'no-store')
    const path = req.url!
    try {
      if (path === '/api/events') {
        const connection = new AbortController()
        res.once('close', () => connection.abort())
        res.writeHead(200, { 'Content-Type': 'text/event-stream' })
        for await (const type of events(host.url, connection.signal)) res.write('data: ' + type + '\n\n')
        res.end()
      } else if (path.startsWith('/api/')) {
        let body = ''
        req.setEncoding('utf8')
        for await (const part of req) {
          body += part
          if (body.length > 1048576) throw new Error()
        }
        const result = await requestHost(host.url, path.slice(4), req.method as Method, body ? JSON.parse(body) : undefined)
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result))
      } else if (path === '/' || /^\/assets\/[\w-]+\.(js|css)$/.test(path)) {
        const asset = await readFile(new URL('../dist' + (path === '/' ? '/index.html' : path), import.meta.url))
        const type = path === '/' ? 'text/html' : path.endsWith('.js') ? 'text/javascript' : 'text/css'
        res.writeHead(200, { 'Content-Type': type }).end(asset)
      } else res.writeHead(404).end()
    } catch (error) {
      if (res.headersSent) return res.end()
      const userMessage = error instanceof HostRejection ? error.message : failure
      res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ userMessage }))
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing port')
  return {
    url: 'http://127.0.0.1:' + address.port,
    stop() {
      server.close()
      server.closeAllConnections()
      return once(server, 'close')
    }
  }
}
