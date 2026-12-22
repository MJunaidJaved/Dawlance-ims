import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
  getBackendUrl: () => ipcRenderer.invoke('get-backend-url') as Promise<string>,
  getAppVersion: () => ipcRenderer.invoke('get-app-version') as Promise<string>,
  getPlatform: () => process.platform,

  printReceipt: (html: string) =>
    ipcRenderer.invoke('print-receipt', html) as Promise<void>,

  selectFile: (filters: { name: string; extensions: string[] }[]) =>
    ipcRenderer.invoke('select-file', filters) as Promise<string | null>,

  saveFile: (defaultName: string, data: Uint8Array) =>
    ipcRenderer.invoke('save-file', defaultName, data) as Promise<boolean>,

  minimize: () => ipcRenderer.send('window-minimize'),
  maximize: () => ipcRenderer.send('window-maximize'),
  close: () => ipcRenderer.send('window-close'),

  onUpdateAvailable: (callback: () => void) => {
    ipcRenderer.on('update-available', callback);
  },
});
