import { ipcMain, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { setTimeout as sleep } from 'node:timers/promises'
import type { HostSupervisor } from './host-supervisor.ts'
import { events, failure, HostRejection, requestHost, type Daily } from './transport.ts'

export function connect(win: BrowserWindow, host: HostSupervisor, browser: Daily['browser'], page: string) {
  const contents = win.webContents
  const trusted = (e: IpcMainEvent | IpcMainInvokeEvent) =>
    e.sender === contents && e.senderFrame === contents.mainFrame && e.senderFrame?.url === page
  ipcMain.handle('daily:request', async (e, path, method, body) => {
    try {
      if (trusted(e)) return { value: await requestHost(await host.start(), path, method, body) }
    } catch (error) {
      return { userMessage: error instanceof HostRejection ? error.message : failure }
    }
    return { userMessage: failure }
  })
  let navigation = 0
  ipcMain.handle('daily:browser', async (e, command) => {
    try {
      if (!trusted(e)) return false
      if (command.action === 'resize') return await browser(command)
      const current = ++navigation
      if (command.action === 'open') {
        const projects = await requestHost(host.url, '/projects') as {projectId: string}[]
        if (navigation !== current || contents.isDestroyed() || !projects.some(row => row.projectId === command.projectId)) return false
      }
      return await browser(command)
    } catch { return false }
  })
  let stream: AbortController | undefined
  function stop() { navigation++; stream?.abort(); stream = undefined }
  async function listen(signal: AbortSignal) {
    while (!signal.aborted && !contents.isDestroyed()) {
      try {
        for await (const type of events(await host.start(), signal)) {
          if (signal.aborted || contents.isDestroyed()) return
          contents.send('daily:event', type)
        }
      } catch {
        if (signal.aborted) return
      }
      if (signal.aborted || contents.isDestroyed()) return
      contents.send('daily:event', 'offline')
      if (host.closed) return
      await sleep(1000, undefined, { signal })
    }
  }
  function start(e: IpcMainEvent) {
    if (!trusted(e) || stream) return
    const controller = stream = new AbortController()
    void listen(controller.signal).catch(() => {
      if (!controller.signal.aborted && !contents.isDestroyed()) console.warn('工作台动态更新已中断。')
    }).finally(() => {
      if (stream === controller) stream = undefined
    })
  }
  function unsubscribe(e: IpcMainEvent) { if (trusted(e)) stop() }
  ipcMain.on('daily:subscribe', start)
  ipcMain.on('daily:unsubscribe', unsubscribe)
  contents.on('did-start-loading', stop)
  contents.on('render-process-gone', stop)
  win.once('closed', () => {
    stop()
    ipcMain.removeHandler('daily:request')
    ipcMain.removeHandler('daily:browser')
    ipcMain.off('daily:subscribe', start)
    ipcMain.off('daily:unsubscribe', unsubscribe)
  })
}
