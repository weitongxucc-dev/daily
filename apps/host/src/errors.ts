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

// Reject diagnostic and credential formats at the boundary, without echoing the matched data.
export function publicText(value: unknown) {
  const text = required(value)
  const path = /(?<![\w.~%/-])\/(?:Users|Volumes|private|tmp|home|var|etc|opt|root|System|Library|Applications|usr|srv|mnt|bin|sbin|dev|proc|run)(?=\/|\s|$|["')\]])|file:\/\/\/|\b[A-Za-z]:[\\/]|\\\\[^\s\\]+\\[^\s\\]+/i
  const credential = /\b(?:gh[pousr]_|github_pat_|(?:sk-|Bearer\s+)[\w-]{8,})|(?:api[_-]?key|token|password)\s*[:=]|-----BEGIN [\w ]*PRIVATE KEY/i
  check(!path.test(text) && !credential.test(text) && !/\bstderr\b|^\s*at .+:\d+:\d+/im.test(text),
    '内容含有本机信息或敏感字段，请移除后再试。')
  return text
}

export function denied(): never {
  throw new HostError('PROJECT_SCOPE', '无权查看或操作这条记录，请确认所选项目。', 403)
}
