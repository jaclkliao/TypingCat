import { defaults, type Settings } from '../electron/types';
import { applyBrowserCursor, applyCursor, applyPrivacy, applySettings, canvas, handleInput, interactWithScene, releaseKeys, triggerSlowBlink, unlockAudio } from './render';

const api = window.kuro;
if (!api) console.warn('[TypingCat] Electron preload bridge unavailable; running in browser fallback mode.');

const hitCanvas = document.createElement('canvas');
hitCanvas.width = 1;
hitCanvas.height = 1;
const hitCtx = hitCanvas.getContext('2d', { willReadFrequently: true });

let lastOpaque = false;
function hitTest(x: number, y: number): void {
  const rect = canvas.getBoundingClientRect();
  const px = Math.floor((x - rect.left) * canvas.width / rect.width);
  const py = Math.floor((y - rect.top) * canvas.height / rect.height);
  let opaque = false;
  if (px >= 0 && py >= 0 && px < canvas.width && py < canvas.height && hitCtx) {
    try {
      hitCtx.clearRect(0, 0, 1, 1);
      hitCtx.drawImage(canvas, px, py, 1, 1, 0, 0, 1, 1);
      opaque = hitCtx.getImageData(0, 0, 1, 1).data[3] > 20;
    } catch { opaque = false; }
  }
  if (canvas.hidden) opaque = x > innerWidth * .12 && x < innerWidth * .88 && y > innerHeight * .12 && y < innerHeight * .9;
  if (opaque !== lastOpaque) {
    lastOpaque = opaque;
    api?.hitTest(opaque);
  }
}

window.addEventListener('mousemove', e => hitTest(e.clientX, e.clientY));
window.addEventListener('contextmenu', e => { e.preventDefault(); api?.contextMenu(); });
window.addEventListener('pointerdown', event => {
  if (event.button === 0) interactWithScene(event.clientX, event.clientY);
}, { capture: true });

if (api) {
  let receivedSettings = false;
  let receivedPrivacy = false;
  api.onInput(handleInput);
  api.onPrivacy(value => {
    receivedPrivacy = true;
    applyPrivacy(value);
  });
  api.onSettings(value => {
    receivedSettings = true;
    void applySettings(value);
  });
  api.onCursor(applyCursor);
  void api.cursorState().then(info => { if (info) applyCursor(info); });
  window.addEventListener('pointerdown', () => { unlockAudio(); void api?.unlockAudio(); }, { capture: true });
  window.addEventListener('dblclick', () => triggerSlowBlink(), { capture: true });
  void api.initial().then(initial => {
    if (!receivedPrivacy) applyPrivacy(initial.privacy);
    if (!receivedSettings) {
      void applySettings(initial.settings);
    }
  }).catch(error => {
    console.error('[TypingCat] Could not read desktop settings:', error);
  });
} else {
  applyPrivacy(false);
  void applySettings(defaults);
  window.addEventListener('pointerdown', unlockAudio, { capture: true });
  window.addEventListener('keydown', unlockAudio, { capture: true });
  window.addEventListener('dblclick', triggerSlowBlink);
  installBrowserInput();
}

function installBrowserInput(): void {
  window.addEventListener('blur', releaseKeys);
  document.documentElement.addEventListener('mouseleave', () => applyBrowserCursor(-1, -1));
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseKeys(); });
  const handle = document.getElementById('drag-handle');
  const targets = [canvas, handle].filter((item): item is HTMLElement => item !== null);
  let offsetX = 0;
  let offsetY = 0;
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let baseX = 0;
  let baseY = 0;
  const applyOffset = (): void => {
    for (const element of targets) element.style.transform = `translate(${offsetX}px, ${offsetY}px)`;
  };

  window.addEventListener('keydown', event => {
    const vk = vkFromKeyboardEvent(event);
    handleInput({ kind: 'keyDown', vk, scan: vk, repeat: event.repeat });
  });
  window.addEventListener('keyup', event => {
    const vk = vkFromKeyboardEvent(event);
    handleInput({ kind: 'keyUp', vk, scan: vk });
  });
  window.addEventListener('mousedown', event => {
    const button = event.button === 0 ? 'left' : event.button === 1 ? 'middle' : event.button === 2 ? 'right' : null;
    if (button) handleInput({ kind: 'mouseDown', button, x: event.clientX, y: event.clientY });
  });
  window.addEventListener('mouseup', event => {
    const button = event.button === 0 ? 'left' : event.button === 1 ? 'middle' : event.button === 2 ? 'right' : null;
    if (button) handleInput({ kind: 'mouseUp', button, x: event.clientX, y: event.clientY });
  });
  window.addEventListener('mousemove', event => {
    handleInput({ kind: 'mouseMove', x: event.clientX, y: event.clientY,
      nx: event.clientX / innerWidth, ny: event.clientY / innerHeight });
    if (dragging) {
      offsetX = baseX + event.clientX - startX;
      offsetY = baseY + event.clientY - startY;
      applyOffset();
    }
    applyBrowserCursor(event.clientX, event.clientY);
  });
  window.addEventListener('wheel', event => {
    handleInput({ kind: 'mouseWheel', delta: event.deltaY });
  }, { passive: true });
  handle?.addEventListener('mousedown', event => {
    dragging = true;
    startX = event.clientX;
    startY = event.clientY;
    baseX = offsetX;
    baseY = offsetY;
    event.preventDefault();
  });
  window.addEventListener('mouseup', () => { dragging = false; });
}

function vkFromKeyboardEvent(event: KeyboardEvent): number {
  switch (event.code) {
    case 'ShiftLeft': return 0xa0;
    case 'ShiftRight': return 0xa1;
    case 'ControlLeft': return 0xa2;
    case 'ControlRight': return 0xa3;
    case 'AltLeft': return 0xa4;
    case 'AltRight': return 0xa5;
    case 'MetaLeft': return 0x5b;
    case 'MetaRight': return 0x5c;
    default: return event.keyCode;
  }
}
