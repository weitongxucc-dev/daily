import type { IncomingMessage, ServerResponse } from 'node:http'
import { project } from '../db/index.ts'
import { check, fields } from '../errors.ts'
import type { Host } from '../service/host.ts'

export class EventStreams {
  private clients = new Set<ServerResponse>()

  open(host: Host, req: IncomingMessage, res: ServerResponse, query: Record<string, string>) {
    fields(query, ['projectId'])
    const scope = query.projectId === undefined ? undefined : project(host.db, query.projectId)
    const header = req.headers['last-event-id']
    const cursor = header === undefined ? undefined : Number(header)
    check(cursor === undefined || (Number.isSafeInteger(cursor) && cursor >= 0 && String(cursor) === header))
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store', Connection: 'keep-alive'
    })
    this.clients.add(res)
    const write = (frame: string) => {
      if (res.destroyed || res.writableEnded) return
      // A slow reader must reconnect with its last received ID rather than growing the queue.
      if (!res.write(frame)) res.destroy()
    }
    write(': connected\n\n')
    const ping = setInterval(() => write(': ping\n\n'), 15_000)
    const unsubscribe = host.events.subscribe(event => {
      write('id: ' + event.id + '\nevent: ' + event.type + '\ndata: ' + JSON.stringify(event) + '\n\n')
    }, scope, cursor)
    res.once('close', () => {
      clearInterval(ping)
      unsubscribe()
      this.clients.delete(res)
    })
  }

  close() {
    for (const client of this.clients) client.end()
  }
}
