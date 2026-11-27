import { ipcMain, type BrowserWindow } from 'electron';
import { isAltDown } from './input.js';

export interface CursorInfo {
  relX: number;
  relY: number;
  insideWindow: boolean;
  altOverride: boolean;
}

let last: CursorInfo | null = null;

export function emitCursor(win: BrowserWindow | null, screenX: number, screenY: number): void {
  if (!win || win.isDestroyed()) return;
  const [x, y] = win.getPosition();
  const [width, height] = win.getSize();
  const relX = (screenX - x) / Math.max(1, width);
  const relY = (screenY - y) / Math.max(1, height);
  const insideWindow = relX >= 0 && relX <= 1 && relY >= 0 && relY <= 1;
  const altOverride = isAltDown();
  const next: CursorInfo = {
    relX,
    relY,
    insideWindow,
    altOverride,
  };
  const changed = !last || last.relX !== next.relX || last.relY !== next.relY || last.altOverride !== next.altOverride;
  if (!changed) return;
  last = next;
  if (win && !win.isDestroyed()) win.webContents.send('cursor-info', next);
}

export function registerCursorIpc(): void {
  ipcMain.handle('cursor-state', () => last);
}
