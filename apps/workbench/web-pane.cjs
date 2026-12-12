const { WebContentsView } = require("electron");
const { matchesDesktopSender } = require("./desktop-ipc.cjs");

function valid(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch { return false; }
}

exports.installWebPane = function(win, origin, ipc) {
  let view;
  const host = win.webContents;
  const channel = "daily:web-pane";
  function close() {
    if (!view) return;
    const old = view;
    view = null;
    win.contentView.removeChildView(old);
    if (!old.webContents.isDestroyed()) old.webContents.close();
  }
  function create() {
    const child = new WebContentsView({webPreferences:{
      partition:"daily-web-" + require("node:crypto").randomUUID(),
      sandbox:true, contextIsolation:true, nodeIntegration:false, webSecurity:true,
      navigateOnDragDrop:false, disableHtmlFullscreenWindowResize:true
    }});
    const page = child.webContents;
    const session = page.session;
    session.setPermissionRequestHandler((_wc,_permission,done) => done(false));
    session.setPermissionCheckHandler(() => false);
    session.on("will-download", e => e.preventDefault());
    session.webRequest.onBeforeRequest((request, done) => done({cancel: !valid(request.url)}));
    page.setWindowOpenHandler(() => ({action:"deny"}));
    for (const event of ["will-navigate","will-redirect"])
      page.on(event,(e,url)=>{ if(!valid(url)) e.preventDefault(); });
    function send(error = false) {
      if (view !== child || host.isDestroyed() || page.isDestroyed()) return;
      const url = page.getURL();
      host.send(channel,{url:valid(url) ? url : "", error, loading:page.isLoadingMainFrame(),
        back:page.navigationHistory.canGoBack(), forward:page.navigationHistory.canGoForward()});
    }
    for (const event of ["did-start-loading","did-stop-loading","did-navigate","did-navigate-in-page"])
      page.on(event,()=>send());
    page.on("did-fail-load",(_e,code,_description,_url,main)=>{ if(main && code!==-3) send(true); });
    child.setVisible(false);
    win.contentView.addChildView(child);
    return child;
  }
  ipc.handle(channel, (event, action, data) => {
    if (!matchesDesktopSender(event,host,origin+"/")) throw Error("只允许主工作台打开网页");
    if (action === "close") return close();
    if (action === "open") {
      if (typeof data !== "string" || !valid(data)) throw Error("请输入不含账号密码的 HTTPS 网址");
      if (!view) view = create();
      const current = view;
      current.webContents.loadURL(data).catch(err=>{
        if (view===current && err.code !== "ERR_ABORTED" && !host.isDestroyed()) host.send(channel,{error:true});
      });
      return;
    }
    if (!view) return;
    const page = view.webContents;
    if (action==="layout") {
      if (!data) return view.setVisible(false);
      const [width,height] = win.getContentSize();
      const [x,y,w,h] = ["x","y","width","height"].map(key=>Math.round(data[key] * host.getZoomFactor()));
      if (![x,y,w,h].every(Number.isFinite) || x<0 || y<58 || w<80 || h<48 ||
          x+w>width+2 || y+h>height+2) return view.setVisible(false);
      view.setBounds({x,y,width:w,height:h});
      view.setVisible(true);
    }
    if (action==="back" && page.navigationHistory.canGoBack()) page.navigationHistory.goBack();
    if (action==="forward" && page.navigationHistory.canGoForward()) page.navigationHistory.goForward();
    if (action==="reload") page.reload();
  });
  host.on("did-start-navigation",(_e,_url,same,main)=>{ if (main && !same) close(); });
  win.once("close",close);
  win.once("closed",()=>ipc.removeHandler(channel));
};
