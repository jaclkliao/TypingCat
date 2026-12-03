import type { DesktopPetsEngine } from './catEngine';
import type { MemoryInfo } from './shared/types';

const POLL_INTERVAL_MS = 2500;
const MIN_LOADING_MS = 700;

export class MemoryMeter {
  private readonly root: HTMLButtonElement;
  private readonly track: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly value: HTMLElement;
  private readonly tooltip: HTMLDivElement;
  private loadingTimer: number | undefined;
  private loadingStartedAt = 0;
  private percent: number | undefined;
  private threshold = 80;

  public constructor(private readonly engine: DesktopPetsEngine) {
    this.root = document.createElement('button');
    this.root.type = 'button';
    this.root.className = 'memory-meter';
    this.root.setAttribute('aria-label', '清理内存');
    this.root.innerHTML = [
      '<span class="memory-meter-track" aria-hidden="true"><span class="memory-meter-fill"></span></span>',
      '<span class="memory-meter-value">--</span>',
    ].join('');
    document.body.append(this.root);
    this.tooltip = document.createElement('div');
    this.tooltip.className = 'memory-meter-tooltip';
    this.tooltip.setAttribute('role', 'status');
    this.tooltip.hidden = true;
    document.body.append(this.tooltip);
    this.fill = this.root.querySelector('.memory-meter-fill') as HTMLElement;
    this.track = this.root.querySelector('.memory-meter-track') as HTMLElement;
    this.value = this.root.querySelector('.memory-meter-value') as HTMLElement;
    this.root.addEventListener('click', () => { void this.cleanMemory(); });
    this.root.addEventListener('mouseenter', this.showTooltip);
    this.root.addEventListener('mouseleave', this.hideTooltip);
    this.root.addEventListener('focus', this.showTooltip);
    this.root.addEventListener('blur', this.hideTooltip);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.hideTooltip();
      else void this.refresh();
    });
  }

  public start(): void {
    this.updatePosition();
    window.addEventListener('resize', this.updatePosition);
    window.setInterval(this.updatePosition, 500);
    const api = window.kuro;
    if (api) {
      api.onMemoryCleaning(() => {
        clearTimeout(this.loadingTimer);
        this.loadingStartedAt = performance.now();
        this.root.classList.add('memory-meter-loading');
        this.root.setAttribute('aria-busy', 'true');
      });
      api.onMemoryCleaned(report => {
        if (report) this.apply(report.after);
        this.loadingTimer = window.setTimeout(() => {
          this.root.classList.remove('memory-meter-loading');
          this.root.removeAttribute('aria-busy');
        }, Math.max(0, MIN_LOADING_MS - (performance.now() - this.loadingStartedAt)));
      });
      void this.refresh();
      window.setInterval(() => { void this.refresh(); }, POLL_INTERVAL_MS);
    } else {
      this.applyBrowserEstimate();
    }
  }

  public setOptions(enabled: boolean, threshold: number): void {
    const becameVisible = this.root.hidden && enabled;
    this.root.hidden = !enabled;
    this.threshold = threshold;
    this.fill.classList.toggle('above-threshold', (this.percent ?? 0) >= threshold);
    if (!enabled) this.hideTooltip();
    if (becameVisible) void this.refresh();
    this.updatePosition();
  }

  private readonly updatePosition = (): void => {
    if (this.root.hidden || document.hidden) return;
    const anchor = this.engine.getMemoryMeterAnchor();
    const left = Math.min(anchor.left, window.innerWidth - this.root.offsetWidth - 4);
    this.root.style.left = `${Math.max(4, Math.round(left))}px`;
    this.root.style.top = `${Math.round(anchor.top)}px`;
    this.root.style.setProperty('--memory-meter-height', `${Math.max(16, Math.round(anchor.height * 0.72))}px`);
    if (!this.tooltip.hidden) this.positionTooltip();
  };

  private readonly showTooltip = (): void => {
    this.tooltip.textContent = `内存占比 ${this.value.textContent}`;
    this.tooltip.hidden = false;
    this.positionTooltip();
  };

  private readonly hideTooltip = (): void => {
    this.tooltip.hidden = true;
  };

  private positionTooltip(): void {
    const meter = this.root.getBoundingClientRect();
    const width = this.tooltip.offsetWidth;
    const height = this.tooltip.offsetHeight;
    const gap = 8;
    const right = meter.right + gap;
    const left = meter.left - width - gap;
    let x = right;
    let y = meter.top + (meter.height - height) / 2;
    if (right + width > window.innerWidth - 4) {
      x = left;
      if (left < 4) {
        x = meter.right - width;
        y = meter.top - height - gap - this.track.offsetHeight * 0.1;
      }
    }
    x = Math.max(4, Math.min(x, window.innerWidth - width - 4));
    y = Math.max(4, Math.min(y, window.innerHeight - height - 4));
    this.tooltip.style.left = `${Math.round(x)}px`;
    this.tooltip.style.top = `${Math.round(y)}px`;
  }

  public containsClientPoint(clientX: number, clientY: number): boolean {
    if (this.root.hidden) return false;
    const rect = this.root.getBoundingClientRect();
    return clientX >= rect.left && clientX <= rect.right
      && clientY >= rect.top && clientY <= rect.bottom;
  }

  private async refresh(): Promise<void> {
    if (this.root.hidden || document.hidden) return;
    try {
      const info = await window.kuro?.memoryInfo();
      if (info) this.apply(info);
    } catch {
      // The meter remains at its last known value while the native bridge is unavailable.
    }
  }

  private async cleanMemory(): Promise<void> {
    const api = window.kuro;
    if (!api || this.root.getAttribute('aria-busy') === 'true') return;
    try {
      await api.cleanMemory();
    } catch (error) {
      console.error('[TypingCat] 内存清理失败', error);
    }
  }

  private applyBrowserEstimate(): void {
    const memory = (performance as Performance & {
      memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
    }).memory;
    if (!memory || memory.jsHeapSizeLimit <= 0) return;
    this.apply({
      totalBytes: memory.jsHeapSizeLimit,
      availableBytes: Math.max(0, memory.jsHeapSizeLimit - memory.usedJSHeapSize),
      usedBytes: memory.usedJSHeapSize,
      usedPercent: memory.usedJSHeapSize * 100 / memory.jsHeapSizeLimit,
    });
  }

  private apply(info: MemoryInfo): void {
    if (info.totalBytes <= 0) return;
    const percent = Math.max(0, Math.min(100, info.usedPercent));
    this.percent = percent;
    this.fill.style.height = `${percent}%`;
    this.fill.classList.toggle('above-threshold', percent >= this.threshold);
    this.value.textContent = `${Math.round(percent)}%`;
    this.root.setAttribute('aria-label', `清理内存，当前占比 ${this.value.textContent}`);
    if (!this.tooltip.hidden) this.showTooltip();
  }
}
