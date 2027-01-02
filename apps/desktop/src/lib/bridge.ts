import { useEffect, useState } from 'react'
import { failure, safeMessage, type Daily, type Method } from '../../electron/transport.ts'

declare global { interface Window { daily?: Daily } }
export { failure, safeMessage }
export async function api<T = unknown>(path: string, method: Method = 'GET', body?: object): Promise<T> {
  if (window.daily) return await window.daily.request(path, method, body) as T
  if (location.hostname !== '127.0.0.1' || location.protocol !== 'http:') throw new Error(failure)
  const response = await fetch('/api' + path, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), redirect: 'error'
  })
  if (!response.ok) {
    const problem = await response.json().catch(() => null)
    throw new Error(safeMessage(problem?.userMessage))
  }
  return response.json()
}

const changes = new EventTarget()
export function refresh(type = 'connected') {
  changes.dispatchEvent(new CustomEvent('refresh', { detail: type }))
}
export function refreshSpeechPolicy() {
  refresh('/audio/policy')
  refresh('/audio/preflight')
}
function relevant(path: string, type: string) {
  if (type === 'connected' || type === 'offline' || path === type) return true
  if (type === 'meeting.utterance') return path.startsWith('/meetings')
  if (type === 'delivery.updated') return path.includes('/deliveries')
  if (type.startsWith('run.')) return path.startsWith('/traces') || path.endsWith('/board') || path.startsWith('/home')
  return type === 'home.updated' && (path.startsWith('/home') || path.startsWith('/projects/') || path.startsWith('/bots'))
}

export type Load<T> = { data?: T, error?: boolean, retry: () => void, replace: (data: T) => void }
export function useData<T>(path: string, interval = 0): Load<T> {
  const [state, set] = useState<{ path: string, data?: T, error?: boolean }>()
  useEffect(() => {
    if (!path) return
    let version = 0
    function read() {
      const current = ++version
      api<T>(path).then(data => {
        if (current === version) set({ path, data })
      }, () => {
        if (current === version) set(old => old?.path === path && old.data != null ? old : { path, error: true })
      })
    }
    function update(event: Event) {
      const type = (event as CustomEvent<string>).detail
      if (relevant(path, type)) read()
    }
    changes.addEventListener('refresh', update)
    const timer = interval ? setInterval(read, interval) : undefined
    read()
    return () => { version++; clearInterval(timer); changes.removeEventListener('refresh', update) }
  }, [path, interval])
  return { ...(state?.path === path ? state : {}), retry: () => refresh(path), replace: data => set({path, data}) }
}

export type Project = { projectId: string, name: string }
export type Message = { messageId: string, content: string, createdAt: number, botId: string | null }
export type Dissent = { dissentId: string, reviewerBotId: string, draftVersion: number, verdict: string,
  rationale: string | null, status: 'open' | 'resolved', resolution: string | null, note: string | null }
export type Conversation = {
  conversationId: string, projectId: string | null, title: string, participantBotIds: string[], messages: Message[],
  authorBotId: string | null, frozenAt: number | null, version: number | null, factRev?: number,
  blocks?: { section: string, content: string }[], dissents?: Dissent[], factDeltaPending?: boolean,
  pending_independent_review: number | null
}
export type ProjectDocument = { documentId: string, title: string }
export type Skill = { name: string, description: string }
export type Bot = { botId: string, name: string, always_active: number, active: number, member?: number }
export type Engine = { engine: string, available: boolean }
export type Speech = { captureEnabled: boolean, liveAsrEnabled: boolean, offlineOnly: boolean, asrEngine: string }
export type AudioCheck = { mic: { permission: string, configured: boolean, deviceAvailable: boolean } }
export type HomeData = { count: number, groups: { category: string, items: {
  projectId: string, itemId?: string, reason: string }[] }[] }
export const engineNames: Record<string, string> = {
  claude: 'Claude', codex: 'Codex', pi: 'Pi', opencode: 'OpenCode', scripted: '离线演练'
}
