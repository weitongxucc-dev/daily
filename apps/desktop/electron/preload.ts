import { contextBridge, ipcRenderer } from 'electron'
import type { Daily } from './transport.ts'

const api: Daily = {
  async request(path, method, body) {
    // Avoid Electron adding channel names and internal details to errors.
    const reply = await ipcRenderer.invoke('daily:request', path, method, body)
    if (reply.userMessage) throw new Error(reply.userMessage)
    return reply.value
  },
  subscribeEvents(listener) {
    const receive = (_: unknown, type: string) => listener(type)
    ipcRenderer.on('daily:event', receive)
    ipcRenderer.send('daily:subscribe')
    return () => {
      ipcRenderer.removeListener('daily:event', receive)
      if (!ipcRenderer.listenerCount('daily:event')) ipcRenderer.send('daily:unsubscribe')
    }
  },
  browser: command => ipcRenderer.invoke('daily:browser', command),
  app: Object.freeze({ platform: process.platform })
}
contextBridge.exposeInMainWorld('daily', Object.freeze(api))
