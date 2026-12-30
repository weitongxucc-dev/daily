import electron, { app, BrowserWindow, dialog, session, protocol } from 'electron'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { HostSupervisor } from './host-supervisor.ts'
import { connect } from './ipc.ts'
import { projectBrowser, restrict, security } from './project-browser.ts'

const host = new HostSupervisor(process.env.DAILY_DATA_DIR || join(app.getPath('home'), '.daily'))
const page = 'daily://app/'
protocol.registerSchemesAsPrivileged([{ scheme: 'daily', privileges: { standard: true, secure: true } }])
let quitting = false
let stopped = false
function open() {
  const win = new BrowserWindow({
    width: 1320, height: 850, minWidth: 900, minHeight: 620, title: 'Daily',
    webPreferences: { ...security, preload: join(import.meta.dirname, 'preload.cjs') }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', e => e.preventDefault())
  connect(win, host, projectBrowser(win, electron, host), page)
  void win.loadURL(page).catch(() => dialog.showErrorBox('Daily', '页面未能打开，请重新启动。'))
}

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
app.on('before-quit', event => {
  if (stopped) return
  event.preventDefault()
  if (quitting) return
  quitting = true
  void host.stop().then(() => { stopped = true; app.quit() })
})
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.quit())
void app.whenReady().then(() => {
  protocol.handle('daily', async request => {
    if (request.url !== page && !/^daily:\/\/app\/assets\/[\w-]+\.(js|css)$/.test(request.url)) {
      return new Response(null, { status: 404 })
    }
    const asset = request.url === page ? 'index.html' : request.url.slice(page.length)
    try {
      const bytes = await readFile(join(import.meta.dirname, '../dist', asset))
      const mime = asset.endsWith('.js') ? 'text/javascript' : asset.endsWith('.css') ? 'text/css' : 'text/html'
      return new Response(bytes, { headers: { 'Content-Type': mime + '; charset=utf-8', 'X-Content-Type-Options': 'nosniff' } })
    } catch { return new Response(null, { status: 500 }) }
  })
  restrict(session.defaultSession)
  void host.start().catch(() => {
    if (!quitting) dialog.showErrorBox('Daily', '工作台未能启动，请检查是否已打开另一个窗口。')
  })
  open()
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length && !quitting) open() })
})
