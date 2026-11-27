import { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, screen, shell } from 'electron';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCats, getSettings, initStore, updateSettings } from './store.js';
import { startInput, stopInput, isAltDown } from './input.js';
import { privacyActive, startPrivacy, stopPrivacy } from './privacy.js';
import { emitCursor, registerCursorIpc } from './cursor.js';
import type { Settings, InputEvent } from './types.js';

// Some Windows environments ship an incompatible GPU driver/WebView runtime.
// Canvas rendering remains correct with software compositing and avoids a blank pet window.
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-gpu-compositing');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const here = fileURLToPath(new URL('.', import.meta.url));
const iconPath = join(app.getAppPath(), 'resources', 'typingcat.png');
const autostartSupported = process.platform === 'win32' || process.platform === 'darwin';
let obs: typeof import('./obs.js') | undefined;
let mcp: typeof import('./mcp.js') | undefined;
let win: BrowserWindow | null = null;
let petVisible = false;
let controlWin: BrowserWindow | null = null;
let tray: Tray | null = null;
let topGuard: NodeJS.Timeout | null = null;
let gameTimer: NodeJS.Timeout | null = null;
let privateLast = true;
let quitting = false;
let hitOpaque = false;
let dragging = false;
let dragOffsetX = 0;
let dragOffsetY = 0;

function broadcast(channel: string, value: unknown): void {
  if (win && !win.isDestroyed()) win.webContents.send(channel, value);
  if (controlWin && !controlWin.isDestroyed()) controlWin.webContents.send(channel, value);
}
function isPetHit(): boolean {
  const settings = getSettings();
  return hitOpaque && (!settings.clickThroughLocked || isAltDown());
}
function handleDrag(event: InputEvent): void {
  if (!win || win.isDestroyed()) return;
  if (event.kind === 'mouseDown' && event.button === 'left' && isPetHit()) {
    const [x, y] = win.getPosition();
    const [width, height] = win.getSize();
    if (event.x >= x && event.x <= x + width && event.y >= y && event.y <= y + height) {
      dragging = true;
      dragOffsetX = event.x - x;
      dragOffsetY = event.y - y;
    }
  } else if (event.kind === 'mouseMove' && dragging) {
    win.setPosition(event.x - dragOffsetX, event.y - dragOffsetY);
  } else if (event.kind === 'mouseUp' && event.button === 'left' && dragging) {
    dragging = false;
    const [x, y] = win.getPosition();
    updateSettings({ x, y });
  }
}
function broadcastInput(event: InputEvent): void {
  if (getSettings().paused) return;
  if (petVisible && win && !win.isDestroyed()) {
    handleDrag(event);
    if (event.kind === 'mouseMove') emitCursor(win, event.x, event.y);
    win.webContents.send('input-event', event);
  }
  obs?.obsInput(event);
}
function updatePrivacy(): void {
  const active = privacyActive();
  if (active === privateLast) return;
  privateLast = active;
  broadcast('privacy', active);
  obs?.obsPrivacy(active);
}
function updateHitTest(): void {
  if (!win) return;
  const settings = getSettings();
  const opaque = hitOpaque && (!settings.clickThroughLocked || isAltDown());
  win.setIgnoreMouseEvents(!opaque, { forward: !opaque });
}
function dimensions(settings: Settings): { width: number; height: number } {
  return { width: Math.round((settings.keyboardLayout === '108' ? 770 : 500) * settings.scale),
    height: Math.round(500 * settings.scale) };
}
function targetDisplay(settings: Settings) {
  return screen.getAllDisplays().find(display => display.id === settings.displayId) ?? screen.getPrimaryDisplay();
}
function positionWindow(settings: Settings): void {
  if (!win) return;
  const { width, height } = dimensions(settings);
  win.setSize(width, height);
  const display = targetDisplay(settings);
  const bounds = display.workArea;
  if (settings.displayId !== null || settings.x === null || settings.y === null) {
    win.setPosition(bounds.x + bounds.width - width - 20, bounds.y + bounds.height - height - 20);
  } else win.setPosition(settings.x, settings.y);
}
function createWindow(): void {
  const settings = getSettings();
  win = new BrowserWindow({
    ...dimensions(settings), transparent: true, frame: false, hasShadow: false,
    resizable: false, skipTaskbar: true, focusable: false, alwaysOnTop: settings.alwaysOnTop,
    show: false, backgroundColor: '#00000000', icon: iconPath, webPreferences: {
      preload: join(here, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  positionWindow(settings);
  if (settings.alwaysOnTop) win.setAlwaysOnTop(true, 'screen-saver');
  if (process.platform === 'darwin') win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.on('show', () => { petVisible = true; });
  win.on('hide', () => { petVisible = false; dragging = false; });
  const devUrl = process.env.DESKTOP_PETS_DEV_URL;
  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(join(app.getAppPath(), 'dist', 'index.html'));
  // OBS-only mode is hidden for now, so the desktop pet always starts visible.
  win.once('ready-to-show', () => { win?.showInactive(); });
  win.on('moved', () => {
    if (!win || dragging || getSettings().displayId !== null) return;
    const [x, y] = win.getPosition();
    const old = getSettings();
    if (old.x !== x || old.y !== y) updateSettings({ x, y });
  });
  win.on('closed', () => { petVisible = false; win = null; });
}
function change(key: keyof Settings, value: unknown): void {
  const previous = getSettings();
  if (!Object.hasOwn(previous, key) || Object.is(previous[key], value)) return;
  if (value === null ? !['displayId', 'x', 'y'].includes(key) : typeof value !== typeof previous[key] && previous[key] !== null) return;
  if (key === 'autostart') {
    if (!autostartSupported) return;
    app.setLoginItemSettings({
      openAtLogin: value === true,
      ...(process.defaultApp && process.platform === 'win32' ? { path: process.execPath, args: [app.getAppPath()] } : {}),
    });
  }
  const next = updateSettings({ [key]: value });
  if (key === 'scale' || key === 'keyboardLayout' || key === 'displayId') positionWindow(next);
  if (key === 'alwaysOnTop') {
    if (next.alwaysOnTop) win?.setAlwaysOnTop(true, 'screen-saver');
    else win?.setAlwaysOnTop(false);
  }
  if (key === 'clickThroughLocked') updateHitTest();
  if (key === 'obsEnabled') void updateObs().catch(console.error);
  if (key === 'mcpEnabled') void updateMcp().catch(console.error);
  if (key === 'privacyPasswordGuard') syncPrivacy();
  if (key === 'paused' && previous.paused !== next.paused) {
    if (next.paused) stopInput(); else startHooks();
  }
}

function startHooks(): void {
  startInput(broadcastInput, () => !privacyActive() && !getSettings().paused,
    () => { if (!getSettings().paused) broadcastInput({ kind: 'privacyTyping' }); },
    updateHitTest,
    (x, y) => {
      const display = screen.getDisplayNearestPoint({ x, y });
      const area = display.bounds;
      return { nx: (x - area.x) / area.width, ny: (y - area.y) / area.height };
    });
}

function buildMenu(): Menu {
  const settings = getSettings();
  const toggle = (label: string, key: keyof Settings) => ({
    label, type: 'checkbox' as const, checked: Boolean(settings[key]), enabled: key !== 'autostart' || autostartSupported,
    click: () => change(key, !getSettings()[key]),
  });
  const radio = <T extends string | number | null>(key: keyof Settings, label: string, value: T) => ({
    label, type: 'radio' as const, checked: settings[key] === value, click: () => change(key, value),
  });
  return Menu.buildFromTemplate([
    { label: '皮肤', submenu: getCats().map(cat => radio('catBreed', `${cat.emoji ?? '🐈'} ${cat.name}`, cat.id)) },
    { label: '键盘布局', submenu: [radio('keyboardLayout', '65% 紧凑', '65'), radio('keyboardLayout', '108 全尺寸', '108')] },
    { label: '视角', submenu: [radio('keyboardOrientation', '面向猫咪', 'cat'), radio('keyboardOrientation', '面向观众', 'viewer')] },
    { label: '尺寸', submenu: [0.2, 0.5, 0.75, 1, 1.25, 1.5].map(value => radio('scale', `${Math.round(value * 100)}%`, value)) },
    { label: '显示器', submenu: [
      { label: '自由摆放', type: 'radio', checked: settings.displayId === null, click: () => change('displayId', null) },
      ...screen.getAllDisplays().map((display, index) => radio('displayId', `显示器 ${index + 1} (${display.bounds.width}×${display.bounds.height})`, display.id)),
    ] },
    { type: 'separator' },
    { label: '打开控制面板', click: () => togglePanel(true) },
    toggle('猫叫声', 'meowEnabled'), toggle('呼噜声', 'soundEnabled'),
    toggle('按键气泡', 'showKeyBubbles'), toggle('按键麻将音', 'keySoundEnabled'),
    toggle('始终置顶', 'alwaysOnTop'), toggle('锁定点击穿透（Alt 临时解锁）', 'clickThroughLocked'),
    toggle('密码防偷窥', 'privacyPasswordGuard'), toggle('开机自启', 'autostart'),
    toggle('暂停监听', 'paused'),
    { type: 'separator' },
    { label: '检查更新', click: () => { void checkUpdate(true); } },
    { label: '重置到右下角', click: () => { updateSettings({ x: null, y: null }); positionWindow(getSettings()); } },
    { label: '退出', click: () => app.quit() },
  ]);
}
function togglePanel(open = true): void {
  if (!open) { controlWin?.close(); return; }
  if (controlWin && !controlWin.isDestroyed()) { controlWin.show(); controlWin.focus(); return; }
  controlWin = new BrowserWindow({
    width: 700, height: 380, minWidth: 540, minHeight: 390, useContentSize: true, show: false,
    title: 'TypingCat 控制面板', backgroundColor: '#19161e', autoHideMenuBar: true, icon: iconPath,
    webPreferences: { preload: join(here, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const devUrl = process.env.DESKTOP_PETS_DEV_URL;
  if (devUrl) void controlWin.loadURL(`${devUrl}/control.html`); else void controlWin.loadFile(join(app.getAppPath(), 'dist', 'control.html'));
  controlWin.once('ready-to-show', () => { controlWin?.show(); controlWin?.focus(); });
  controlWin.on('closed', () => { controlWin = null; });
}
function createTray(): void {
  const size = process.platform === 'win32' ? 16 : process.platform === 'darwin' ? 18 : 24;
  const image = nativeImage.createFromPath(iconPath);
  const icon = image.resize({ width: size });
  icon.addRepresentation({ scaleFactor: 2, buffer: image.resize({ width: size * 2 }).toPNG() });
  tray = new Tray(icon);
  tray.setToolTip('TypingCat');
  tray.setContextMenu(buildMenu());
  tray.on('click', () => { if (win?.isVisible()) win.hide(); else win?.showInactive(); });
  tray.on('double-click', () => togglePanel(true));
}
function refresh(): void {
  const settings = getSettings();
  syncPrivacy();
  broadcast('settings', settings);
  if (controlWin && !controlWin.isDestroyed()) controlWin.webContents.send('cats-reload', getCats());
  obs?.obsState();
  tray?.setContextMenu(buildMenu());
}

function syncPrivacy(): void {
  if (!win) return;
  if (getSettings().privacyPasswordGuard) startPrivacy(updatePrivacy);
  else stopPrivacy();
  updatePrivacy();
}

async function updateObs(): Promise<void> {
  if (getSettings().obsEnabled) obs ??= await import('./obs.js');
  if (!obs || quitting) return;
  if (getSettings().obsEnabled) {
    obs.obsPrivacy(privacyActive());
    await obs.startObs();
  } else await obs.stopObs();
}

async function updateMcp(): Promise<void> {
  if (getSettings().mcpEnabled) mcp ??= await import('./mcp.js');
  if (!mcp || quitting) return;
  if (getSettings().mcpEnabled) await mcp.startMcpHttp();
  else await mcp.stopMcpHttp();
}

async function checkUpdate(manual: boolean): Promise<void> {
  if (manual) {
    await shell.openExternal('https://github.com/jaclkliao/TypingCat/releases').catch(console.error);
    return;
  }
  if (!app.isPackaged) return;
  try {
    const { autoUpdater } = (await import('electron-updater')).default;
    autoUpdater.autoDownload = false;
    await autoUpdater.checkForUpdates();
  } catch { /* offline */ }
}

async function boot(): Promise<void> {
  await app.whenReady();
  initStore(refresh);
  if (process.argv.includes('--mcp')) { await (await import('./mcp.js')).runMcpStdio(); return; }
  if (!app.requestSingleInstanceLock()) { app.quit(); return; }
  app.on('second-instance', () => win?.showInactive());
  app.dock?.setIcon(iconPath);
  createWindow(); createTray();
  syncPrivacy();
  if (!getSettings().paused) startHooks();
  // OBS and MCP are intentionally hidden and disabled in this release.
  screen.on('display-removed', () => positionWindow(getSettings()));
  screen.on('display-added', () => positionWindow(getSettings()));
  screen.on('display-metrics-changed', () => positionWindow(getSettings()));
  topGuard = setInterval(() => {
    if (win && getSettings().alwaysOnTop && !win.isAlwaysOnTop()) win.setAlwaysOnTop(true, 'screen-saver');
  }, 5000);
  setTimeout(() => { void checkUpdate(false); }, 30_000).unref();
  setInterval(() => { void checkUpdate(false); }, 6 * 60 * 60 * 1000).unref();
}

registerCursorIpc();
ipcMain.handle('unlock-audio', () => true);
ipcMain.handle('initial', event => {
  if (event.sender !== win?.webContents && event.sender !== controlWin?.webContents) throw new Error('Unknown window');
  return { settings: getSettings(), cats: getCats(), privacy: privacyActive(), autostartSupported };
});
ipcMain.handle('set-setting', (event, key: keyof Settings, value: unknown) => {
  if (event.sender !== win?.webContents && event.sender !== controlWin?.webContents) throw new Error('Unknown window');
  change(key, value); return getSettings();
});
ipcMain.on('hit-test', (event, opaque: unknown) => {
  if (event.sender !== win?.webContents || typeof opaque !== 'boolean') return;
  hitOpaque = opaque; updateHitTest();
});
ipcMain.on('context-menu', event => {
  if (event.sender !== win?.webContents) return;
  buildMenu().popup({ window: win ?? undefined });
});
ipcMain.on('toggle-panel', event => {
  if (event.sender !== win?.webContents && event.sender !== controlWin?.webContents) return;
  togglePanel(false);
});

app.on('before-quit', () => {
  if (quitting) return;
  quitting = true;
  if (topGuard) clearInterval(topGuard);
  if (gameTimer) clearInterval(gameTimer);
  stopInput(); stopPrivacy();
  void obs?.stopObs(); void mcp?.stopMcpHttp();
});
void boot().catch(error => { console.error('TypingCat could not start:', error); app.quit(); });
