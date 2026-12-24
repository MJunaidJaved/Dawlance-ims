import { app, BrowserWindow, ipcMain, dialog } from 'electron';
import { spawn } from 'child_process';
import type { ChildProcessWithoutNullStreams } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as net from 'net';
import { buildReceiptBuffer } from './escpos-receipt.js';
import { printRawBuffer } from './print-raw-windows.js';

const IS_DEV = !app.isPackaged;

let backendProcess: ChildProcessWithoutNullStreams | null = null;
let mainWindow: BrowserWindow | null = null;
let backendPort = 3420;

/* ── Port finder ── */

function findAvailablePort(preferred: number): Promise<number> {
  return new Promise<number>((resolve) => {
    const server = net.createServer();
    server.listen(preferred, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
    server.on('error', () => {
      const fallback = net.createServer();
      fallback.listen(0, '127.0.0.1', () => {
        const { port } = fallback.address() as net.AddressInfo;
        fallback.close(() => resolve(port));
      });
    });
  });
}

/* ── Backend startup ── */

interface StartConfig {
  dbDir: string;
  logsDir: string;
  uploadsDir: string;
}

async function startBackend(config: StartConfig): Promise<void> {
  const port = await findAvailablePort(3420);
  backendPort = port;

  const backendEntry = IS_DEV
    ? path.join(__dirname, '../../backend/dist/src/server.js')
    : path.join(process.resourcesPath, 'backend', 'dist', 'src', 'server.js');

  const logFile = path.join(config.logsDir, `backend-${Date.now()}.log`);
  const logStream = fs.createWriteStream(logFile, { flags: 'a' });

  // On Windows, 'node' is in PATH when Node.js is installed (dev) or bundled (prod).
  const nodeExec = process.platform === 'win32' ? 'node.exe' : 'node';

  backendProcess = spawn(nodeExec, [backendEntry], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      DB_PATH: path.join(config.dbDir, 'dawlance.db'),
      LOG_DIR: config.logsDir,
      UPLOADS_DIR: config.uploadsDir,
      // The backend runs as a plain Node process, so it can't read Electron's
      // process.resourcesPath itself — hand it the catalog photos path directly.
      ...(IS_DEV ? {} : { CATALOG_IMAGES_DIR: path.join(process.resourcesPath, 'catalog-images') }),
    },
    // 4th stdio fd 'ipc' enables process.send() / process.on('message', ...)
    stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
    windowsHide: true,
  }) as ChildProcessWithoutNullStreams;

  backendProcess.stdout.on('data', (chunk: Buffer) => {
    logStream.write(chunk);
    if (IS_DEV) process.stdout.write(`[backend] ${chunk}`);
  });
  backendProcess.stderr.on('data', (chunk: Buffer) => {
    logStream.write(chunk);
    if (IS_DEV) process.stderr.write(`[backend] ${chunk}`);
  });

  backendProcess.on('error', (err) => {
    logStream.write(`[backend-error] ${err.message}\n`);
    void dialog.showErrorBox('Server Error',
      'The application server failed to start. Please restart the app.');
  });

  backendProcess.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      logStream.write(`[backend-exit] code: ${code}\n`);
      void dialog.showErrorBox('Server Error',
        'The application server stopped unexpectedly. Please restart the app.');
    }
    backendProcess = null;
  });
}

/* ── Health check ── */

async function waitForBackend(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Not ready yet
    }
    await new Promise<void>(r => setTimeout(r, 200));
  }
  throw new Error(`Backend did not start within ${timeoutMs}ms`);
}

/* ── Splash screen ── */

function showSplash(): BrowserWindow {
  const splash = new BrowserWindow({
    width: 400,
    height: 300,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    webPreferences: { nodeIntegration: false, contextIsolation: true },
  });
  splash.loadFile(path.join(__dirname, '../assets/splash.html'));
  return splash;
}

/* ── Main window ── */

function createMainWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 600,
    title: 'Dawlance IMS',
    backgroundColor: '#1A1A1A',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      devTools: IS_DEV,
      webSecurity: true,
    },
  });

  if (IS_DEV) {
    void win.loadURL('http://localhost:5173');
  } else {
    void win.loadFile(path.join(process.resourcesPath, 'frontend', 'index.html'));
  }

  win.once('ready-to-show', () => {
    win.show();
    win.focus();
    if (IS_DEV) win.webContents.openDevTools({ mode: 'right' });
  });

  win.webContents.on('before-input-event', (_event, input) => {
    if (input.key === 'F12') win.webContents.toggleDevTools();
  });

  win.on('closed', () => { mainWindow = null; });

  if (IS_DEV) {
    win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
      const tag = ['LOG', 'WARN', 'ERROR', 'DEBUG'][level] ?? 'LOG';
      console.log(`[renderer:${tag}] ${message} (${sourceId}:${line})`);
    });
  }

  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('http://127.0.0.1') && !url.startsWith('file://')) {
      event.preventDefault();
    }
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  mainWindow = win;
}

/* ── IPC handlers ── */

ipcMain.handle('get-backend-url', () => `http://127.0.0.1:${backendPort}`);
ipcMain.handle('get-app-version', () => app.getVersion());

ipcMain.handle('print-receipt', async (_event, html: string) => {
  const printWin = new BrowserWindow({
    show: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true },
  });
  await printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  await new Promise<void>((resolve) => {
    printWin.webContents.print({ silent: false }, () => {
      printWin.close();
      resolve();
    });
  });
});

ipcMain.handle('list-printers', async () => {
  if (!mainWindow) return [];
  const printers = await mainWindow.webContents.getPrintersAsync();
  return printers.map(p => p.name);
});

ipcMain.handle('print-escpos', async (_event, payload: { data: any; copyTypes: string[]; printerName?: string }) => {
  try {
    const printerName = payload.printerName;
    if (!printerName) {
      return { success: false, error: 'No printer selected' };
    }
    const buffer = buildReceiptBuffer(payload.data, payload.copyTypes, 80);
    await printRawBuffer(buffer, printerName);
    return { success: true };
  } catch (err) {
    return { success: false, error: (err as Error).message };
  }
});

ipcMain.handle('select-file', async (_event, filters: { name: string; extensions: string[] }[]) => {
  const result = await dialog.showOpenDialog({ properties: ['openFile'], filters });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

ipcMain.handle('save-file', async (_event, defaultName: string, data: Buffer) => {
  const result = await dialog.showSaveDialog({ defaultPath: defaultName });
  if (result.canceled || !result.filePath) return false;
  fs.writeFileSync(result.filePath, data);
  return true;
});

ipcMain.on('window-minimize', () => mainWindow?.minimize());
ipcMain.on('window-maximize', () => {
  if (mainWindow?.isMaximized()) mainWindow.unmaximize();
  else mainWindow?.maximize();
});
ipcMain.on('window-close', () => mainWindow?.close());

/* ── App lifecycle ── */

app.on('ready', () => {
  void (async () => {
    const userDataPath = app.getPath('userData');
    const dbDir = path.join(userDataPath, 'data');
    const logsDir = path.join(userDataPath, 'logs');
    const uploadsDir = path.join(userDataPath, 'uploads');

    fs.mkdirSync(dbDir, { recursive: true });
    fs.mkdirSync(logsDir, { recursive: true });
    fs.mkdirSync(uploadsDir, { recursive: true });

    const splash = showSplash();

    await startBackend({ dbDir, logsDir, uploadsDir });
    await waitForBackend(`http://127.0.0.1:${backendPort}/api/health`, 30_000);

    createMainWindow();

    mainWindow!.once('ready-to-show', () => {
      splash.destroy();
    });
  })();
});

app.on('before-quit', () => {
  if (backendProcess) {
    backendProcess.send({ type: 'shutdown' });
    setTimeout(() => {
      if (backendProcess && !backendProcess.killed) {
        backendProcess.kill();
      }
    }, 5000).unref();
  }
});

app.on('window-all-closed', () => {
  if (backendProcess) {
    backendProcess.kill();
  }
  app.quit();
});
