export function subscribeEvents(listener: (type: string) => void) {
  if (window.daily) return window.daily.subscribeEvents(listener)
  if (location.hostname !== '127.0.0.1' || location.protocol !== 'http:') {
    listener('offline')
    return () => undefined
  }
  const stream = new EventSource('/api/events')
  stream.onmessage = e => listener(e.data)
  stream.onerror = () => listener('offline')
  return () => stream.close()
}
