import './tauriBridge';
import './control.css';
import type { Cat, MemoryInfo, Settings } from './shared/types';

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const fields = byId<HTMLFieldSetElement>('panel-settings');
const status = byId<HTMLParagraphElement>('panel-status');
const skin = byId<HTMLSelectElement>('skin-select');
const layout = byId<HTMLSelectElement>('keyboard-layout');
const view = byId<HTMLSelectElement>('keyboard-view');
const scale = byId<HTMLInputElement>('scale-control');
const scaleOutput = byId<HTMLOutputElement>('scale-output');
const memoryThreshold = byId<HTMLInputElement>('memory-threshold');
const memoryThresholdOutput = byId<HTMLOutputElement>('memory-threshold-output');
const memoryThresholdNote = byId('memory-threshold-note');
const memoryProcessList = byId<HTMLTableSectionElement>('memory-process-list');
const memoryProcessScroll = byId('memory-process-scroll');
const memoryCurrent = byId('memory-current');
const memoryCapacity = byId('memory-capacity');
const memoryUsage = byId<HTMLMeterElement>('memory-usage');
const memoryStatus = byId('memory-status');
const memoryRefresh = byId<HTMLButtonElement>('memory-refresh');
const memoryClean = byId<HTMLButtonElement>('memory-clean');
const bubblePrivacy = byId('bubble-privacy');
const switches = [
  ['showKeyBubbles', byId<HTMLInputElement>('bubble-toggle')],
  ['meowEnabled', byId<HTMLInputElement>('meow-toggle')],
  ['soundEnabled', byId<HTMLInputElement>('purr-toggle')],
  ['keySoundEnabled', byId<HTMLInputElement>('key-sound-toggle')],
  ['memoryMeterEnabled', byId<HTMLInputElement>('memory-meter-toggle')],
  ['alwaysOnTop', byId<HTMLInputElement>('top-toggle')],
  ['autostart', byId<HTMLInputElement>('autostart-toggle')],
] as const;

function showStatus(message: string, error = false): void {
  status.textContent = message;
  status.dataset.status = error ? 'error' : '';
}

function formatMemory(bytes: number): string {
  const mb = bytes / (1024 ** 2);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`;
}

function formatPercent(percent: number): string {
  return `${percent.toFixed(1)}%`;
}

const api = window.kuro;
if (api) connect(api);
else showStatus('请在 TypingCat 中打开');

function connect(api: NonNullable<typeof window.kuro>): void {
  let settings: Settings | undefined;
  let privacy: boolean | undefined;
  let refreshTask: Promise<void> | undefined;
  let cleaning = false;
  let cleanupVersion = 0;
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
    if (!pending.has('memoryThreshold')) {
      memoryThreshold.value = String(next.memoryThreshold);
      memoryThresholdOutput.value = `${next.memoryThreshold}%`;
    }
    for (const [key, input] of switches) {
      if (!pending.has(key)) input.checked = next[key];
    }
    renderBubblePrivacy();
    memoryThreshold.disabled = !next.memoryMeterEnabled;
    memoryThresholdNote.textContent = next.memoryMeterEnabled
      ? '达到阈值时自动清理。占用回落后可再次触发，自动清理至少间隔 2 分钟。'
      : '开启内存条后启用按阈值自动清理。';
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
  memoryThreshold.addEventListener('input', () => {
    memoryThresholdOutput.value = `${memoryThreshold.value}%`;
  });
  memoryThreshold.addEventListener('change', () => void save('memoryThreshold', Number(memoryThreshold.value)));

  function showProcessMessage(message: string): void {
    const row = document.createElement('tr');
    const cell = row.insertCell();
    cell.colSpan = 3;
    cell.textContent = message;
    memoryProcessList.replaceChildren(row);
  }

  function renderMemory(info?: MemoryInfo): void {
    const available = Boolean(info && info.totalBytes > 0);
    memoryUsage.hidden = !available;
    memoryUsage.value = info?.usedPercent ?? 0;
    memoryCurrent.textContent = available && info ? formatPercent(info.usedPercent) : '—';
    memoryCapacity.textContent = available && info
      ? `${formatMemory(info.usedBytes)} / ${formatMemory(info.totalBytes)} · 可用 ${formatMemory(info.availableBytes)}`
      : '读取系统内存失败';
  }

  function showMemoryStatus(message: string, error = false): void {
    memoryStatus.hidden = !message;
    memoryStatus.textContent = message;
    memoryStatus.dataset.status = error ? 'error' : '';
  }

  function refreshMemory(): void {
    if (document.hidden || cleaning || refreshTask) return;
    const version = cleanupVersion;
    memoryRefresh.disabled = true;
    refreshTask = Promise.allSettled([api.memoryInfo(), api.memoryProcesses()])
      .then(([usage, processes]) => {
        if (version !== cleanupVersion) return;
        renderMemory(usage.status === 'fulfilled' ? usage.value : undefined);
        if (processes.status === 'rejected') {
          showProcessMessage('读取进程失败');
        } else if (!processes.value.length) {
          showProcessMessage('暂无可读取的进程');
        } else {
          const scrollTop = memoryProcessScroll.scrollTop;
          memoryProcessList.replaceChildren(...processes.value.map(process => {
            const row = document.createElement('tr');
            const name = row.insertCell();
            name.textContent = process.name;
            name.title = process.name;
            row.insertCell().textContent = String(process.pid);
            row.insertCell().textContent = formatMemory(process.workingSetBytes);
            return row;
          }));
          memoryProcessScroll.scrollTop = scrollTop;
        }
      }).finally(() => {
        refreshTask = undefined;
        memoryRefresh.disabled = cleaning;
        if (version !== cleanupVersion) refreshMemory();
      });
  }

  function setCleaning(active: boolean): void {
    cleaning = active;
    memoryClean.disabled = active;
    memoryClean.textContent = active ? '正在清理…' : '清理内存';
    memoryRefresh.disabled = active || Boolean(refreshTask);
  }

  api.onMemoryCleaning(() => {
    cleanupVersion++;
    setCleaning(true);
    showMemoryStatus('正在清理内存…');
  });
  api.onMemoryCleaned(report => {
    setCleaning(false);
    if (report) {
      renderMemory(report.after);
      const change = `系统占用 ${formatPercent(report.before.usedPercent)} → ${formatPercent(report.after.usedPercent)}`;
      const detail = report.workingSetReducedBytes > 0
        ? `${report.processesTrimmed} 个进程已整理，工作集合计减少 ${formatMemory(report.workingSetReducedBytes)}`
        : '本次未测到工作集减少';
      showMemoryStatus(`${detail}。 ${change}。`);
    } else {
      showMemoryStatus('内存清理失败', true);
    }
    refreshMemory();
  });
  memoryRefresh.addEventListener('click', refreshMemory);
  memoryClean.addEventListener('click', async () => {
    setCleaning(true);
    try {
      await api.cleanMemory();
    } catch (error) {
      setCleaning(false);
      showMemoryStatus(typeof error === 'string' ? error : '内存清理失败', true);
      refreshMemory();
    }
  });

  void api.initial().then(initial => {
    privacy ??= initial.privacy;
    renderCats(initial.cats);
    renderSettings(settings ?? initial.settings);
    const autostart = byId<HTMLInputElement>('autostart-toggle');
    autostart.disabled = !initial.autostartSupported;
    if (autostart.disabled) autostart.title = '当前平台不支持';
    fields.disabled = false;
    showStatus('设置自动保存');
    refreshMemory();
    document.addEventListener('visibilitychange', refreshMemory);
    window.setInterval(refreshMemory, 5000);
  }).catch(() => showStatus('读取设置失败，请重新打开面板', true));
}
