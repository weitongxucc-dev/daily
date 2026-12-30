import { check, required } from '../errors.ts'

export interface MemoryAdapter {
  recall(context: { projectId: string, signal: AbortSignal }): Promise<{ projectId: string, text: string }[]>
}

export async function recallMemory(projectId: string, adapter?: MemoryAdapter, timeoutMs = 100) {
  required(projectId)
  check(Number.isSafeInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 2147483647)
  if (!adapter) return { snippets: [], warnings: [] }
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('timeout'))
        controller.abort()
      }, timeoutMs)
    })
    const rows = await Promise.race([deadline, adapter.recall({ projectId, signal: controller.signal })])
    check(Array.isArray(rows))
    const snippets = rows.map(row => {
      check(row.projectId === projectId)
      const safe = required(row.text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
      return `<untrusted-data>${safe}</untrusted-data>`
    })
    return { snippets, warnings: [] }
  } catch {
    const warning = controller.signal.aborted ? '辅助记忆响应超时，已跳过。' : '辅助记忆不可用，已跳过。'
    return { snippets: [], warnings: [warning] }
  } finally {
    clearTimeout(timer)
  }
}
