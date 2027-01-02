export class HostError extends Error {
  code: string
  status: number
  details?: unknown

  get userMessage() {
    return this.message
  }

  constructor(code: string, userMessage: string, status = 400, details?: unknown) {
    super(userMessage)
    this.code = code
    this.status = status
    this.details = details
  }
}

export function check(valid: unknown, hint = '请检查填写的内容。'): asserts valid {
  if (!valid) throw new HostError('INVALID_INPUT', hint)
}

export function fields(value: unknown, keys: string[]): asserts value is Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value))
  check(Object.keys(value).every(key => keys.includes(key)))
}

export function required(value: unknown, hint?: string): string {
  check(typeof value === 'string' && value.trim().length && !value.includes('\0'), hint)
  return value
}

// Structured data only. A legacy row containing sensitive fields must not block the whole packet.
export function redact(value: string) {
  const clean = value.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/[\p{Cf}\x00-\x08\x0b-\x1f]/gu, '')
  const normalized = clean.normalize('NFKC')
  const safe = normalized
    .replace(/-----BEGIN [\w ]*PRIVATE KEY-----[\s\S]*?(?:-----END [\w ]*PRIVATE KEY-----|$)/gi, '【已隐藏】')
    .replace(/\b(?:api[ _-]?key|access[ _-]?key|secret[ _-]?key|client[ _-]?secret|private[ _-]?key|token|password|passwd|pass|pwd|secret|authorization|cookie|credential|session|jwt|signature)["']?\s*[:=].*/gi, '【已隐藏】')
    .replace(/Bearer\s+\S+|\b(?:gh[pousr]_|github_pat_|sk-|xox[baprs]-)[\w-]+|\bAKIA[0-9A-Z]{16}\b|\beyJ[\w-]{6,}\.[\w-]{6,}\.[\w-]+/gi, '【已隐藏】')
    // A drive letter starts a word. The final letter of an HTTPS scheme does not.
    .replace(/file:\/\/\S+|\b[a-z]:[\\/]\S*|\\\\[^\s"'<>]+|(?<![\w.~%/-])(?:~|\.\.)[\\/][^\s"'<>]+/gi, '【已隐藏】')
    .replace(/https?:\/\/[^\s"'<>]+|\/{1,2}(?:Users|Volumes|private|tmp|home|var|etc|opt|root|System|Library|Applications|usr|srv|mnt|bin|sbin|dev|proc|run)(?:\/[^\s"'<>]*|(?=[\s"'<>),.;:!?\]，。；：！？]|$))/gi,
      match => match.startsWith('/') ? '【已隐藏】' : match)
    .replace(/\bstderr\b|^\s*at .+:\d+:\d+.*$/gim, '【已隐藏】')
  return safe === normalized ? clean : safe
}

// Reject diagnostic and credential formats at the boundary, without echoing the matched data.
export function publicText(value: unknown) {
  const text = required(value)
  const path = /(?<![\w.~%/-])\/(?:Users|Volumes|private|tmp|home|var|etc|opt|root|System|Library|Applications|usr|srv|mnt|bin|sbin|dev|proc|run)(?=\/|\s|$|["')\]])|file:\/\/\/|\b[A-Za-z]:[\\/]|\\\\[^\s\\]+\\[^\s\\]+/i
  const credential = /\b(?:gh[pousr]_|github_pat_|(?:sk-|Bearer\s+)[\w-]{8,})|(?:api[_-]?key|token|password)\s*[:=]|-----BEGIN [\w ]*PRIVATE KEY/i
  check(!path.test(text) && !credential.test(text) && !/\bstderr\b|^\s*at .+:\d+:\d+/im.test(text),
    '内容含有本机信息或敏感字段，请移除后再试。')
  return text
}

export function sensitiveKey(key: string) {
  return /token|api[_-]?key|access[_-]?key|secret|private[_-]?key|password|passwd|authorization|cookie|credential|session|jwt|signature/i
    .test(key)
}

export function sanitizedText(value: unknown) {
  const text = publicText(value)
  const message = '请先去除敏感信息。'
  check(redact(text) === text, message)
  for (const [, key] of text.normalize('NFKC').matchAll(/(?<![\w-])([\w-]+)["']?\s*[:=]/g)) {
    check(!sensitiveKey(key), message)
  }
  return text
}

export function denied(): never {
  throw new HostError('PROJECT_SCOPE', '无权查看或操作这条记录，请确认所选项目。', 403)
}
