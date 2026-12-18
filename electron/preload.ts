import { contextBridge, ipcRenderer } from 'electron';

const workbuddyApi = {
  // Backend HTTP/SSE base URL
  getBackendUrl: (): Promise<string> => ipcRenderer.invoke('backend:get-url'),

  // Window controls
  minimize: () => ipcRenderer.invoke('window:minimize'),
  maximizeToggle: () => ipcRenderer.invoke('window:maximize-toggle'),
  close: () => ipcRenderer.invoke('window:close'),
  isMaximized: (): Promise<boolean> => ipcRenderer.invoke('window:is-maximized'),
  reloadWindow: () => ipcRenderer.invoke('window:reload'),
  toggleDevTools: () => ipcRenderer.invoke('window:toggle-devtools'),
  editAction: (action: 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll') =>
    ipcRenderer.invoke('window:edit-action', action),
  onWindowStateChange: (cb: (isMaximized: boolean) => void) => {
    const listener = (_: Electron.IpcRendererEvent, maximized: boolean) => cb(maximized);
    ipcRenderer.on('window:state', listener);
    return () => ipcRenderer.removeListener('window:state', listener);
  },

  // OS System Integration
  getSystemStatus: (): Promise<{
    platform: string;
    hostname: string;
    username: string;
    arch: string;
    electronVersion: string;
    nodeVersion: string;
    appVersion: string;
    userDataPath: string;
    dbPath: string;
    modelsJsonPath: string;
    mcpJsonPath: string;
    backendUrl: string;
    openAtLogin: boolean;
    powerSaveActive: boolean;
    powerSaveMode: string | null;
    isPackaged: boolean;
  }> => ipcRenderer.invoke('sys:get-status'),
  setPowerSave: (payload: {
    enabled: boolean;
    lockScreenMode: 'keep-awake' | 'system';
  }): Promise<{ active: boolean; id: number | null; mode: string | null }> =>
    ipcRenderer.invoke('sys:set-power-save', payload),
  setAutoLaunch: (
    enabled: boolean
  ): Promise<{ ok: boolean; enabled: boolean; message: string }> =>
    ipcRenderer.invoke('sys:set-auto-launch', enabled),
  setProxy: (payload: {
    mode: 'direct' | 'system' | 'custom';
    customProxyUrl?: string;
  }): Promise<{ ok: boolean; mode: string; message: string }> =>
    ipcRenderer.invoke('sys:set-proxy', payload),
  openExternal: (url: string): Promise<boolean> => ipcRenderer.invoke('sys:open-external', url),
  openLocalPath: (filePath: string): Promise<boolean> => ipcRenderer.invoke('sys:open-path', filePath),
  revealLocalPath: (filePath: string): Promise<string> => ipcRenderer.invoke('sys:reveal-path', filePath),
  openDataDir: (): Promise<string> => ipcRenderer.invoke('sys:open-data-dir'),
  revealModelsFile: (): Promise<string> => ipcRenderer.invoke('models:reveal-file'),
  revealMcpFile: (): Promise<string> => ipcRenderer.invoke('mcp:reveal-file'),
  notify: (payload: { title: string; body: string }): Promise<boolean> =>
    ipcRenderer.invoke('sys:notify', payload),

  // Native File Dialogs
  pickFiles: (): Promise<Array<{ name: string; path: string; size: number; content: string }>> =>
    ipcRenderer.invoke('fs:pick-files'),
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke('fs:pick-folder'),
  saveHtmlArtifact: (defaultName: string, html: string): Promise<string | null> =>
    ipcRenderer.invoke('fs:save-html', defaultName, html),
  saveMarkdownFile: (defaultName: string, markdown: string): Promise<string | null> =>
    ipcRenderer.invoke('fs:save-markdown', defaultName, markdown),
  exportBackup: (snapshot: unknown): Promise<string | null> =>
    ipcRenderer.invoke('store:export-backup', snapshot),
  pickBackupJson: (): Promise<Record<string, unknown> | null> =>
    ipcRenderer.invoke('store:pick-backup-json'),

  // External file open event
  onExternalFileOpen: (
    cb: (file: { name: string; path: string; size: number; content: string }) => void
  ) => {
    const listener = (
      _: Electron.IpcRendererEvent,
      file: { name: string; path: string; size: number; content: string }
    ) => cb(file);
    ipcRenderer.on('app:open-external-file', listener);
    return () => ipcRenderer.removeListener('app:open-external-file', listener);
  },
};

contextBridge.exposeInMainWorld('workbuddy', workbuddyApi);

export type WorkBuddyAPI = typeof workbuddyApi;
