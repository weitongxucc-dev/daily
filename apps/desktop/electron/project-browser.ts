import type { BrowserWindow, WebContentsView, Session } from 'electron'
import type { BrowserCommand, Rect } from './transport.ts'
import type { HostSupervisor } from './host-supervisor.ts'

export const security = Object.freeze({ sandbox: true, nodeIntegration: false, contextIsolation: true,
  webSecurity: true, webviewTag: false, allowRunningInsecureContent: false })

export function partition(projectId: string) {
  if (typeof projectId !== 'string' || !/^[a-z0-9-]{1,64}$/.test(projectId)) throw new Error('请选择项目。')
  return 'persist:daily-project-' + projectId
}

export function allowed(url: string) {
  if (typeof url !== 'string' || !URL.canParse(url)) return false
  const u = new URL(url)
  return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password
}

export function restrict(session: Session) {
  session.setPermissionRequestHandler((_c, _p, answer) => answer(false))
  session.setPermissionCheckHandler(() => false)
  session.on('will-download', e => e.preventDefault())
}

const isolated = new WeakSet<Session>()
export function projectBrowser(win: BrowserWindow, electron: typeof import('electron'), host: HostSupervisor) {
  let view: WebContentsView | undefined
  function close() {
    if (!view) return
    if (!win.isDestroyed()) win.contentView.removeChildView(view)
    if (!view.webContents.isDestroyed()) view.webContents.close()
    view = undefined
  }
  win.on('closed', close)
  win.webContents.on('did-start-loading', close)
  win.webContents.on('render-process-gone', close)
  function resize(r: Rect) {
    const [w, h] = win.getContentSize()
    if (!view || ![r.x, r.y, r.width, r.height].every(Number.isFinite)) return false
    const x = Math.max(Math.floor(w * .3), Math.round(r.x)), y = Math.max(74, Math.round(r.y))
    view.setBounds({ x, y, width: Math.max(0, Math.min(w - x, Math.floor(r.width))),
      height: Math.max(0, Math.min(h - y, Math.floor(r.height))) })
    return true
  }
  return async (command: BrowserCommand) => {
    if (command.action === 'resize') return resize(command.bounds)
    close()
    if (command.action === 'close') return true
    if (command.action !== 'open' || !allowed(command.url)) return false
    const session = electron.session.fromPartition(partition(command.projectId))
    if (!isolated.has(session)) {
      restrict(session)
      session.webRequest.onBeforeRequest((request, done) => {
        let cancel = true
        try {
          // Also block localhost aliases and redirects to the private daemon.
          cancel = !allowed(request.url) || new URL(request.url).port === new URL(host.url).port
        } catch { cancel = true }
        done({ cancel })
      })
      isolated.add(session)
    }
    const next = view = new electron.WebContentsView({ webPreferences: { ...security, session } })
    const contents = next.webContents
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-frame-navigate', e => { if (!allowed(e.url)) e.preventDefault() })
    contents.on('will-redirect', e => { if (!allowed(e.url)) e.preventDefault() })
    try {
      if (!resize(command.bounds)) throw new Error()
      win.contentView.addChildView(next)
      await contents.loadURL(command.url)
      return view === next
    } catch {
      if (view === next) close()
      return false
    }
  }
}
