import { app } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GIF_CATS, gifCat } from './gifCats.js';
import { defaults, type Cat, type Settings } from './types.js';

const settingsPath = () => join(app.getPath('userData'), 'settings.json');
const parse = (path: string): unknown => {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; }
};
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
let settings: Settings = { ...defaults };
let onChange: () => void = () => {};

export function initStore(changed: () => void): void {
  onChange = changed;
  const saved = parse(settingsPath());
  if (isObject(saved)) {
    // Preserve the previous combined sound preference until a separate meow setting is saved.
    const meowEnabled = typeof saved.meowEnabled === 'boolean' ? saved.meowEnabled : saved.soundEnabled;
    settings = sanitizeSettings({ ...settings, ...saved, meowEnabled });
  }
  onChange();
}

function sanitizeSettings(candidate: Record<string, unknown>): Settings {
  const value = { ...defaults };
  for (const key of Object.keys(defaults) as (keyof Settings)[]) {
    const next = candidate[key];
    if (next === undefined) continue;
    if (next === null && key !== 'displayId' && key !== 'x' && key !== 'y') continue;
    if (key === 'scale') value.scale = Math.max(0.2, Math.min(1.5, Number(next) || 1));
    else if (key === 'displayId') value.displayId = typeof next === 'number' ? next : null;
    else if (key === 'x' || key === 'y') value[key] = typeof next === 'number' && Number.isFinite(next) ? next : null;
    else if (typeof next === typeof defaults[key]) (value as unknown as Record<string, unknown>)[key] = next;
  }
  if (!['65', '108'].includes(value.keyboardLayout)) value.keyboardLayout = '65';
  if (!['cat', 'viewer'].includes(value.keyboardOrientation)) value.keyboardOrientation = 'cat';
  value.catBreed = gifCat(value.catBreed).id;
  value.renderMode = '2d';
  return value;
}

export function getSettings(): Settings { return { ...settings }; }
export function updateSettings(patch: Partial<Settings>): Settings {
  const next = sanitizeSettings({ ...settings, ...patch });
  writeFileSync(settingsPath(), JSON.stringify(next, null, 2));
  settings = next;
  onChange();
  return getSettings();
}

export function getCats(): Cat[] {
  return GIF_CATS.map(cat => ({ ...cat, builtin: true }));
}

export function getCat(id: string): Cat | undefined {
  return getCats().find(cat => cat.id === id);
}
