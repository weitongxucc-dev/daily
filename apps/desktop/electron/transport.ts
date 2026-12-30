export type Method = 'GET' | 'POST' | 'PATCH' | 'PUT'
export type Rect = { x: number, y: number, width: number, height: number }
export type BrowserCommand = { action: 'open', projectId: string, url: string, bounds: Rect }
  | { action: 'resize', bounds: Rect } | { action: 'close' }
export interface Daily {
  request(path: string, method?: Method, body?: object): Promise<unknown>
  subscribeEvents(listener: (type: string) => void): () => void
  browser(command: BrowserCommand): Promise<boolean>
  app: { platform: string }
}

const routes = [
  /^GET \/(health|home\/control-room|engines\/probe|audio\/(preflight|models)|projects|settings)$/,
  /^(GET|PUT) \/audio\/policy$/,
  /^GET \/settings\?projectId=[\w-]+&itemId=[\w-]+$/,
  /^(GET|POST|PATCH) \/bots$/, /^GET \/bots\?projectId=[\w-]+$/, /^GET \/bots\/[\w-]+\/soul$/,
  /^POST \/(projects|work-items|meetings)$/, /^PATCH \/settings$/,
  /^GET \/projects\/[\w-]+\/(board|facts|graph\/impacts|deliveries)$/,
  /^POST \/projects\/[\w-]+\/facts$/, /^POST \/work-items\/[\w-]+\/(runs?|decide)$/,
  /^POST \/runs\/[\w-]+\/(pause|cancel|resume)$/,
  /^GET \/(traces\/[\w-]+|deliveries\/[\w-]+\/portal)\?projectId=[\w-]+$/,
  /^GET \/meetings(\?meetingId=[\w-]+)?$/, /^PATCH \/meetings\/[\w-]+$/,
  /^POST \/meetings\/[\w-]+\/(utterances|archive)$/
]

const fields = new Set([
  'ok','name','projectId','botId','active','member','always_active','role','engine','available',
  'budget','captureEnabled','liveAsrEnabled','offlineOnly','asrEngine','mic','configured','deviceAvailable','permission',
  'groups','category','count','items','reason','queued','review','done','title','itemId','executorMode','status',
  'runId','runStatus','decision','needsIndependentReview','spans','stepIndex','startMs','endMs','adapter','run',
  'blockId','section','content','conflict_pending','impactId','deliveryId','issue','version','stage','stale',
  'position','documented','handovers','total','completed','canSign','signature','signedAt',
  'meetingId','createdAt','utterances','utteranceId','text','speakerLabel','summary','classification'
])
const sensitive = /sk-|gh[pousr]_|github_pat_|AKIA|bearer\s|-----BEGIN|api[_ -]?key|secret|password|token\s*[:=]|stderr|stdout|exit code|worktree|traceback/i
const unixPath = /(?:^|[\s"'(\[（【“‘:：])\/(?:Users|Volumes|private|var|etc|tmp|opt|home|root|System|Library|usr|srv|mnt|bin|sbin|dev|proc|run)\/[^\s"')\]]+/
const windowsPath = /[A-Za-z]:\\[^\s"')\]]+|\\\\[^\s\\]+\\[^\s\\]+/

// Allow only display data. Never copy diagnostics, environment, artifacts or trace details.
export function projectResponse(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(projectResponse)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([key]) => fields.has(key))
      .map(([key, v]) => [key, projectResponse(v)]))
  }
  if (typeof value === 'string' && (sensitive.test(value) || unixPath.test(value) || windowsPath.test(value))) {
    return '已隐藏敏感内容'
  }
  return value
}

export const failure = '操作结果尚未确认，请先核对当前内容。'
export function safeMessage(message: unknown) {
  if (typeof message !== 'string' || message.length > 200 || message === '已隐藏敏感内容'
    || projectResponse(message) !== message || !/\p{Script=Han}/u.test(message)
    || !/^[\p{Script=Han}0-9 ，。！？、；：“”《》（）…]+$/u.test(message)) return failure
  return message
}

export class HostRejection extends Error {}

export async function requestHost(origin: string, path: string, method: Method = 'GET', body?: object) {
  if (typeof path !== 'string' || !routes.some(r => r.test(method + ' ' + path))
    || !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw new Error(failure)
  try {
    const res = await fetch(origin + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    })
    const data = await res.json()
    if (!res.ok) throw new HostRejection(safeMessage(data?.userMessage))
    if (path.startsWith('/traces/')) {
      return { run: { adapter: data.run.adapter === 'scripted' ? 'scripted' : 'other' },
        spans: data.spans.map(({ role, status, startMs, endMs }: Record<string, unknown>) =>
          projectResponse({ role, status, startMs, endMs })) }
    }
    return projectResponse(data)
  } catch (error) {
    if (error instanceof HostRejection) throw error
    throw new Error(failure)
  }
}

// Host notifications invalidate reads. Re-fetch on reconnect, never replay a mutation.
export async function* events(origin: string, signal: AbortSignal) {
  const res = await fetch(origin + '/events', { signal, redirect: 'error' })
  if (!res.ok || !res.body) throw new Error(failure)
  yield 'connected'
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const frames = buffer.split('\n\n')
      buffer = frames.pop()!
      for (const frame of frames) {
        const type = frame.split('\n').find(line => line.startsWith('event: '))?.slice(7)
        if (type && /^(home\.updated|meeting\.utterance|delivery\.updated|run\.(started|step|heartbeat|paused|completed|failed|cancelled))$/.test(type)) yield type
      }
    }
  } finally { await reader.cancel() }
}
