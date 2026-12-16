// Windows app for BISMA. It opens the live website in its own window, so every screen update
// arrives automatically; reinstall only when the Windows installer itself changes.
const { app, BrowserWindow, shell, Menu, ipcMain, session, net } = require("electron");
const path = require("path");

const SITE = "https://bisma-app-3et.pages.dev/";
const HOME = SITE + "manage";
const isOurs = (url) => url.startsWith(SITE) || url.startsWith("blob:") || url.startsWith("data:") || url === "about:blank";

if (!app.requestSingleInstanceLock()) app.quit();
// Windows needs this id (same as the installer's appId) for taskbar grouping and notifications.
app.setAppUserModelId("app.bisma.desktop");
// Lets the website know it is inside the Windows app (it then skips the offline service worker).
app.userAgentFallback = app.userAgentFallback + " BismaDesktop/" + app.getVersion();

let win;
function show() { if (!win || win.isDestroyed()) return createWindow(); if (win.isMinimized()) win.restore(); win.show(); win.focus(); }

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 380, minHeight: 560,
    title: "BISMA", backgroundColor: "#FBF6EF", autoHideMenuBar: true,
    icon: path.join(__dirname, "icon.png"),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true, preload: path.join(__dirname, "preload.js") },
  });
  Menu.setApplicationMenu(null);
  win.loadURL(HOME);

  // Links to other sites (WhatsApp, Paystack, GitHub downloads) open in the normal browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isOurs(url)) return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true } };
    shell.openExternal(url); return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => { if (!isOurs(url)) { e.preventDefault(); shell.openExternal(url); } });

  // Receipts, reports and backups: save to Downloads and open the file when it's done.
  win.webContents.session.on("will-download", (_e, item) => {
    const fs = require("fs");
    const dir = app.getPath("downloads"); const ext = path.extname(item.getFilename()); const base = path.basename(item.getFilename(), ext);
    let file = path.join(dir, item.getFilename()); let n = 1;
    while (fs.existsSync(file)) file = path.join(dir, `${base} (${n++})${ext}`);
    item.setSavePath(file);
    item.once("done", (_ev, state) => { if (state === "completed") shell.openPath(file); });
  });

  // F5 / Ctrl+R reloads, Ctrl+Shift+I opens developer tools for troubleshooting.
  win.webContents.on("before-input-event", (e, input) => {
    if (input.type !== "keyDown") return;
    if (input.key === "F5" || (input.control && input.key.toLowerCase() === "r")) { win.webContents.reload(); e.preventDefault(); }
    if (input.control && input.shift && input.key.toLowerCase() === "i") { win.webContents.toggleDevTools(); e.preventDefault(); }
  });

  // Offline page instead of a blank window, but only when the main page really can't load.
  let retries = 0;
  win.webContents.on("did-finish-load", () => { if (win.webContents.getURL().startsWith(SITE)) retries = 0; });
  win.webContents.on("did-fail-load", (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3 || !url.startsWith(SITE)) return; // -3 = aborted (normal during a reload)
    if (retries < 3) { retries++; setTimeout(() => { if (!win.isDestroyed()) win.loadURL(url); }, 800 * retries); return; }
    retries = 0;
    const offline = !net.isOnline();
    win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(
      `<body style="font-family:Segoe UI,sans-serif;background:#FBF6EF;color:#5A3E36;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center">
       <div><h2>${offline ? "No internet connection" : "Couldn't open BISMA"}</h2>
       <p>${offline ? "BISMA needs the internet. Check your connection, then try again." : "The page didn't load. Please try again."}</p>
       <p style="opacity:.6;font-size:12px">${String(desc).replace(/[<>&]/g, "")} (${code})</p>
       <button onclick="location.href='${HOME}'" style="padding:10px 18px;border:0;border-radius:10px;background:#B76E79;color:#fff;font-weight:600;cursor:pointer">Try again</button></div>
       <script>addEventListener("online", () => { location.href = "${HOME}"; });</script></body>`));
  });
}

ipcMain.on("focus-window", show);
app.on("second-instance", show);
app.whenReady().then(async () => {
  // Always load the newest screens: drop the website's offline copy (service worker + cache) on every start.
  try { await session.defaultSession.clearStorageData({ storages: ["serviceworkers", "cachestorage"] }); } catch {}
  try { await session.defaultSession.clearCache(); } catch {}
  createWindow();
});
app.on("window-all-closed", () => app.quit());
