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
  /^POST \/meetings\/[\w-]+\/(utterances|archive)$/,
  /^GET \/conversations(\/[\w-]+)?(\?projectId=[\w-]+)?$/,
  /^POST \/conversations$/, /^PATCH \/conversations\/[\w-]+$/,
  /^POST \/conversations\/[\w-]+\/(messages|promote-discussion|promote-task|freeze|dissents\/[\w-]+\/resolve)$/,
  /^GET \/skills\/index\?projectId=[\w-]+$/,
  /^GET \/documents\?scope=project&projectId=[\w-]+$/
]

const fields = new Set([
  'ok','name','projectId','botId','active','member','always_active','role','engine','available',
  'budget','captureEnabled','liveAsrEnabled','offlineOnly','asrEngine','mic','configured','deviceAvailable','permission',
  'groups','category','count','items','reason','queued','review','done','title','itemId','executorMode','status',
  'runId','runStatus','decision','needsIndependentReview','spans','stepIndex','startMs','endMs','adapter','run',
  'blockId','section','content','conflict_pending','impactId','deliveryId','issue','version','stage','stale',
  'position','documented','handovers','total','completed','canSign','signature','signedAt',
  'meetingId','createdAt','utterances','utteranceId','text','speakerLabel','summary','classification',
  'conversationId','scope','participantBotIds','messages','messageId','authorBotId','frozenAt','blocks',
  'factDeltaPending','factRev','pending_independent_review','dissents','dissentId','draftVersion',
  'reviewerBotId','verdict','rationale','resolution','note','documentId','description'
])
const sensitive = /sk-|gh[pousr]_|github_pat_|AKIA|bearer\s|-----BEGIN|stderr|stdout|exit code|worktree|traceback|xox[baprs]-|\beyJ[\w-]{6,}\.[\w-]{6,}\.[\w-]+/i
// Short values are still sensitive. A key followed by a Chinese explanation alone isn't a credential.
const credentials = /(?:(?:api|access)[_ -]?key|secret|password|passwd|token|authorization|cookie|credential|session(?:[_ -]?id)?|jwt|signature)["']?\s*[:=]\s*["']?[A-Za-z0-9._~+/=-]/i
const unixPath = /file:\/\/|(?:^|[\s"'(\[:=“‘【])(?:~\/|\.\.\/|\/(?:Users|Volumes|Applications|private|var|etc|tmp|opt|home|root|System|Library|usr|srv|mnt|bin|sbin|dev|proc|run)(?=\/|\s|$))/i
// macOS roots can also follow a Chinese label without a separator.
const macPath = /\p{Script=Han}\/(?:Users|Volumes|Applications|Library|System)\//iu
const windowsPath = /[A-Za-z]:\\[^\s"')\]]+|\\\\[^\s\\]+\\[^\s\\]+|(?:^|[\s"'(\[:=])[A-Za-z]:\/(?:(?:Users|Windows|Program Files|Temp)(?=\/|\s|$)|[^\s"'/]+\/[^\s"']+)/i

// Allow only display data. Never copy diagnostics, environment, artifacts or trace details.
export function projectResponse(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(projectResponse)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([key]) => fields.has(key))
      .map(([key, v]) => [key, projectResponse(v)]))
  }
  if (typeof value === 'string') {
    const clean = value.normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/%2f/gi, '/')
    if ([sensitive, credentials, unixPath, macPath, windowsPath].some(rule => rule.test(clean) || rule.test(value))) {
      return '已隐藏敏感内容'
    }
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

// Trace-only allowlist. In particular, never allow detail, key or value on unrelated routes.
type TraceRow = Record<string, unknown>
const traceDiagnostics = [
  /\b(?:exit[_-]?code|exit\s+code|stack\s+trace)\b/i,
  /\b(?:HTTP(?:\/\d+(?:\.\d+)?)?|(?:status|error)(?:[ _-]?code)?)[\s:=]*[45](?:\d\d|xx)\b/i,
  /(?:错误码|状态码|(?:\bAPI|\bHTTP|接口|请求)\s*(?:返回|报错|失败|错误))[\s:=]*[45](?:\d\d|xx)\b/i,
  /(?:^|\b[45]\d\d\s+)(?:Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout|Not Found|Bad Request|Unauthorized|Forbidden|Too Many Requests)\b/i,
  // A bare API number can be a business quantity. Explicit errors above still take priority.
  /\bAPI[\s:=]+[45](?:\d\d|xx)\b(?!\s*[次条个元笔人天页行件组份%])/i
]
function traceText(value: unknown) {
  if (typeof value !== 'string') throw new Error(failure)
  const text = projectResponse(value) as string
  const clean = text.normalize('NFKC').replace(/\p{Cf}/gu, '').trim()
  return traceDiagnostics.some(rule => rule.test(clean)) ? '已隐藏敏感内容' : text
}
function traceNumber(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new Error(failure)
  return value
}
function traceRows(value: unknown): TraceRow[] {
  if (!Array.isArray(value)) throw new Error(failure)
  return value
}
function projectTrace({run, spans}: {run: TraceRow, spans: unknown}) {
  const adapter = typeof run.adapter === 'string' ? traceText(run.adapter) : 'other'
  return {
    run: {
      runId: traceText(run.runId), status: traceText(run.status),
      adapter: ['claude','codex','pi','opencode','scripted'].includes(adapter) ? adapter : 'other',
      startMs: traceNumber(run.startMs), endMs: run.endMs === null ? null : traceNumber(run.endMs)
    },
    spans: traceRows(spans).map(s => {
      const detail = s.detail as TraceRow
      return {
        id: traceText(s.id), stepId: traceText(s.stepId), roundIndex: traceNumber(s.roundIndex),
        stepIndex: traceNumber(s.stepIndex), role: traceText(s.role), lane: traceText(s.lane),
        title: traceText(s.title), status: traceText(s.status),
        startMs: traceNumber(s.startMs), endMs: traceNumber(s.endMs),
        messageId: s.messageId == null ? null : traceText(s.messageId),
        detail: {
          id: traceText(detail.id),
          metadata: traceRows(detail.metadata).map(m => ({label: traceText(m.label), value: traceText(m.value)})),
          tabs: traceRows(detail.tabs).map(t => ({
            key: traceText(t.key), label: traceText(t.label), format: traceText(t.format), content: traceText(t.content)
          }))
        }
      }
    })
  }
}
export type TraceData = ReturnType<typeof projectTrace>

export async function requestHost(origin: string, path: string, method: Method = 'GET', body?: object) {
  if (typeof path !== 'string' || !['GET','POST','PATCH','PUT'].includes(method)
    || !routes.some(r => r.test(method + ' ' + path))
    || !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw new Error(failure)
  try {
    const res = await fetch(origin + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    })
    const data = await res.json()
    if (!res.ok) throw new HostRejection(safeMessage(data?.userMessage))
    if (path.startsWith('/traces/')) return projectTrace(data)
    if (path.startsWith('/documents?')) {
      return data.map(({ documentId, title }: Record<string, unknown>) => projectResponse({ documentId, title }))
    }
    if (path.startsWith('/skills/index?')) {
      return data.map(({ name, description }: Record<string, unknown>) => projectResponse({ name, description }))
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
