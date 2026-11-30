import './tauriBridge';
import './control.css';
import type { Cat, Settings } from './shared/types';

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const fields = byId<HTMLFieldSetElement>('panel-settings');
const status = byId<HTMLParagraphElement>('panel-status');
const skin = byId<HTMLSelectElement>('skin-select');
const layout = byId<HTMLSelectElement>('keyboard-layout');
const view = byId<HTMLSelectElement>('keyboard-view');
const scale = byId<HTMLInputElement>('scale-control');
const scaleOutput = byId<HTMLOutputElement>('scale-output');
const bubblePrivacy = byId('bubble-privacy');
const switches = [
  ['showKeyBubbles', byId<HTMLInputElement>('bubble-toggle')],
  ['meowEnabled', byId<HTMLInputElement>('meow-toggle')],
  ['soundEnabled', byId<HTMLInputElement>('purr-toggle')],
  ['keySoundEnabled', byId<HTMLInputElement>('key-sound-toggle')],
  ['alwaysOnTop', byId<HTMLInputElement>('top-toggle')],
  ['autostart', byId<HTMLInputElement>('autostart-toggle')],
] as const;

function showStatus(message: string, error = false): void {
  status.textContent = message;
  status.dataset.status = error ? 'error' : '';
}

const api = window.kuro;
if (api) connect(api);
else showStatus('请在 TypingCat 中打开');

function connect(api: NonNullable<typeof window.kuro>): void {
  let settings: Settings | undefined;
  let privacy: boolean | undefined;
  const pending = new Map<keyof Settings, symbol>();

  function renderSettings(next: Settings): void {
    settings = next;
    if (!pending.has('catBreed')) skin.value = next.catBreed;
    if (!pending.has('scale')) {
      scale.value = String(Math.round(next.scale * 100));
      scaleOutput.value = `${scale.value}%`;
    }
    if (!pending.has('keyboardLayout')) layout.value = next.keyboardLayout;
    if (!pending.has('keyboardOrientation')) view.value = next.keyboardOrientation;
    for (const [key, input] of switches) {
      if (!pending.has(key)) input.checked = next[key];
    }
    renderBubblePrivacy();
  }

  function renderBubblePrivacy(): void {
    bubblePrivacy.hidden = !(privacy && settings?.showKeyBubbles);
  }

  function renderCats(cats: Cat[]): void {
    const selected = pending.has('catBreed') ? skin.value : settings?.catBreed;
    skin.replaceChildren(...cats.map(cat => new Option(`${cat.emoji ?? '🐈'} ${cat.name}`, cat.id)));
    if (selected) skin.value = selected;
  }

  async function save<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> {
    const write = Symbol();
    pending.set(key, write);
    showStatus('正在保存');
    try {
      const next = await api.setSetting(key, value);
      if (pending.get(key) !== write) return;
      pending.delete(key);
      renderSettings(next);
      if (!pending.size) showStatus('已保存');
    } catch {
      if (pending.get(key) !== write) return;
      pending.delete(key);
      if (settings) renderSettings(settings);
      showStatus('保存失败，请重试', true);
    }
  }

  api.onSettings(renderSettings);
  api.onCats(renderCats);
  api.onPrivacy(active => {
    privacy = active;
    renderBubblePrivacy();
  });

  skin.addEventListener('change', () => void save('catBreed', skin.value));
  layout.addEventListener('change', () => void save('keyboardLayout', layout.value as Settings['keyboardLayout']));
  view.addEventListener('change', () => void save('keyboardOrientation', view.value as Settings['keyboardOrientation']));
  scale.addEventListener('input', () => { scaleOutput.value = `${scale.value}%`; });
  scale.addEventListener('change', () => void save('scale', Number(scale.value) / 100));
  for (const [key, input] of switches) {
    input.addEventListener('change', () => void save(key, input.checked));
  }

  void api.initial().then(initial => {
    privacy ??= initial.privacy;
    renderCats(initial.cats);
    renderSettings(settings ?? initial.settings);
    const autostart = byId<HTMLInputElement>('autostart-toggle');
    autostart.disabled = !initial.autostartSupported;
    if (autostart.disabled) autostart.title = '当前平台不支持';
    fields.disabled = false;
    showStatus('设置自动保存');
  }).catch(() => showStatus('读取设置失败，请重新打开面板', true));
}
