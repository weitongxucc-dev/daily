// RC1 intentionally deduplicates by order. RC2 will use the event as well.
export function channel() {
  const records = new Map()
  return {
    notify(order, event, deliver) {
      const key = order
      if (records.has(key)) return records.get(key)
      const entry = { event, failures: 0, sent: false }
      records.set(key, entry)
      for (let attempt = 0; attempt < 3; attempt++) {
        if (deliver()) {
          entry.sent = true
          break
        }
        entry.failures++
      }
      return entry
    },
    resend(entry, authorized, deliver) {
      if (!authorized || entry.sent) return false
      entry.sent = deliver()
      return entry.sent
    }
  }
}
