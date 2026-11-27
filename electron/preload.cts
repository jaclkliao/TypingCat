import { contextBridge, ipcRenderer } from 'electron';
import type { InputEvent, Settings, Cat } from './types.js';
import type { CursorInfo } from './cursor.js';

contextBridge.exposeInMainWorld('kuro', {
  initial: () => ipcRenderer.invoke('initial') as Promise<{ settings: Settings; cats: Cat[]; privacy: boolean; autostartSupported: boolean }>,
  setSetting: (key: keyof Settings, value: unknown) => ipcRenderer.invoke('set-setting', key, value) as Promise<Settings>,
  onInput: (callback: (event: InputEvent) => void) => ipcRenderer.on('input-event', (_event, value) => callback(value)),
  onPrivacy: (callback: (active: boolean) => void) => ipcRenderer.on('privacy', (_event, value) => callback(value)),
  onSettings: (callback: (settings: Settings) => void) => ipcRenderer.on('settings', (_event, value) => callback(value)),
  onCats: (callback: (cats: Cat[]) => void) => ipcRenderer.on('cats-reload', (_event, value) => callback(value)),
  onCursor: (callback: (info: CursorInfo) => void) => ipcRenderer.on('cursor-info', (_event, value) => callback(value)),
  cursorState: () => ipcRenderer.invoke('cursor-state') as Promise<CursorInfo | null>,
  unlockAudio: () => ipcRenderer.invoke('unlock-audio'),
  hitTest: (opaque: boolean) => ipcRenderer.send('hit-test', opaque),
  contextMenu: () => ipcRenderer.send('context-menu'),
  togglePanel: () => ipcRenderer.send('toggle-panel'),
  onPanel: (callback: (open: boolean) => void) => ipcRenderer.on('panel-toggle', (_event, value) => callback(value)),
});
