// The desktop window: starts the DocPar server if it is not running yet, and shows the app without a browser frame.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { app, BrowserWindow, Menu, dialog, ipcMain, session, shell, utilityProcess } from 'electron';

const here = import.meta.dirname;

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

// The packaged app runs its own server on any free port. The page still sees localhost:3000, because
// the browser part files saved documents under the page's address, and that must never change.
const PORT = app.isPackaged ? await freePort() : Number(process.env.PORT || 3000);
const URL_APP = `http://localhost:${app.isPackaged ? 3000 : PORT}`;
const URL_SERVER = `http://${app.isPackaged ? '127.0.0.1' : 'localhost'}:${PORT}`;
if (app.isPackaged) app.commandLine.appendSwitch('host-resolver-rules', `MAP localhost:3000 127.0.0.1:${PORT}`);
const TITLE_BAR_HEIGHT = 39;

let win = null;
let server = null;

const NAME = 'AIS-DocPar Studio';
app.setName(NAME);

/** The documents folder, taken over from before the app was renamed when there is one. */
function dataFolder(parent, suffix = '') {
  const [folder, old] = [NAME, 'DocPar Studio'].map((name) => path.join(parent, name + suffix));
  if (fs.existsSync(folder) || !fs.existsSync(old)) return folder;
  try {
    fs.renameSync(old, folder);
    return folder;
  } catch {
    return old; // in use or read-only
  }
}
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', dataFolder(app.getPath('appData')));

// The portable version keeps its documents next to its .exe, so they travel with it.
const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
if (app.isPackaged && portableDir) {
  const data = dataFolder(portableDir, ' Data');
  try {
    fs.mkdirSync(data, { recursive: true });
    fs.accessSync(data, fs.constants.W_OK);
    app.setPath('userData', data);
  } catch {
    // A read-only place: use the normal folder for app data.
  }
}

/** 'app' when DocPar answers, 'other' when some other program has the port, 'none' when nothing does. */
async function whoAnswers() {
  try {
    const page = await (await fetch(URL_SERVER, { signal: AbortSignal.timeout(5000) })).text();
    return page.includes(`<title>${NAME}`) ? 'app' : 'other';
  } catch {
    return 'none';
  }
}

async function ensureServer() {
  if (!app.isPackaged) {
    const found = await whoAnswers();
    if (found === 'app') return;
    if (found === 'other') throw new Error(`Another program is using port ${PORT}. Close it and open ${NAME} again.`);
  }

  let log = '';
  let ended = false;
  const env = { ...process.env, PORT: String(PORT) };
  server = app.isPackaged
    ? utilityProcess.fork(path.join(here, '..', 'server.mjs'), [], {
        cwd: app.getPath('userData'), // a .env file with API keys can be put here
        env: { ...env, HOST: '127.0.0.1', NODE_ENV: 'production' },
        stdio: 'pipe',
      })
    : spawn('node', ['--import', 'tsx', 'server.ts'], { cwd: path.join(here, '..'), env, windowsHide: true });
  const keep = (chunk) => { log = (log + chunk).slice(-1500); };
  server.stdout.on('data', keep);
  server.stderr.on('data', keep);
  server.on('error', (e) => { ended = true; keep(e.message ?? e); });
  server.on('exit', () => { ended = true; });

  for (const deadline = Date.now() + 60000; Date.now() < deadline && !ended; ) {
    if ((await whoAnswers()) === 'app') return;
    await new Promise((done) => setTimeout(done, 150));
  }
  throw new Error(`The DocPar server did not start.\n\n${log}`);
}

/** Set while the window waits for the page to finish saving. */
let closing = null;

async function askToClose(message) {
  closing = null;
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    message,
    detail: 'If you close now, those changes are lost.',
    buttons: ['Keep open', 'Close anyway'],
    defaultId: 0,
    cancelId: 0,
  });
  if (response === 1) win?.destroy();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 560,
    show: false,
    backgroundColor: '#F0F0F0',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#185ABD', symbolColor: '#FFFFFF', height: TITLE_BAR_HEIGHT },
    webPreferences: { preload: path.join(here, 'preload.cjs') },
  });
  win.once('ready-to-show', () => {
    win.maximize();
    win.show();
  });

  const { webContents } = win;
  webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin === URL_APP) return;
    event.preventDefault();
    if (/^https?:/.test(url)) void shell.openExternal(url);
  });
  // The page holds the window open while its last changes are being saved, and then says 'ready-to-close'.
  webContents.on('will-prevent-unload', () => {
    clearTimeout(closing);
    closing = setTimeout(() => void askToClose('Saving your latest changes is taking a long time.'), 10000);
  });
  return win.loadURL(URL_APP);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  ipcMain.on('title-bar', (_event, color) => {
    if (/^#[0-9a-f]{6}$/i.test(color)) win?.setTitleBarOverlay({ color, symbolColor: '#FFFFFF', height: TITLE_BAR_HEIGHT });
  });
  ipcMain.on('ready-to-close', (_event, saved) => {
    if (!closing) return;
    clearTimeout(closing);
    closing = null;
    if (saved) win?.close();
    else void askToClose('Your latest changes could not be saved.');
  });
  app.on('window-all-closed', () => app.quit());
  app.on('quit', () => server?.kill());
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((contents, _permission, decide) =>
      decide(contents.getURL().startsWith(`${URL_APP}/`))
    );
    try {
      await ensureServer();
      await createWindow();
    } catch (e) {
      dialog.showErrorBox(`${NAME} could not open`, e.message);
      app.quit();
    }
  });
}
