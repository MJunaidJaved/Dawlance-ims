interface ElectronAPI {
  getBackendUrl: () => Promise<string>;
  getAppVersion: () => Promise<string>;
  getPlatform: () => string;
  printReceipt: (html: string) => Promise<void>;
  selectFile: (filters: { name: string; extensions: string[] }[]) => Promise<string | null>;
  saveFile: (defaultName: string, data: Uint8Array) => Promise<boolean>;
  minimize: () => void;
  maximize: () => void;
  close: () => void;
  onUpdateAvailable: (callback: () => void) => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export {};
