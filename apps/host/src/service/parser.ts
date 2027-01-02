import { extname } from 'node:path'
import { check } from '../errors.ts'

type Chunk = { anchor: string, content: string }
export const manualLabel = '未解析，需人工核对'
const manual = { parseStatus: 'unparsed_manual_review', label: manualLabel, chunks: [] as Chunk[] }

function column(n: number) {
  let name = ''
  while (n) {
    name = String.fromCharCode(65 + (n - 1) % 26) + name
    n = Math.floor((n - 1) / 26)
  }
  return name
}

function csv(text: string) {
  const chunks: Chunk[] = []
  let row = 1, col = 1, value = '', quoted = false, closed = false
  for (let i = 0; i <= text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === undefined) return null
      if (c !== '"') value += c
      else if (text[i + 1] === '"') { value += '"'; i++ }
      else { quoted = false; closed = true }
    } else if (c === ',' || c === '\r' || c === '\n' || c === undefined) {
      if (value.trim()) chunks.push({ anchor: column(col) + row, content: value })
      value = ''
      closed = false
      if (c === ',') col++
      else {
        if (c === '\r' && text[i + 1] === '\n') i++
        row++
        col = 1
      }
    } else if (closed) return null
    else if (c === '"') {
      if (value) return null
      quoted = true
    } else value += c
  }
  return chunks
}

function json(text: string) {
  const chunks: Chunk[] = []
  function visit(value: unknown, pointer: string) {
    if (value !== null && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        visit(child, pointer + '/' + key.replaceAll('~','~0').replaceAll('/','~1'))
      }
    } else if (value !== null && String(value).trim()) chunks.push({ anchor: '#' + pointer, content: String(value) })
  }
  try {
    // Preserve the literal digits of long identifiers and decimal amounts.
    const parsed = JSON.parse(text, (_key, value, context?: { source?: string }) =>
      typeof value === 'number' ? context!.source : value)
    visit(parsed, '')
    return chunks
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof RangeError) return null
    throw error
  }
}

function entities(value: string) {
  const named: Record<string,string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
  return value.replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+|#[xX][\da-fA-F]+);/g, (raw, key) => {
    if (named[key]) return named[key]
    const n = key.toLowerCase().startsWith('#x') ? parseInt(key.slice(2), 16) : Number(key.slice(1))
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : raw
  })
}

// Text nodes only. Keep original character offsets and never resolve external references.
function markup(text: string, html: boolean) {
  const chunks: Chunk[] = []
  let cursor = 0
  const add = (offset: number, content: string) => {
    if (content.trim()) chunks.push({ anchor: 'offset:' + offset, content })
  }
  while (cursor < text.length) {
    const start = text.indexOf('<', cursor)
    if (start < 0) { add(cursor, entities(text.slice(cursor))); break }
    add(cursor, entities(text.slice(cursor, start)))
    const cdata = text.startsWith('<![CDATA[', start)
    if (cdata || text.startsWith('<!--', start)) {
      const end = text.indexOf(cdata ? ']]>' : '-->', start + (cdata ? 9 : 4))
      if (end < 0) return null
      if (cdata) add(start + 9, text.slice(start + 9, end))
      cursor = end + 3
      continue
    }
    let quote = '', end = start + 1
    for (; end < text.length; end++) {
      const c = text[end]
      if (quote) { if (c === quote) quote = '' }
      else if (c === '"' || c === "'") quote = c
      else if (c === '>') break
    }
    if (end === text.length) return null
    const tag = text.slice(start + 1, end).trim().split(/\s/, 1)[0].toLowerCase()
    cursor = end + 1
    if (html && (tag === 'script' || tag === 'style')) {
      const close = /<\/(script|style)\s*>/ig
      close.lastIndex = cursor
      let match
      do { match = close.exec(text) } while (match && match[1].toLowerCase() !== tag)
      if (!match) return null
      cursor = close.lastIndex
    }
  }
  return chunks
}

export function parseFile(filename: string, bytes: Uint8Array | string) {
  const data = typeof bytes === 'string' ? Buffer.from(bytes) : bytes
  check(data.length, '请选择有内容的文件。')
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch (error) {
    if (error instanceof TypeError) return manual
    throw error
  }
  check(text.trim(), '内容不能为空。')
  if (/[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(text) ||
      /^(%PDF-|PK\x03\x04|Salted__|-----BEGIN PGP MESSAGE-----|age-encryption\.org\/)/.test(text.trimStart())) return manual
  let chunks: Chunk[] | null
  switch (extname(filename).toLowerCase()) {
    case '.md':
    case '.txt':
      chunks = text.split(/\r\n?|\n/).flatMap((content, i) => content.trim() ? [{ anchor: 'L' + (i + 1), content }] : [])
      break
    case '.json': chunks = json(text); break
    case '.csv': chunks = csv(text); break
    case '.html': chunks = markup(text, true); break
    case '.xml': chunks = markup(text, false); break
    default: return manual
  }
  return chunks?.length ? { parseStatus: 'parsed', label: '已解析', chunks } : manual
}
