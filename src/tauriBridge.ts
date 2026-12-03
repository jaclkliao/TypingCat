import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Cat, CleanupReport, InputEvent, MemoryInfo, MemoryProcess, Settings } from './shared/types';
import type { CursorInfo } from './shared/cursor';

if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window && !window.kuro) {
  window.kuro = {
    initial: () =>
      invoke<{ settings: Settings; cats: Cat[]; privacy: boolean; autostartSupported: boolean }>('initial'),
    setSetting: (key: keyof Settings, value: unknown) =>
      invoke<Settings>('set_setting', { key, value }),
    hitTest: (opaque: boolean) => {
      void invoke('hit_test', { opaque });
    },
    contextMenu: () => {
      void invoke('context_menu');
    },
    onInput: (callback: (event: InputEvent) => void) => {
      void listen<InputEvent>('input-event', event => callback(event.payload));
    },
    onPrivacy: (callback: (active: boolean) => void) => {
      void listen<boolean>('privacy', event => callback(event.payload));
    },
    onSettings: (callback: (settings: Settings) => void) => {
      void listen<Settings>('settings', event => callback(event.payload));
    },
    onCats: (callback: (cats: Cat[]) => void) => {
      void listen<Cat[]>('cats-reload', event => callback(event.payload));
    },
    onCursor: (callback: (info: CursorInfo) => void) => {
      void listen<CursorInfo>('cursor-info', event => callback(event.payload));
    },
    cursorState: () => invoke<CursorInfo | null>('cursor_state'),
    unlockAudio: () => invoke<boolean>('unlock_audio'),
    memoryInfo: () => invoke<MemoryInfo>('memory_info'),
    memoryProcesses: () => invoke<MemoryProcess[]>('memory_processes'),
    cleanMemory: () => invoke<void>('clean_memory'),
    onMemoryCleaning: (callback: () => void) => {
      void listen('memory-cleaning', () => callback());
    },
    onMemoryCleaned: (callback: (report: CleanupReport | null) => void) => {
      void listen<CleanupReport | null>('memory-cleaned', event => callback(event.payload));
    },
    togglePanel: () => {
      void invoke('toggle_panel');
    },
    onPanel: (callback: (open: boolean) => void) => {
      void listen<boolean>('panel-toggle', event => callback(event.payload));
    },
    petReady: () => {
      void invoke('pet_ready');
    },
  };
}
