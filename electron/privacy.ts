import { app } from 'electron';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { join } from 'node:path';
import { getSettings } from './store.js';

let probe: ChildProcessWithoutNullStreams | null = null;
let safe = false;
let lastSignal = 0;
let changed: (active: boolean) => void = () => {};
let lastActive = false;
let timer: NodeJS.Timeout | null = null;

export function privacyActive(): boolean {
  return getSettings().privacyPasswordGuard && (!safe || Date.now() - lastSignal > 1500);
}

function notify(): void {
  const active = privacyActive();
  if (active !== lastActive) { lastActive = active; changed(active); }
}

export function startPrivacy(onChange: (active: boolean) => void): void {
  changed = onChange;
  if (timer) return;
  if (process.platform === 'win32') {
    // PowerShell needs a real file outside the packaged ASAR archive.
    const script = app.isPackaged
      ? join(process.resourcesPath, 'privacy.ps1')
      : join(app.getAppPath(), 'resources', 'privacy.ps1');
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], { windowsHide: true });
    probe = child;
    let pending = '';
    child.stdout.on('data', (chunk: Buffer) => {
      if (probe !== child) return;
      pending += chunk.toString('utf8');
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? '';
      for (const line of lines) {
        safe = line === '0';
        lastSignal = Date.now();
        notify();
      }
    });
    const onProbeStopped = (): void => {
      if (probe !== child) return;
      probe = null;
      safe = false;
      notify();
    };
    child.on('exit', onProbeStopped);
    child.on('error', onProbeStopped);
    child.stderr.resume();
  }
  // Unsupported platforms stay private until a reliable native detector is added.
  timer = setInterval(notify, 1000);
  notify();
}

export function stopPrivacy(): void {
  if (timer) clearInterval(timer);
  timer = null;
  const child = probe;
  probe = null;
  safe = false;
  lastSignal = 0;
  child?.kill();
}
