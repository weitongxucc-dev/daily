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

export function check(valid: unknown): asserts valid {
  if (!valid) throw new HostError('INVALID_INPUT', '请检查填写的内容。')
}

export function fields(value: unknown, keys: string[]): asserts value is Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value))
  check(Object.keys(value).every(key => keys.includes(key)))
}

export function required(value: unknown): string {
  check(typeof value === 'string' && value.trim().length && !value.includes('\0'))
  return value
}

export function denied(): never {
  throw new HostError('PROJECT_SCOPE', '无权查看或操作这条记录，请确认所选项目。', 403)
}
