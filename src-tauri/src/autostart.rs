#[cfg(target_os = "windows")]
mod imp {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER,
        KEY_WRITE, REG_SZ,
    };

    const RUN_KEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
    const VALUE_NAME: &str = "TypingCat";

    fn wide(s: &str) -> Vec<u16> {
        OsStr::new(s)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    pub fn set_autostart(enabled: bool) -> bool {
        let key_w = wide(RUN_KEY);
        let val_w = wide(VALUE_NAME);
        let mut hkey = HKEY::default();
        unsafe {
            if RegOpenKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(key_w.as_ptr()),
                0,
                KEY_WRITE,
                &mut hkey,
            )
            .is_err()
            {
                return false;
            }
            let ok = if enabled {
                if let Ok(exe) = std::env::current_exe() {
                    let cmd = format!("\"{}\"", exe.display());
                    let data = wide(&cmd);
                    let bytes = std::slice::from_raw_parts(
                        data.as_ptr() as *const u8,
                        data.len() * std::mem::size_of::<u16>(),
                    );
                    RegSetValueExW(hkey, PCWSTR(val_w.as_ptr()), 0, REG_SZ, Some(bytes)).is_ok()
                } else {
                    false
                }
            } else {
                RegDeleteValueW(hkey, PCWSTR(val_w.as_ptr())).is_ok()
            };
            let _ = RegCloseKey(hkey);
            ok
        }
    }
}

pub fn is_supported() -> bool {
    cfg!(target_os = "windows")
}

pub fn set_autostart(enabled: bool) -> bool {
    #[cfg(target_os = "windows")]
    {
        imp::set_autostart(enabled)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = enabled;
        false
    }
}
