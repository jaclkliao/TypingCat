import './app.css';
import { DesktopPetsEngine } from './catEngine';
import { catAudio } from './audio';
import type { InputEvent, Settings } from './shared/types';
import type { CursorInfo } from './shared/cursor';
import { MemoryMeter } from './memoryMeter';

const canvas = document.getElementById('pet-canvas') as HTMLCanvasElement;
const engine2d = new DesktopPetsEngine(canvas);
const memoryMeter = new MemoryMeter(engine2d);
memoryMeter.start();
let settings: Settings | null = null;
let privateMode = true;

export async function applySettings(next: Settings): Promise<void> {
  if (next.paused && !settings?.paused) releaseKeys();
  settings = next;
  engine2d.setCatAppearance(next.catBreed);
  engine2d.showKeyBubbles = next.showKeyBubbles && !privateMode;
  engine2d.setKeyboardConfig(next.keyboardLayout, next.keyboardOrientation);
  engine2d.setRenderScale(next.scale);
  engine2d.setPrivacyMode(privateMode);
  memoryMeter.setOptions(next.memoryMeterEnabled, next.memoryThreshold);
  catAudio.setPurrEnabled(next.soundEnabled);
  catAudio.setMeowEnabled(next.meowEnabled);
  catAudio.setKeySoundEnabled(next.keySoundEnabled);
  if (next.paused || next.clickThroughLocked) document.body.classList.remove('pet-hover');
}

export function applyPrivacy(active: boolean): void {
  privateMode = active;
  engine2d.setPrivacyMode(active);
  if (settings) engine2d.showKeyBubbles = settings.showKeyBubbles && !active;
}
export function applyCursor(info: CursorInfo): void {
  if (document.hidden) return;
  const canPet = info.insideWindow && !settings?.paused && (!settings?.clickThroughLocked || info.altOverride);
  const overCat = engine2d.onWindowCursor(info.relX, info.relY, canPet);
  document.body.classList.toggle('pet-hover', overCat);
}

export function isMemoryMeterPoint(clientX: number, clientY: number): boolean {
  return memoryMeter.containsClientPoint(clientX, clientY);
}

export function applyBrowserCursor(clientX: number, clientY: number): void {
  document.body.classList.toggle('pet-hover', engine2d.onClientCursor(clientX, clientY));
}

export function unlockAudio(): void {
  catAudio.unlock();
}

export function releaseKeys(): void {
  engine2d.releaseKeys();
}

export function handleInput(event: InputEvent): void {
  if (document.hidden) return;
  if (event.kind === 'keyDown' || event.kind === 'keyUp') {
    if (privateMode || settings?.paused) return;
    if (event.kind === 'keyDown') {
      if (!event.repeat) catAudio.playKeyClick(event.vk);
      engine2d.onKeyDown(event.vk, event.repeat, event.scan);
    } else engine2d.onKeyUp(event.vk, event.scan);
  } else if (event.kind === 'mouseDown') engine2d.onMouseDown(event.button);
  else if (event.kind === 'mouseUp') engine2d.onMouseUp(event.button);
  else if (event.kind === 'mouseWheel') engine2d.onMouseWheel();
  else if (event.kind === 'mouseMove') engine2d.onGlobalMouseMove(event.nx, event.ny);
  else if (event.kind === 'privacyTyping') engine2d.onPrivacyTyping();
}

/** Triggered by the desktop window's double-click gesture. */
export function triggerSlowBlink(): void {
  engine2d.triggerSlowBlinkDemo();
}

export function interactWithScene(clientX: number, clientY: number): boolean {
  return engine2d.onSceneClick(clientX, clientY);
}

function updateVisibility(): void {
  if (document.hidden) {
    engine2d.stop();
    catAudio.setPurrIntensity(0);
    document.body.classList.remove('pet-hover');
  } else {
    engine2d.start();
  }
}

document.addEventListener('visibilitychange', updateVisibility);
updateVisibility();
export { canvas };
