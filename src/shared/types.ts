export type Layout = '65' | '108';
export type Orientation = 'cat' | 'viewer';
export type RenderMode = '2d' | '3d';

export interface Settings {
  catBreed: string;
  scale: number;
  keyboardLayout: Layout;
  keyboardOrientation: Orientation;
  renderMode: RenderMode;
  showKeyBubbles: boolean;
  soundEnabled: boolean;
  meowEnabled: boolean;
  keySoundEnabled: boolean;
  memoryMeterEnabled: boolean;
  memoryThreshold: number;
  alwaysOnTop: boolean;
  clickThroughLocked: boolean;
  privacyPasswordGuard: boolean;
  autostart: boolean;
  paused: boolean;
  obsEnabled: boolean;
  obsHidePet: boolean;
  mcpEnabled: boolean;
  displayId: number | null;
  x: number | null;
  y: number | null;
}

export interface MemoryInfo {
  totalBytes: number;
  availableBytes: number;
  usedBytes: number;
  usedPercent: number;
}

export interface CleanupReport {
  before: MemoryInfo;
  after: MemoryInfo;
  processesTrimmed: number;
  workingSetReducedBytes: number;
}

export interface MemoryProcess {
  pid: number;
  name: string;
  workingSetBytes: number;
}

export const defaults: Settings = {
  catBreed: 'black', scale: 1, keyboardLayout: '65', keyboardOrientation: 'cat',
  renderMode: '2d', showKeyBubbles: true, soundEnabled: true, meowEnabled: true, keySoundEnabled: true, memoryMeterEnabled: true, memoryThreshold: 80, alwaysOnTop: true,
  clickThroughLocked: false, privacyPasswordGuard: true, autostart: false,
  paused: false, obsEnabled: false, obsHidePet: false, mcpEnabled: false,
  displayId: null, x: null, y: null,
};

export interface Cat {
  id: string;
  name: string;
  emoji?: string;
  builtin?: boolean;
  furColor: string;
  eyeColorTop: string;
  pattern?: 'solid' | 'bicolor' | 'tuxedo' | 'tabby' | 'calico' | 'siamese';
  accentColor?: string;
  [key: string]: unknown;
}

export type InputEvent =
  | { kind: 'keyDown'; vk: number; scan: number; repeat: boolean }
  | { kind: 'keyUp'; vk: number; scan: number }
  | { kind: 'mouseDown' | 'mouseUp'; button: 'left' | 'middle' | 'right'; x: number; y: number }
  | { kind: 'mouseWheel'; delta: number }
  | { kind: 'mouseMove'; x: number; y: number; nx: number; ny: number }
  | { kind: 'privacyTyping' };
