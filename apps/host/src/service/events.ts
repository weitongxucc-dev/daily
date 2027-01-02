import { afterCommit, type DB } from '../db/index.ts'

type RunEvent = 'started' | 'step' | 'heartbeat' | 'paused' | 'completed' | 'failed' | 'cancelled'
export type Change =
  | { type: 'terminal.output', projectId: string, terminalId: string, seq: number, text: string }
  | { type: 'terminal.exit', projectId: string, terminalId: string, seq: number, state: string }
  | { type: `run.${RunEvent}`, projectId: string, runId: string, stepId?: string, leaseExpiresAt?: number }
  | { type: 'meeting.utterance', projectId: string | null, meetingId: string, utteranceId: string }
  | { type: 'delivery.updated', projectId: string, deliveryId: string }
  | { type: 'home.updated', projectId: string }
export type HostEvent = Change & { id: number, timestamp: number }
type Listener = (event: HostEvent) => void

export class EventBus {
  private sequence = 0
  private history: HostEvent[] = []
  private listeners = new Set<Listener>()
  private capacity: number

  constructor(capacity = 256) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) throw new RangeError('事件容量无效。')
    this.capacity = capacity
  }

  get listenerCount() { return this.listeners.size }

  publish(change: Change) {
    const event = Object.freeze({ ...change, id: ++this.sequence, timestamp: Date.now() })
    this.history[(event.id - 1) % this.capacity] = event
    for (const listener of this.listeners) {
      try {
        listener(event)
      } catch (error) {
        this.listeners.delete(listener)
        console.error('事件订阅已断开。')
      }
    }
  }

  subscribe(listener: Listener, projectId?: string, lastId?: number) {
    const filtered = (event: HostEvent) => {
      if (projectId === undefined && event.type.startsWith('terminal.')) return
      if (projectId === undefined || event.projectId === projectId) listener(event)
    }
    if (lastId !== undefined) {
      const end = this.sequence
      for (let offset = Math.max(lastId, end - this.history.length); offset < end; offset++) {
        filtered(this.history[offset % this.capacity])
      }
    }
    this.listeners.add(filtered)
    return () => this.listeners.delete(filtered)
  }
}

const buses = new WeakMap<DB, EventBus>()
export function eventsFor(db: DB) {
  let events = buses.get(db)
  if (!events) buses.set(db, events = new EventBus())
  return events
}

// Only committed identifiers leave the transaction. Fetch content via the scoped read routes.
export function notify(db: DB, change: Change) {
  afterCommit(db, () => {
    const bus = buses.get(db)
    bus?.publish(change)
    if (change.type !== 'home.updated' && change.type !== 'meeting.utterance' &&
        change.type !== 'run.heartbeat' && change.type !== 'run.step') {
      bus?.publish({ type: 'home.updated', projectId: change.projectId })
    }
  })
}
