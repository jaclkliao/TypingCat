import { uIOhook, UiohookKey } from 'uiohook-napi';
import type { InputEvent } from './types.js';

// uiohook reports physical key codes. The renderer's original keyboard layout uses Win32 VKs.
const keyMap = new Map<number, number>();
for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') keyMap.set(UiohookKey[letter as keyof typeof UiohookKey], letter.charCodeAt(0));
for (const digit of '0123456789') keyMap.set(UiohookKey[digit as keyof typeof UiohookKey], digit.charCodeAt(0));
const special: Array<[number, number]> = [
  [UiohookKey.Backspace, 8], [UiohookKey.Tab, 9], [UiohookKey.Enter, 13],
  [UiohookKey.Shift, 0xa0], [UiohookKey.ShiftRight, 0xa1],
  [UiohookKey.Ctrl, 0xa2], [UiohookKey.CtrlRight, 0xa3],
  [UiohookKey.Alt, 0xa4], [UiohookKey.AltRight, 0xa5],
  [UiohookKey.CapsLock, 20], [UiohookKey.Escape, 27], [UiohookKey.Space, 32],
  [UiohookKey.PageUp, 33], [UiohookKey.PageDown, 34], [UiohookKey.End, 35], [UiohookKey.Home, 36],
  [UiohookKey.ArrowLeft, 37], [UiohookKey.ArrowUp, 38], [UiohookKey.ArrowRight, 39], [UiohookKey.ArrowDown, 40],
  [UiohookKey.Insert, 45], [UiohookKey.Delete, 46],
  [UiohookKey.Semicolon, 186], [UiohookKey.Equal, 187], [UiohookKey.Comma, 188],
  [UiohookKey.Minus, 189], [UiohookKey.Period, 190], [UiohookKey.Slash, 191],
  [UiohookKey.Backquote, 192], [UiohookKey.BracketLeft, 219], [UiohookKey.Backslash, 220],
  [UiohookKey.BracketRight, 221], [UiohookKey.Quote, 222],
  [UiohookKey.NumLock, 144], [UiohookKey.ScrollLock, 145], [UiohookKey.PrintScreen, 44],
  [UiohookKey.NumpadMultiply, 106], [UiohookKey.NumpadAdd, 107],
  [UiohookKey.NumpadSubtract, 109], [UiohookKey.NumpadDecimal, 110], [UiohookKey.NumpadDivide, 111],
  [UiohookKey.NumpadEnter, 0x10d],
];
for (const [scan, vk] of special) keyMap.set(scan, vk);
for (let n = 0; n < 10; n++) keyMap.set(UiohookKey[`Numpad${n}` as keyof typeof UiohookKey], 96 + n);
for (let n = 1; n <= 12; n++) keyMap.set(UiohookKey[`F${n}` as keyof typeof UiohookKey], 111 + n);

let started = false;
let configured = false;
const held = new Set<number>();
let altDown = false;
let lastMove = 0;

export function isAltDown(): boolean { return altDown; }
export function startInput(
  send: (event: InputEvent) => void,
  canSendKey: () => boolean,
  privacyTyping: () => void,
  onAlt: () => void,
  screenPoint: (x: number, y: number) => { nx: number; ny: number },
): void {
  if (started) return;
  started = true;
  if (configured) { uIOhook.start(); return; }
  configured = true;
  uIOhook.on('keydown', e => {
    if (e.keycode === UiohookKey.Alt || e.keycode === UiohookKey.AltRight) { altDown = true; onAlt(); }
    if (!canSendKey()) { privacyTyping(); return; }
    const vk = keyMap.get(e.keycode);
    if (vk === undefined) return;
    send({ kind: 'keyDown', vk, scan: e.keycode, repeat: held.has(e.keycode) });
    held.add(e.keycode);
  });
  uIOhook.on('keyup', e => {
    if (e.keycode === UiohookKey.Alt || e.keycode === UiohookKey.AltRight) { altDown = false; onAlt(); }
    held.delete(e.keycode);
    if (!canSendKey()) return;
    const vk = keyMap.get(e.keycode);
    if (vk !== undefined) send({ kind: 'keyUp', vk, scan: e.keycode });
  });
  const button = (value: unknown): 'left' | 'middle' | 'right' | null =>
    value === 1 ? 'left' : value === 2 ? 'right' : value === 3 ? 'middle' : null;
  uIOhook.on('mousedown', e => { const b = button(e.button); if (b) send({ kind: 'mouseDown', button: b, x: e.x, y: e.y }); });
  uIOhook.on('mouseup', e => { const b = button(e.button); if (b) send({ kind: 'mouseUp', button: b, x: e.x, y: e.y }); });
  uIOhook.on('mousemove', e => {
    if (Date.now() - lastMove < 32) return;
    lastMove = Date.now();
    send({ kind: 'mouseMove', x: e.x, y: e.y, ...screenPoint(e.x, e.y) });
  });
  uIOhook.on('wheel', e => send({ kind: 'mouseWheel', delta: e.rotation }));
  uIOhook.start();
}

export function stopInput(): void {
  if (!started) return;
  started = false;
  held.clear();
  uIOhook.stop();
}
