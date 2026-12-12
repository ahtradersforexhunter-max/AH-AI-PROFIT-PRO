const { app, BrowserWindow, session, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');

// Ensure persistent storage in %APPDATA%\AH TRADING across updates/reinstalls
app.setName('AH TRADING');
const userDataPath = path.join(app.getPath('appData'), 'AH TRADING');
app.setPath('userData', userDataPath);

const logFile = path.join(userDataPath, 'ah-trading.log');
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  try { fs.appendFileSync(logFile, line); } catch (_) {}
}

let mainWindow = null;
let backendProcess = null;
const BACKEND_PORT = process.env.PORT || 5000;

function resolveAppRoot() {
  return app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '..');
}

function findBackendEntry(rootDir) {
  const candidates = [
    path.join(rootDir, 'server.js'),
    path.join(rootDir, 'backend', 'server.js'),
    path.join(rootDir, 'backend', 'index.js'),
    path.join(rootDir, 'api', 'server.js'),
    path.join(rootDir, 'index.js')
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function findFrontendEntry(rootDir) {
  const candidates = [
    path.join(rootDir, 'dist', 'index.html'),
    path.join(rootDir, 'build', 'index.html'),
    path.join(rootDir, 'out', 'index.html'),
    path.join(rootDir, 'public', 'index.html'),
    path.join(rootDir, 'index.html')
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function waitForBackend(port, timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve) => {
    const check = () => {
      const req = http.get({ hostname: '127.0.0.1', port, path: '/', timeout: 1000 }, (res) => {
        res.resume();
        resolve(true);
      });
      req.on('error', () => {
        if (Date.now() - start >= timeoutMs) return resolve(false);
        setTimeout(check, 400);
      });
    };
    check();
  });
}

async function startBackend(rootDir) {
  const entry = findBackendEntry(rootDir);
  if (!entry) {
    log('No standalone Node backend entry found; running frontend with direct Firebase/API services.');
    return false;
  }
  log(`Starting backend: ${entry}`);
  backendProcess = spawn(process.execPath, [entry], {
    cwd: path.dirname(entry),
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      PORT: String(BACKEND_PORT),
      AH_TRADING_DATA_DIR: userDataPath
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  backendProcess.stdout.on('data', (d) => log(`[BACKEND] ${d.toString().trim()}`));
  backendProcess.stderr.on('data', (d) => log(`[BACKEND ERR] ${d.toString().trim()}`));
  backendProcess.on('exit', (code) => log(`Backend exited with code ${code}`));
  return await waitForBackend(BACKEND_PORT);
}

function stopBackend() {
  if (backendProcess && !backendProcess.killed) {
    log('Stopping backend process...');
    try {
      if (process.platform === 'win32') {
        spawn('taskkill', ['/pid', String(backendProcess.pid), '/f', '/t']);
      } else {
        backendProcess.kill('SIGTERM');
      }
    } catch (e) {
      log(`Backend shutdown error: ${e.message}`);
    }
    backendProcess = null;
  }
}

async function createWindow() {
  const rootDir = resolveAppRoot();
  const backendReady = await startBackend(rootDir);

  mainWindow = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 1024,
    minHeight: 680,
    title: 'AH TRADING',
    backgroundColor: '#0b0d12',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      partition: 'persist:ahtrading'
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  const frontendFile = findFrontendEntry(rootDir);
  if (frontendFile) {
    log(`Loading production frontend: ${frontendFile}`);
    await mainWindow.loadFile(frontendFile);
  } else if (backendReady) {
    log(`Loading frontend from backend on http://127.0.0.1:${BACKEND_PORT}`);
    await mainWindow.loadURL(`http://127.0.0.1:${BACKEND_PORT}`);
  } else {
    throw new Error(`Could not locate production frontend or backend in ${rootDir}`);
  }
}

app.whenReady().then(createWindow).catch((err) => {
  log(`Startup failure: ${err.stack || err.message}`);
  app.quit();
});

app.on('before-quit', stopBackend);
app.on('window-all-closed', () => {
  stopBackend();
  if (process.platform !== 'darwin') app.quit();
});
