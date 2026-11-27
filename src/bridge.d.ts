import type { Cat, InputEvent, Settings } from '../electron/types';
import type { CursorInfo } from '../electron/cursor';

interface KuroBridge {
  initial(): Promise<{ settings: Settings; cats: Cat[]; privacy: boolean; autostartSupported: boolean }>;
  setSetting(key: keyof Settings, value: unknown): Promise<Settings>;
  hitTest(opaque: boolean): void;
  contextMenu(): void;
  onInput(callback: (event: InputEvent) => void): void;
  onPrivacy(callback: (active: boolean) => void): void;
  onSettings(callback: (settings: Settings) => void): void;
  onCats(callback: (cats: Cat[]) => void): void;
  onCursor(callback: (info: CursorInfo) => void): void;
  cursorState(): Promise<CursorInfo | null>;
  unlockAudio(): Promise<boolean>;
  togglePanel(): void;
  onPanel(callback: (open: boolean) => void): void;
}

declare global {
  interface Window {
    kuro?: KuroBridge;
  }
}
export {};
