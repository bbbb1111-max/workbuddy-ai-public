import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Notification,
  powerSaveBlocker,
  screen,
  session,
  shell,
} from 'electron';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { startWorkBuddyBackend, type BackendServerHandle } from './server/httpServer';

let mainWindow: BrowserWindow | null = null;
let backendHandle: BackendServerHandle | null = null;
const isDev = !app.isPackaged;

let powerBlockerId: number | null = null;
let powerBlockerMode: 'prevent-display-sleep' | 'prevent-app-suspension' | null = null;

function updatePowerSaveBlocker(enabled: boolean, lockScreenMode: 'keep-awake' | 'system') {
  const desiredType =
    lockScreenMode === 'keep-awake' ? 'prevent-display-sleep' : 'prevent-app-suspension';

  if (!enabled) {
    if (powerBlockerId !== null && powerSaveBlocker.isStarted(powerBlockerId)) {
      powerSaveBlocker.stop(powerBlockerId);
    }
    powerBlockerId = null;
    powerBlockerMode = null;
    return { active: false, id: null, mode: null };
  }

  if (
    powerBlockerId !== null &&
    powerSaveBlocker.isStarted(powerBlockerId) &&
    powerBlockerMode === desiredType
  ) {
    return { active: true, id: powerBlockerId, mode: powerBlockerMode };
  }

  if (powerBlockerId !== null && powerSaveBlocker.isStarted(powerBlockerId)) {
    powerSaveBlocker.stop(powerBlockerId);
  }

  powerBlockerId = powerSaveBlocker.start(desiredType);
  powerBlockerMode = desiredType;
  return {
    active: powerSaveBlocker.isStarted(powerBlockerId),
    id: powerBlockerId,
    mode: desiredType,
  };
}

async function applyNetworkProxy(
  mode: 'direct' | 'system' | 'custom',
  customProxyUrl?: string
): Promise<{ ok: boolean; mode: string; message: string }> {
  try {
    if (mode === 'direct') {
      await session.defaultSession.setProxy({ mode: 'direct' });
      return { ok: true, mode, message: '已切换为直接连接' };
    }
    if (mode === 'system') {
      await session.defaultSession.setProxy({ mode: 'system' });
      return { ok: true, mode, message: '已跟随系统代理配置' };
    }
    const rules = (customProxyUrl || '').trim();
    if (!rules) {
      return { ok: false, mode, message: '请输入有效的代理地址，例如 http://127.0.0.1:7890' };
    }
    await session.defaultSession.setProxy({
      mode: 'fixed_servers',
      proxyRules: rules,
      proxyBypassRules: 'localhost,127.0.0.1,<local>',
    });
    return { ok: true, mode, message: `已启用自定义代理：${rules}` };
  } catch (err: unknown) {
    return {
      ok: false,
      mode,
      message: err instanceof Error ? err.message : '应用代理失败',
    };
  }
}

interface SavedWindowBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
  isMaximized?: boolean;
}

function getSafeWindowBounds(): SavedWindowBounds {
  const fallback: SavedWindowBounds = { width: 1360, height: 860, isMaximized: false };
  const saved = backendHandle?.db.getSetting<SavedWindowBounds | null>('windowBounds', null);
  if (!saved || typeof saved.width !== 'number' || typeof saved.height !== 'number') {
    return fallback;
  }
  const width = Math.max(1020, Math.min(saved.width, 3840));
  const height = Math.max(660, Math.min(saved.height, 2160));
  if (typeof saved.x === 'number' && typeof saved.y === 'number') {
    const displays = screen.getAllDisplays();
    const visibleOnAnyDisplay = displays.some((d) => {
      const b = d.workArea;
      return saved.x! >= b.x - 100 && saved.x! < b.x + b.width - 80 && saved.y! >= b.y - 40 && saved.y! < b.y + b.height - 80;
    });
    if (visibleOnAnyDisplay) {
      return { x: saved.x, y: saved.y, width, height, isMaximized: Boolean(saved.isMaximized) };
    }
  }
  return { width, height, isMaximized: Boolean(saved.isMaximized) };
}

function createWindow() {
  const iconCandidate = path.join(__dirname, '../build/icon.png');
  const savedBounds = getSafeWindowBounds();
  mainWindow = new BrowserWindow({
    x: savedBounds.x,
    y: savedBounds.y,
    width: savedBounds.width,
    height: savedBounds.height,
    minWidth: 1020,
    minHeight: 660,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#111112',
    icon: fs.existsSync(iconCandidate) ? iconCandidate : undefined,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  let saveBoundsTimer: NodeJS.Timeout | null = null;
  const persistWindowBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed() || !backendHandle) return;
    const isMax = mainWindow.isMaximized();
    const b = isMax ? mainWindow.getNormalBounds() : mainWindow.getBounds();
    backendHandle.db.setSetting('windowBounds', {
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      isMaximized: isMax,
    });
  };
  const scheduleSaveBounds = () => {
    if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
    saveBoundsTimer = setTimeout(persistWindowBounds, 350);
  };

  mainWindow.once('ready-to-show', () => {
    if (savedBounds.isMaximized) mainWindow?.maximize();
    mainWindow?.show();
  });

  mainWindow.on('resize', scheduleSaveBounds);
  mainWindow.on('move', scheduleSaveBounds);
  mainWindow.on('close', persistWindowBounds);
  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:state', true);
    scheduleSaveBounds();
  });
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:state', false);
    scheduleSaveBounds();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else if (isDev) {
    mainWindow.loadURL('http://localhost:5173').catch(() => {
      mainWindow?.loadFile(path.join(__dirname, '../dist/index.html'));
    });
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ---- Backend URL Discovery IPC ----
ipcMain.handle('backend:get-url', () => backendHandle?.baseUrl || 'http://127.0.0.1:18789');

// ---- Window Controls IPC ----
ipcMain.handle('window:minimize', () => mainWindow?.minimize());
ipcMain.handle('window:maximize-toggle', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.handle('window:close', () => mainWindow?.close());
ipcMain.handle('window:is-maximized', () => mainWindow?.isMaximized() ?? false);
ipcMain.handle('window:reload', () => mainWindow?.webContents.reload());
ipcMain.handle('window:toggle-devtools', () => {
  if (!mainWindow) return;
  if (mainWindow.webContents.isDevToolsOpened()) mainWindow.webContents.closeDevTools();
  else mainWindow.webContents.openDevTools({ mode: 'detach' });
});
ipcMain.handle(
  'window:edit-action',
  (_event, action: 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll') => {
    mainWindow?.webContents[action]();
  }
);

// ---- OS System Integration IPC ----
ipcMain.handle('sys:get-status', () => {
  let openAtLogin = false;
  try {
    openAtLogin = app.getLoginItemSettings().openAtLogin;
  } catch {
    openAtLogin = false;
  }
  return {
    platform: process.platform,
    hostname: os.hostname(),
    username: os.userInfo().username,
    arch: process.arch,
    electronVersion: process.versions.electron,
    nodeVersion: process.versions.node,
    appVersion: app.getVersion(),
    userDataPath: backendHandle?.db.baseDir || path.join(os.homedir(), '.workbuddy-studio'),
    dbPath: backendHandle?.db.dbPath || path.join(os.homedir(), '.workbuddy-studio', 'workbuddy.db'),
    modelsJsonPath:
      backendHandle?.db.modelsJsonPath || path.join(os.homedir(), '.workbuddy-studio', 'models.json'),
    mcpJsonPath:
      backendHandle?.db.mcpJsonPath || path.join(os.homedir(), '.workbuddy-studio', 'mcp.json'),
    backendUrl: backendHandle?.baseUrl || 'http://127.0.0.1:18789',
    openAtLogin,
    powerSaveActive: powerBlockerId !== null && powerSaveBlocker.isStarted(powerBlockerId),
    powerSaveMode: powerBlockerMode,
    isPackaged: app.isPackaged,
  };
});

ipcMain.handle(
  'sys:set-power-save',
  (_event, payload: { enabled: boolean; lockScreenMode: 'keep-awake' | 'system' }) =>
    updatePowerSaveBlocker(payload.enabled, payload.lockScreenMode)
);

ipcMain.handle('sys:set-auto-launch', (_event, enabled: boolean) => {
  try {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      path: process.execPath,
      args: app.isPackaged ? [] : [path.resolve(__dirname, '..')],
    });
    const actual = app.getLoginItemSettings().openAtLogin;
    return {
      ok: true,
      enabled: actual,
      message: actual ? '已写入系统开机启动项' : '已取消开机自动启动',
    };
  } catch (err: unknown) {
    return {
      ok: false,
      enabled: false,
      message: err instanceof Error ? err.message : '修改启动项权限不足',
    };
  }
});

ipcMain.handle(
  'sys:set-proxy',
  async (_event, payload: { mode: 'direct' | 'system' | 'custom'; customProxyUrl?: string }) =>
    applyNetworkProxy(payload.mode, payload.customProxyUrl)
);

ipcMain.handle('sys:open-external', async (_event, url: string) => {
  if (url.startsWith('http://') || url.startsWith('https://')) {
    await shell.openExternal(url);
    return true;
  }
  return false;
});

ipcMain.handle('sys:open-path', async (_event, filePath: string) => {
  if (filePath && fs.existsSync(filePath)) {
    await shell.openPath(filePath);
    return true;
  }
  return false;
});

ipcMain.handle('sys:reveal-path', (_event, filePath: string) => {
  if (filePath && fs.existsSync(filePath)) {
    shell.showItemInFolder(filePath);
    return filePath;
  }
  return '';
});

ipcMain.handle('sys:open-data-dir', async () => {
  const dir = backendHandle?.db.baseDir || path.join(os.homedir(), '.workbuddy-studio');
  fs.mkdirSync(dir, { recursive: true });
  await shell.openPath(dir);
  return dir;
});

ipcMain.handle('models:reveal-file', () => {
  const file =
    backendHandle?.db.modelsJsonPath || path.join(os.homedir(), '.workbuddy-studio', 'models.json');
  if (!fs.existsSync(file) && backendHandle) {
    backendHandle.db.writeModelsToJsonFile();
  }
  shell.showItemInFolder(file);
  return file;
});

ipcMain.handle('mcp:reveal-file', () => {
  const file =
    backendHandle?.db.mcpJsonPath || path.join(os.homedir(), '.workbuddy-studio', 'mcp.json');
  if (!fs.existsSync(file) && backendHandle) {
    backendHandle.db.writeMcpToJsonFile();
  }
  shell.showItemInFolder(file);
  return file;
});

ipcMain.handle('sys:notify', (_event, payload: { title: string; body: string }) => {
  if (Notification.isSupported()) {
    new Notification({ title: payload.title, body: payload.body }).show();
    return true;
  }
  return false;
});

// ---- Native File Dialogs ----
ipcMain.handle('fs:pick-files', async () => {
  if (!mainWindow) return [];
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    filters: [
      {
        name: '文档与代码',
        extensions: [
          'txt', 'md', 'json', 'ts', 'tsx', 'js', 'jsx', 'py', 'html', 'css',
          'csv', 'xml', 'yaml', 'yml', 'sql', 'sh', 'log',
        ],
      },
      { name: '所有文件', extensions: ['*'] },
    ],
  });
  if (result.canceled) return [];
  const files: Array<{ name: string; path: string; size: number; content: string }> = [];
  for (const filePath of result.filePaths) {
    try {
      const stat = fs.statSync(filePath);
      const raw = fs.readFileSync(filePath, 'utf-8');
      files.push({
        name: path.basename(filePath),
        path: filePath,
        size: stat.size,
        content: raw.slice(0, 30000),
      });
    } catch {
      // skip unreadable
    }
  }
  return files;
});

ipcMain.handle('fs:pick-folder', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

ipcMain.handle('fs:save-html', async (_event, defaultName: string, html: string) => {
  if (!mainWindow) return null;
  const result = await dialog.showSaveDialog(mainWindow, {
    defaultPath: defaultName.endsWith('.html') ? defaultName : `${defaultName}.html`,
    filters: [{ name: 'HTML 文件', extensions: ['html'] }],
  });
  if (result.canceled || !result.filePath) return null;
  fs.writeFileSync(result.filePath, html, 'utf-8');
  return result.filePath;
});

ipcMain.handle('fs:save-markdown', async (_event, defaultName: string, markdown: string) => {
  if (!mainWindow) return null;
  const safeName = defaultName.replace(/[\\/:*?"<>|]/g, '_').trim() || 'workbuddy-chat';
  const result = await dialog.showSaveDialog(mainWindow, {
    defaultPath: safeName.endsWith('.md') ? safeName : `${safeName}.md`,
    filters: [{ name: 'Markdown 文档', extensions: ['md'] }],
  });
  if (result.canceled || !result.filePath) return null;
  fs.writeFileSync(result.filePath, markdown, 'utf-8');
  return result.filePath;
});

ipcMain.handle('store:export-backup', async (_event, snapshot: unknown) => {
  if (!mainWindow) return null;
  const stamp = new Date().toISOString().slice(0, 10);
  const res = await dialog.showSaveDialog(mainWindow, {
    defaultPath: `workbuddy-backup-${stamp}.json`,
    filters: [{ name: 'WorkBuddy 备份文件', extensions: ['json'] }],
  });
  if (res.canceled || !res.filePath) return null;
  fs.writeFileSync(res.filePath, JSON.stringify(snapshot, null, 2), 'utf-8');
  return res.filePath;
});

ipcMain.handle('store:pick-backup-json', async () => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [{ name: 'WorkBuddy 备份文件', extensions: ['json'] }],
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  const raw = fs.readFileSync(res.filePaths[0], 'utf-8');
  return JSON.parse(raw) as Record<string, unknown>;
});

// ---- Single Instance + External File Open ----
function extractFileArg(argv: string[]): string | null {
  for (const arg of argv.slice(1)) {
    if (!arg || arg.startsWith('-') || arg === '.') continue;
    try {
      if (fs.existsSync(arg) && fs.statSync(arg).isFile()) return arg;
    } catch {
      // ignore
    }
  }
  return null;
}

function dispatchExternalFile(filePath: string) {
  try {
    const stat = fs.statSync(filePath);
    const content = fs.readFileSync(filePath, 'utf-8').slice(0, 30000);
    mainWindow?.webContents.send('app:open-external-file', {
      name: path.basename(filePath),
      path: filePath,
      size: stat.size,
      content,
    });
  } catch {
    // skip
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      const fileArg = extractFileArg(commandLine);
      if (fileArg) dispatchExternalFile(fileArg);
    }
  });

  app.whenReady().then(async () => {
    try {
      // Start real embedded SQLite + HTTP/SSE backend BEFORE creating window
      backendHandle = await startWorkBuddyBackend({
        preferredPort: 18789,
        onJobTriggered: (jobName) => {
          if (Notification.isSupported()) {
            new Notification({
              title: 'WorkBuddy 定时任务已启动',
              body: jobName,
            }).show();
          }
        },
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[WorkBuddy] Failed to start embedded backend:', err);
      dialog.showErrorBox('WorkBuddy 本地后端启动失败', message);
      app.quit();
      return;
    }

    createWindow();
    const initialFile = extractFileArg(process.argv);
    if (initialFile && mainWindow) {
      mainWindow.webContents.once('did-finish-load', () => dispatchExternalFile(initialFile));
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

app.on('before-quit', async () => {
  if (powerBlockerId !== null && powerSaveBlocker.isStarted(powerBlockerId)) {
    powerSaveBlocker.stop(powerBlockerId);
  }
  if (backendHandle) {
    await backendHandle.close();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
