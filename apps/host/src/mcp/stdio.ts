import { createInterface } from 'node:readline'

export type Dict = Record<string, unknown>
export function object(value: unknown): value is Dict {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function error(code: number, message: string) {
  return { error: { code, message } }
}

function send(id: unknown, body: unknown) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...(body as Dict) }) + '\n')
}

export async function serve(dispatch: (request: Dict) => unknown) {
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    let request: unknown
    try {
      request = JSON.parse(line)
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err
      send(null, error(-32700, '消息格式有误。'))
      continue
    }
    if (!object(request) || request.jsonrpc !== '2.0' || typeof request.method !== 'string' ||
        ('id' in request && !Number.isSafeInteger(request.id) && typeof request.id !== 'string')) {
      send(null, error(-32600, '请求格式有误。'))
      continue
    }
    try {
      const response = dispatch(request)
      if ('id' in request) send(request.id, response)
    } catch (err) {
      console.error('Tool or audit unavailable', err instanceof Error ? err.name : 'unknown')
      if ('id' in request) send(request.id, error(-32603, '暂时无法完成操作。'))
    }
  }
}
