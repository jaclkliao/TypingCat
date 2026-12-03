import type { Cat, CleanupReport, InputEvent, MemoryInfo, MemoryProcess, Settings } from './shared/types';
import type { CursorInfo } from './shared/cursor';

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
  memoryInfo(): Promise<MemoryInfo>;
  memoryProcesses(): Promise<MemoryProcess[]>;
  cleanMemory(): Promise<void>;
  onMemoryCleaning(callback: () => void): void;
  onMemoryCleaned(callback: (report: CleanupReport | null) => void): void;
  togglePanel(): void;
  onPanel(callback: (open: boolean) => void): void;
  petReady?(): void;
}

declare global {
  interface Window {
    kuro?: KuroBridge;
  }
}
export {};
