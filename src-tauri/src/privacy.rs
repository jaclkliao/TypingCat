use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::store;

static RUNNING: AtomicBool = AtomicBool::new(false);
static SAFE: AtomicBool = AtomicBool::new(false);
static LAST_SIGNAL_MS: AtomicU64 = AtomicU64::new(0);
static LAST_ACTIVE: AtomicBool = AtomicBool::new(false);

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn privacy_active() -> bool {
    if !store::get_settings().privacy_password_guard {
        return false;
    }
    if !SAFE.load(Ordering::Acquire) {
        return true;
    }
    let last = LAST_SIGNAL_MS.load(Ordering::Acquire);
    now_ms().saturating_sub(last) > 1500
}

#[cfg(target_os = "windows")]
mod win_probe {
    use windows::Win32::Foundation::{BOOL, HWND};
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
        COINIT_MULTITHREADED,
    };
    use windows::Win32::UI::Accessibility::{CUIAutomation, IUIAutomation};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetForegroundWindow, GetGUIThreadInfo, GetWindowLongW,
        GetWindowThreadProcessId, GUITHREADINFO, GWL_STYLE,
    };

    const ES_PASSWORD: i32 = 0x20;

    fn legacy_password() -> bool {
        unsafe {
            let fg: HWND = GetForegroundWindow();
            if fg.0.is_null() {
                return false;
            }
            let thread_id = GetWindowThreadProcessId(fg, None);
            if thread_id == 0 {
                return false;
            }
            let mut info = GUITHREADINFO {
                cbSize: std::mem::size_of::<GUITHREADINFO>() as u32,
                ..Default::default()
            };
            if GetGUIThreadInfo(thread_id, &mut info).is_err() || info.hwndFocus.0.is_null() {
                return false;
            }
            let mut buf = [0u16; 128];
            let len = GetClassNameW(info.hwndFocus, &mut buf) as usize;
            if len == 0 {
                return false;
            }
            let cls = String::from_utf16_lossy(&buf[..len]);
            cls.eq_ignore_ascii_case("Edit")
                && (GetWindowLongW(info.hwndFocus, GWL_STYLE) & ES_PASSWORD) != 0
        }
    }

    pub struct UiaGuard {
        uia: Option<IUIAutomation>,
    }

    impl UiaGuard {
        pub fn new() -> Self {
            unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
                let uia = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok();
                Self { uia }
            }
        }

        /// Returns `Some(true)` if a password field is focused, `Some(false)` if confirmed safe,
        /// or `None` if detection failed (caller stays in fail-safe privacy mode).
        pub fn is_password_focused(&mut self) -> Option<bool> {
            unsafe {
                if self.uia.is_none() {
                    self.uia = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok();
                }
                let mut secure = false;
                if let Some(uia) = &self.uia {
                    match uia.GetFocusedElement() {
                        Ok(elem) => {
                            let is_pw: BOOL = elem.CurrentIsPassword().unwrap_or(BOOL(0));
                            if is_pw.as_bool() {
                                secure = true;
                            }
                        }
                        Err(_) => {
                            // Even if UIA cannot inspect the focused element (e.g. elevated window),
                            // fall back to legacy check only when foreground is non-null; otherwise fail safe.
                            if GetForegroundWindow().0.is_null() {
                                return None;
                            }
                        }
                    }
                }
                if !secure {
                    secure = legacy_password();
                }
                Some(secure)
            }
        }
    }

    impl Drop for UiaGuard {
        fn drop(&mut self) {
            self.uia = None;
            unsafe {
                CoUninitialize();
            }
        }
    }
}

pub fn start_privacy(on_change: Arc<dyn Fn(bool) + Send + Sync>) {
    if RUNNING.swap(true, Ordering::AcqRel) {
        return;
    }

    let notify = move || {
        let active = privacy_active();
        let prev = LAST_ACTIVE.swap(active, Ordering::AcqRel);
        if active != prev {
            on_change(active);
        }
    };

    notify();

    thread::spawn(move || {
        #[cfg(target_os = "windows")]
        let mut guard = win_probe::UiaGuard::new();

        while RUNNING.load(Ordering::Acquire) {
            #[cfg(target_os = "windows")]
            {
                match guard.is_password_focused() {
                    Some(is_pw) => {
                        SAFE.store(!is_pw, Ordering::Release);
                        LAST_SIGNAL_MS.store(now_ms(), Ordering::Release);
                    }
                    None => {
                        SAFE.store(false, Ordering::Release);
                    }
                }
            }
            notify();
            thread::sleep(Duration::from_millis(450));
        }
    });
}

pub fn stop_privacy() {
    RUNNING.store(false, Ordering::Release);
    SAFE.store(false, Ordering::Release);
    LAST_SIGNAL_MS.store(0, Ordering::Release);
    LAST_ACTIVE.store(false, Ordering::Release);
}
