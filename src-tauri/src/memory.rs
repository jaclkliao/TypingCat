use serde::Serialize;
#[cfg(target_os = "windows")]
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryInfo {
    pub total_bytes: u64,
    pub available_bytes: u64,
    pub used_bytes: u64,
    pub used_percent: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryProcess {
    pub pid: u32,
    pub name: String,
    pub working_set_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupReport {
    pub before: MemoryInfo,
    pub after: MemoryInfo,
    pub processes_trimmed: u32,
    pub working_set_reduced_bytes: u64,
}

#[cfg(target_os = "windows")]
#[derive(Default)]
pub struct AutoCleanup {
    handled_threshold: Option<u8>,
    last_attempt: Option<Instant>,
}

#[cfg(target_os = "windows")]
impl AutoCleanup {
    const COOLDOWN: Duration = Duration::from_secs(120);

    pub fn ready(&mut self, percent: Option<f64>, threshold: u8, now: Instant) -> bool {
        let Some(percent) = percent else { return false };
        if percent < f64::from(threshold) {
            self.handled_threshold = None;
            return false;
        }
        self.handled_threshold != Some(threshold)
            && self
                .last_attempt
                .is_none_or(|last| now.duration_since(last) >= Self::COOLDOWN)
    }

    pub fn record(&mut self, threshold: u8, now: Instant) {
        self.handled_threshold = Some(threshold);
        self.last_attempt = Some(now);
    }
}

#[cfg(all(test, target_os = "windows"))]
#[test]
fn automatic_cleanup_triggers_once_per_high_usage_period_with_cooldown() {
    let now = Instant::now();
    let mut pressure = AutoCleanup::default();
    assert!(!pressure.ready(None, 80, now));
    assert!(!pressure.ready(Some(79.9), 80, now));
    assert!(pressure.ready(Some(80.0), 80, now));
    pressure.record(80, now);
    assert!(!pressure.ready(Some(83.0), 80, now + AutoCleanup::COOLDOWN));
    assert!(!pressure.ready(Some(78.0), 80, now + Duration::from_secs(10)));
    assert!(!pressure.ready(Some(83.0), 80, now + Duration::from_secs(20)));
    assert!(pressure.ready(Some(83.0), 80, now + AutoCleanup::COOLDOWN));
}

#[cfg(target_os = "windows")]
mod windows_memory {
    use std::cmp::Reverse;

    use windows::core::{Error, Owned};
    use windows::Win32::Foundation::{ERROR_NO_MORE_FILES, HANDLE};
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::ProcessStatus::{
        EmptyWorkingSet, GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS,
    };
    use windows::Win32::System::RemoteDesktop::ProcessIdToSessionId;
    use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    use windows::Win32::System::Threading::{
        OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_QUOTA,
    };

    use super::{CleanupReport, MemoryInfo, MemoryProcess};

    fn read_info() -> windows::core::Result<MemoryInfo> {
        let mut status = MEMORYSTATUSEX {
            dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
            ..Default::default()
        };
        unsafe { GlobalMemoryStatusEx(&mut status) }?;
        let total = status.ullTotalPhys;
        let available = status.ullAvailPhys.min(total);
        let used = total - available;
        Ok(MemoryInfo {
            total_bytes: total,
            available_bytes: available,
            used_bytes: used,
            used_percent: if total == 0 {
                0.0
            } else {
                used as f64 * 100.0 / total as f64
            },
        })
    }

    pub fn info() -> MemoryInfo {
        read_info().unwrap_or_default()
    }

    fn working_set(process: HANDLE) -> windows::core::Result<u64> {
        let size = std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
        let mut counters = PROCESS_MEMORY_COUNTERS {
            cb: size,
            ..Default::default()
        };
        unsafe { GetProcessMemoryInfo(process, &mut counters, size) }?;
        Ok(counters.WorkingSetSize as u64)
    }

    fn visit_processes(mut visit: impl FnMut(&PROCESSENTRY32W)) -> windows::core::Result<()> {
        let snapshot = unsafe { Owned::new(CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)?) };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut next = unsafe { Process32FirstW(*snapshot, &mut entry) };
        while next.is_ok() {
            visit(&entry);
            next = unsafe { Process32NextW(*snapshot, &mut entry) };
        }
        match next {
            Err(error) if error.code() == ERROR_NO_MORE_FILES.to_hresult() => Ok(()),
            result => result,
        }
    }

    pub fn processes() -> Result<Vec<MemoryProcess>, String> {
        let mut result = Vec::new();
        visit_processes(|entry| {
            let pid = entry.th32ProcessID;
            let Ok(process) =
                (unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) })
            else {
                return;
            };
            let process = unsafe { Owned::new(process) };
            if let Ok(bytes) = working_set(*process) {
                let name = entry
                    .szExeFile
                    .split(|&value| value == 0)
                    .next()
                    .unwrap_or(&[]);
                result.push(MemoryProcess {
                    pid,
                    name: String::from_utf16_lossy(name),
                    working_set_bytes: bytes,
                });
            }
        })
        .map_err(|error| error.to_string())?;
        result.sort_unstable_by_key(|process| (Reverse(process.working_set_bytes), process.pid));
        Ok(result)
    }

    fn session_id(pid: u32) -> Result<u32, Error> {
        let mut session = 0;
        unsafe { ProcessIdToSessionId(pid, &mut session) }?;
        Ok(session)
    }

    fn trim_working_set(pid: u32, session: u32) -> Option<u64> {
        let process = unsafe {
            Owned::new(
                OpenProcess(
                    PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SET_QUOTA,
                    false,
                    pid,
                )
                .ok()?,
            )
        };
        if session_id(pid).ok()? != session {
            return None;
        }
        let before = working_set(*process).ok()?;
        unsafe { EmptyWorkingSet(*process) }.ok()?;
        Some(working_set(*process).map_or(0, |after| before.saturating_sub(after)))
    }

    pub fn clean() -> Result<CleanupReport, String> {
        let session = session_id(std::process::id()).map_err(|error| error.to_string())?;
        let before = read_info().map_err(|error| error.to_string())?;
        let mut processes_trimmed = 0;
        let mut working_set_reduced_bytes = 0;
        visit_processes(|entry| {
            if let Some(bytes) = trim_working_set(entry.th32ProcessID, session) {
                processes_trimmed += 1;
                working_set_reduced_bytes += bytes;
            }
        })
        .map_err(|error| error.to_string())?;
        let after = read_info().map_err(|error| error.to_string())?;
        Ok(CleanupReport {
            before,
            after,
            processes_trimmed,
            working_set_reduced_bytes,
        })
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn process_list_includes_current_process_and_is_sorted_by_memory() {
            let processes = processes().unwrap();
            assert!(processes
                .iter()
                .any(|process| process.pid == std::process::id() && process.working_set_bytes > 0));
            assert!(processes
                .windows(2)
                .all(|pair| pair[0].working_set_bytes >= pair[1].working_set_bytes));
        }

        #[test]
        fn trims_resident_pages_and_preserves_process_memory() {
            let mut pages = vec![0u8; 24 * 1024 * 1024];
            for page in pages.chunks_mut(4096) {
                page[0] = 42;
            }
            std::hint::black_box(&pages);
            let pid = std::process::id();
            let reduced = trim_working_set(pid, session_id(pid).unwrap()).unwrap();
            println!("Windows trimmed {reduced} working-set bytes");
            assert!(reduced > 1024 * 1024);
            assert!(pages.chunks(4096).all(|page| page[0] == 42));
        }
    }
}

#[cfg(target_os = "windows")]
pub use windows_memory::{clean, info, processes};

#[cfg(not(target_os = "windows"))]
pub fn info() -> MemoryInfo {
    MemoryInfo::default()
}

#[cfg(not(target_os = "windows"))]
pub fn clean() -> Result<CleanupReport, String> {
    Err("系统不支持内存清理".into())
}

#[cfg(not(target_os = "windows"))]
pub fn processes() -> Result<Vec<MemoryProcess>, String> {
    Err("系统不支持读取内存进程".into())
}
