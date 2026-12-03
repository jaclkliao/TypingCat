use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{mpsc, Arc};
use std::thread;
use std::time::{Duration, Instant};

use crate::types::{InputEvent, MouseButton};

static STARTED: AtomicBool = AtomicBool::new(false);
static ALT_DOWN: AtomicBool = AtomicBool::new(false);
static HOOK_THREAD_ID: AtomicU32 = AtomicU32::new(0);

pub fn is_alt_down() -> bool {
    ALT_DOWN.load(Ordering::Acquire)
}

#[derive(Debug, Clone, Copy)]
enum RawHookEvent {
    Key {
        vk: u32,
        scan: u32,
        extended: bool,
        down: bool,
    },
    MouseButton {
        button: MouseButton,
        down: bool,
        x: i32,
        y: i32,
    },
    MouseMove {
        x: i32,
        y: i32,
    },
    MouseWheel {
        delta: i32,
    },
}

#[cfg(target_os = "windows")]
mod win_hook {
    use std::cell::RefCell;
    use std::panic::{catch_unwind, AssertUnwindSafe};
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::mpsc::Sender;
    use std::sync::Mutex;
    use std::sync::OnceLock;
    use std::time::Instant;

    use windows::Win32::Foundation::{HINSTANCE, LPARAM, LRESULT, POINT, WPARAM};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows::Win32::System::Threading::GetCurrentThreadId;
    use windows::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, DispatchMessageW, GetMessageW, PostThreadMessageW, SetWindowsHookExW,
        TranslateMessage, UnhookWindowsHookEx, HHOOK, KBDLLHOOKSTRUCT, LLKHF_EXTENDED, MSG,
        MSLLHOOKSTRUCT, WH_KEYBOARD_LL, WH_MOUSE_LL, WM_KEYDOWN, WM_KEYUP, WM_LBUTTONDOWN,
        WM_LBUTTONUP, WM_MBUTTONDOWN, WM_MBUTTONUP, WM_MOUSEMOVE, WM_MOUSEWHEEL, WM_QUIT,
        WM_RBUTTONDOWN, WM_RBUTTONUP, WM_SYSKEYDOWN, WM_SYSKEYUP,
    };

    use super::{RawHookEvent, HOOK_THREAD_ID};
    use crate::types::MouseButton;

    static SENDER: Mutex<Option<Sender<RawHookEvent>>> = Mutex::new(None);
    static HOOK_START: OnceLock<Instant> = OnceLock::new();
    static LAST_MOUSE_MOVE_MS: AtomicU64 = AtomicU64::new(0);

    thread_local! {
        static LAST_MONITOR: RefCell<Option<(i32, i32, i32, i32)>> = const { RefCell::new(None) };
    }

    fn push(ev: RawHookEvent) {
        if let Ok(guard) = SENDER.try_lock() {
            if let Some(tx) = guard.as_ref() {
                let _ = tx.send(ev);
            }
        }
    }

    fn should_send_mouse_move() -> bool {
        let now = HOOK_START.get_or_init(Instant::now).elapsed().as_millis() as u64;
        let mut previous = LAST_MOUSE_MOVE_MS.load(Ordering::Relaxed);
        loop {
            if now.saturating_sub(previous) < 32 {
                return false;
            }
            match LAST_MOUSE_MOVE_MS.compare_exchange_weak(
                previous,
                now,
                Ordering::Relaxed,
                Ordering::Relaxed,
            ) {
                Ok(_) => return true,
                Err(next) => previous = next,
            }
        }
    }

    unsafe extern "system" fn kb_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        let _ = catch_unwind(AssertUnwindSafe(|| {
            if code >= 0 && lparam.0 != 0 {
                let kbd = &*(lparam.0 as *const KBDLLHOOKSTRUCT);
                let msg = wparam.0 as u32;
                let down = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
                let up = msg == WM_KEYUP || msg == WM_SYSKEYUP;
                if down || up {
                    push(RawHookEvent::Key {
                        vk: kbd.vkCode,
                        scan: kbd.scanCode,
                        extended: (kbd.flags.0 & LLKHF_EXTENDED.0) != 0,
                        down,
                    });
                }
            }
        }));
        CallNextHookEx(HHOOK::default(), code, wparam, lparam)
    }

    unsafe extern "system" fn mouse_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        let _ = catch_unwind(AssertUnwindSafe(|| {
            if code >= 0 && lparam.0 != 0 {
                let ms = &*(lparam.0 as *const MSLLHOOKSTRUCT);
                let msg = wparam.0 as u32;
                match msg {
                    WM_LBUTTONDOWN => push(RawHookEvent::MouseButton {
                        button: MouseButton::Left,
                        down: true,
                        x: ms.pt.x,
                        y: ms.pt.y,
                    }),
                    WM_LBUTTONUP => push(RawHookEvent::MouseButton {
                        button: MouseButton::Left,
                        down: false,
                        x: ms.pt.x,
                        y: ms.pt.y,
                    }),
                    WM_RBUTTONDOWN => push(RawHookEvent::MouseButton {
                        button: MouseButton::Right,
                        down: true,
                        x: ms.pt.x,
                        y: ms.pt.y,
                    }),
                    WM_RBUTTONUP => push(RawHookEvent::MouseButton {
                        button: MouseButton::Right,
                        down: false,
                        x: ms.pt.x,
                        y: ms.pt.y,
                    }),
                    WM_MBUTTONDOWN => push(RawHookEvent::MouseButton {
                        button: MouseButton::Middle,
                        down: true,
                        x: ms.pt.x,
                        y: ms.pt.y,
                    }),
                    WM_MBUTTONUP => push(RawHookEvent::MouseButton {
                        button: MouseButton::Middle,
                        down: false,
                        x: ms.pt.x,
                        y: ms.pt.y,
                    }),
                    WM_MOUSEMOVE if should_send_mouse_move() => push(RawHookEvent::MouseMove {
                        x: ms.pt.x,
                        y: ms.pt.y,
                    }),
                    WM_MOUSEWHEEL => {
                        let wheel_delta = ((ms.mouseData >> 16) as i16) as i32;
                        let rotation = if wheel_delta >= 0 { -1 } else { 1 };
                        push(RawHookEvent::MouseWheel { delta: rotation });
                    }
                    _ => {}
                }
            }
        }));
        CallNextHookEx(HHOOK::default(), code, wparam, lparam)
    }

    pub fn normalize_to_monitor(x: i32, y: i32) -> (f64, f64) {
        LAST_MONITOR.with(|cached| {
            let mut cached = cached.borrow_mut();
            let bounds = match *cached {
                Some((left, top, right, bottom))
                    if x >= left && x < right && y >= top && y < bottom =>
                {
                    (left, top, right, bottom)
                }
                _ => unsafe {
                    let pt = POINT { x, y };
                    let hmon = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
                    let mut info = MONITORINFO {
                        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                        ..Default::default()
                    };
                    if GetMonitorInfoW(hmon, &mut info).as_bool() {
                        let r = info.rcMonitor;
                        let next = (r.left, r.top, r.right, r.bottom);
                        *cached = Some(next);
                        next
                    } else {
                        return (0.5, 0.5);
                    }
                },
            };
            let (left, top, right, bottom) = bounds;
            let w = (right - left).max(1) as f64;
            let h = (bottom - top).max(1) as f64;
            ((x - left) as f64 / w, (y - top) as f64 / h)
        })
    }

    pub fn run_hook_loop(tx: Sender<RawHookEvent>) {
        {
            let mut guard = SENDER.lock().unwrap();
            *guard = Some(tx);
        }
        unsafe {
            let tid = GetCurrentThreadId();
            HOOK_THREAD_ID.store(tid, std::sync::atomic::Ordering::Release);

            let kb_hook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(kb_proc), HINSTANCE::default(), 0);
            let ms_hook = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_proc), HINSTANCE::default(), 0);

            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }

            if let Ok(h) = kb_hook {
                let _ = UnhookWindowsHookEx(h);
            }
            if let Ok(h) = ms_hook {
                let _ = UnhookWindowsHookEx(h);
            }
            HOOK_THREAD_ID.store(0, std::sync::atomic::Ordering::Release);
        }
        if let Ok(mut guard) = SENDER.lock() {
            *guard = None;
        }
    }

    pub fn stop_hook_loop() {
        let tid = HOOK_THREAD_ID.load(std::sync::atomic::Ordering::Acquire);
        if tid != 0 {
            unsafe {
                let _ = PostThreadMessageW(tid, WM_QUIT, WPARAM(0), LPARAM(0));
            }
        }
    }
}

pub fn start_input(
    send: Arc<dyn Fn(InputEvent) + Send + Sync>,
    can_send_key: Arc<dyn Fn() -> bool + Send + Sync>,
    privacy_typing: Arc<dyn Fn() + Send + Sync>,
    on_alt: Arc<dyn Fn() + Send + Sync>,
    on_double_alt: Arc<dyn Fn() + Send + Sync>,
) {
    if STARTED.swap(true, Ordering::AcqRel) {
        return;
    }

    let (tx, rx) = mpsc::channel::<RawHookEvent>();

    thread::spawn(move || {
        let mut held: HashSet<u32> = HashSet::new();
        let mut last_move = Instant::now() - Duration::from_millis(64);
        let mut last_alt_tap = Instant::now() - Duration::from_millis(1000);

        while let Ok(raw) = rx.recv() {
            if !STARTED.load(Ordering::Acquire) {
                break;
            }
            match raw {
                RawHookEvent::Key {
                    vk,
                    scan,
                    extended,
                    down,
                } => {
                    // Track Alt state (VK_LMENU = 0xA4, VK_RMENU = 0xA5, VK_MENU = 0x12)
                    if vk == 0xA4 || vk == 0xA5 || vk == 0x12 {
                        let changed = ALT_DOWN.swap(down, Ordering::AcqRel) != down;
                        if changed {
                            on_alt();
                            if down {
                                let now = Instant::now();
                                if now.duration_since(last_alt_tap) <= Duration::from_millis(450) {
                                    on_double_alt();
                                    last_alt_tap = now - Duration::from_millis(1000);
                                } else {
                                    last_alt_tap = now;
                                }
                            }
                        }
                    }

                    // Map Numpad Enter (VK_RETURN + extended) to 0x10D to match keyboardLayout.ts
                    let mapped_vk = if vk == 0x0D && extended { 0x10D } else { vk };
                    let key_id = (mapped_vk << 8) | (scan & 0xFF);

                    if down {
                        if !can_send_key() {
                            if !held.contains(&key_id) {
                                privacy_typing();
                            }
                            held.insert(key_id);
                            continue;
                        }
                        let repeat = held.contains(&key_id);
                        held.insert(key_id);
                        send(InputEvent::KeyDown {
                            vk: mapped_vk,
                            scan: key_id,
                            repeat,
                        });
                    } else {
                        held.remove(&key_id);
                        if !can_send_key() {
                            continue;
                        }
                        send(InputEvent::KeyUp {
                            vk: mapped_vk,
                            scan: key_id,
                        });
                    }
                }
                RawHookEvent::MouseButton { button, down, x, y } => {
                    if down {
                        send(InputEvent::MouseDown { button, x, y });
                    } else {
                        send(InputEvent::MouseUp { button, x, y });
                    }
                }
                RawHookEvent::MouseMove { x, y } => {
                    let now = Instant::now();
                    if now.duration_since(last_move) < Duration::from_millis(32) {
                        continue;
                    }
                    last_move = now;
                    #[cfg(target_os = "windows")]
                    let (nx, ny) = win_hook::normalize_to_monitor(x, y);
                    #[cfg(not(target_os = "windows"))]
                    let (nx, ny) = (0.5, 0.5);
                    send(InputEvent::MouseMove { x, y, nx, ny });
                }
                RawHookEvent::MouseWheel { delta } => {
                    send(InputEvent::MouseWheel { delta });
                }
            }
        }
    });

    #[cfg(target_os = "windows")]
    thread::spawn(move || {
        win_hook::run_hook_loop(tx);
    });
}

pub fn stop_input() {
    if !STARTED.swap(false, Ordering::AcqRel) {
        return;
    }
    ALT_DOWN.store(false, Ordering::Release);
    #[cfg(target_os = "windows")]
    win_hook::stop_hook_loop();
}
