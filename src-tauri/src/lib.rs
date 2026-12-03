mod autostart;
mod cursor;
mod gif_cats;
mod input;
mod mcp;
mod memory;
mod obs;
mod privacy;
mod store;
#[cfg(test)]
mod tests;
mod tray;
mod types;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde_json::{Map, Value};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, Position, Size, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

use crate::gif_cats::all_cats;
use crate::store::{get_settings, init_store, update_settings_patch};
use crate::types::{CursorInfo, InitialPayload, InputEvent, Layout, MouseButton, Settings};

static PET_VISIBLE: AtomicBool = AtomicBool::new(false);
static HIT_OPAQUE: AtomicBool = AtomicBool::new(false);
static CURSOR_EVENTS_IGNORED: AtomicBool = AtomicBool::new(true);
static PRIVATE_LAST: AtomicBool = AtomicBool::new(true);
static QUITTING: AtomicBool = AtomicBool::new(false);
static POSITIONING: AtomicBool = AtomicBool::new(false);
static MEMORY_CLEANING: Mutex<()> = Mutex::new(());

#[derive(Default)]
struct DragState {
    dragging: bool,
    offset_x: i32,
    offset_y: i32,
}

static DRAG: Mutex<DragState> = Mutex::new(DragState {
    dragging: false,
    offset_x: 0,
    offset_y: 0,
});

#[cfg(target_os = "windows")]
mod win_ops {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    use tauri::WebviewWindow;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongW, SetWindowLongW, SetWindowPos, GWL_EXSTYLE, HWND_NOTOPMOST, HWND_TOPMOST,
        SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SW_SHOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
    };

    fn hwnd_of(win: &WebviewWindow) -> Option<HWND> {
        win.hwnd().ok().map(|h| HWND(h.0))
    }

    pub fn setup_pet_styles(win: &WebviewWindow) {
        if let Some(hwnd) = hwnd_of(win) {
            unsafe {
                let ex = GetWindowLongW(hwnd, GWL_EXSTYLE);
                SetWindowLongW(
                    hwnd,
                    GWL_EXSTYLE,
                    ex | (WS_EX_NOACTIVATE.0 as i32) | (WS_EX_TOOLWINDOW.0 as i32),
                );
            }
        }
    }

    pub fn show_inactive(win: &WebviewWindow) {
        // Keep Tauri's internal VISIBLE flag in sync with the native window.
        // Calling ShowWindow directly leaves that flag false, so the next
        // set_ignore_cursor_events call applies SW_HIDE again.
        let _ = win.show();
    }

    pub fn hide_window(win: &WebviewWindow) {
        let _ = win.hide();
    }

    pub fn set_topmost(win: &WebviewWindow, topmost: bool) {
        if let Some(hwnd) = hwnd_of(win) {
            unsafe {
                let insert_after = if topmost {
                    HWND_TOPMOST
                } else {
                    HWND_NOTOPMOST
                };
                let _ = SetWindowPos(
                    hwnd,
                    insert_after,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                );
            }
        } else {
            let _ = win.set_always_on_top(topmost);
        }
    }

    pub fn open_external(url: &str) {
        let op: Vec<u16> = OsStr::new("open").encode_wide().chain(Some(0)).collect();
        let target: Vec<u16> = OsStr::new(url).encode_wide().chain(Some(0)).collect();
        unsafe {
            ShellExecuteW(
                HWND::default(),
                PCWSTR(op.as_ptr()),
                PCWSTR(target.as_ptr()),
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOW,
            );
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod win_ops {
    use tauri::WebviewWindow;
    pub fn setup_pet_styles(_win: &WebviewWindow) {}
    pub fn show_inactive(win: &WebviewWindow) {
        let _ = win.show();
    }
    pub fn hide_window(win: &WebviewWindow) {
        let _ = win.hide();
    }
    pub fn set_topmost(win: &WebviewWindow, topmost: bool) {
        let _ = win.set_always_on_top(topmost);
    }
    pub fn open_external(_url: &str) {}
}

fn is_pet_hit() -> bool {
    let settings = get_settings();
    HIT_OPAQUE.load(Ordering::Acquire) && (!settings.click_through_locked || input::is_alt_down())
}

fn update_hit_test(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    let opaque = is_pet_hit();
    let ignored = !opaque;
    if CURSOR_EVENTS_IGNORED.swap(ignored, Ordering::AcqRel) != ignored {
        let _ = win.set_ignore_cursor_events(ignored);
    }
}

fn dimensions(settings: &Settings) -> (f64, f64) {
    let base_w = if settings.keyboard_layout == Layout::Full108 {
        770.0
    } else {
        500.0
    };
    (
        (base_w * settings.scale).round(),
        (500.0 * settings.scale).round(),
    )
}

fn target_monitor(app: &AppHandle, settings: &Settings) -> Option<tauri::Monitor> {
    if let Some(id) = settings.display_id {
        if let Ok(monitors) = app.available_monitors() {
            if let Some(m) = monitors.into_iter().find(|m| tray::monitor_id(m) == id) {
                return Some(m);
            }
        }
    }
    app.primary_monitor().ok().flatten()
}

fn position_window(app: &AppHandle, settings: &Settings) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    POSITIONING.store(true, Ordering::Release);
    let (logical_w, logical_h) = dimensions(settings);
    let _ = win.set_size(Size::Logical(LogicalSize::new(logical_w, logical_h)));

    if let Some(mon) = target_monitor(app, settings) {
        let sf = mon.scale_factor();
        let phys_w = (logical_w * sf).round() as i32;
        let phys_h = (logical_h * sf).round() as i32;
        let wa = mon.work_area();
        let margin = (20.0 * sf).round() as i32;

        let (px, py) =
            if settings.display_id.is_some() || settings.x.is_none() || settings.y.is_none() {
                (
                    wa.position.x + wa.size.width as i32 - phys_w - margin,
                    wa.position.y + wa.size.height as i32 - phys_h - margin,
                )
            } else {
                (
                    settings.x.unwrap_or(0.0).round() as i32,
                    settings.y.unwrap_or(0.0).round() as i32,
                )
            };
        let _ = win.set_position(Position::Physical(PhysicalPosition::new(px, py)));
        cursor::set_window_bounds(px, py, phys_w.max(1) as u32, phys_h.max(1) as u32);
    }
    POSITIONING.store(false, Ordering::Release);
}

fn handle_drag(app: &AppHandle, event: &InputEvent) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    match *event {
        InputEvent::MouseDown {
            button: MouseButton::Left,
            x,
            y,
        } => {
            if !is_pet_hit() {
                return;
            }
            if let (Ok(pos), Ok(size)) = (win.outer_position(), win.outer_size()) {
                if x >= pos.x
                    && x <= pos.x + size.width as i32
                    && y >= pos.y
                    && y <= pos.y + size.height as i32
                {
                    let mut drag = DRAG.lock().unwrap();
                    drag.dragging = true;
                    drag.offset_x = x - pos.x;
                    drag.offset_y = y - pos.y;
                }
            }
        }
        InputEvent::MouseMove { x, y, .. } => {
            let (dragging, ox, oy) = {
                let drag = DRAG.lock().unwrap();
                (drag.dragging, drag.offset_x, drag.offset_y)
            };
            if dragging {
                let _ = win.set_position(Position::Physical(PhysicalPosition::new(x - ox, y - oy)));
            }
        }
        InputEvent::MouseUp {
            button: MouseButton::Left,
            ..
        } => {
            let was_dragging = {
                let mut drag = DRAG.lock().unwrap();
                let was = drag.dragging;
                drag.dragging = false;
                was
            };
            if was_dragging {
                if let Ok(pos) = win.outer_position() {
                    let mut patch = Map::new();
                    patch.insert("x".into(), Value::from(pos.x as f64));
                    patch.insert("y".into(), Value::from(pos.y as f64));
                    let next = update_settings_patch(&patch);
                    broadcast_settings(app, &next);
                }
            }
        }
        _ => {}
    }
}

fn broadcast_settings(app: &AppHandle, settings: &Settings) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.emit("settings", settings);
    }
    if let Some(ctrl) = app.get_webview_window("control") {
        let _ = ctrl.emit("settings", settings);
        let _ = ctrl.emit("cats-reload", all_cats());
    }
    obs::obs_state();
    tray::refresh_tray_menu(app);
}

fn broadcast_privacy(app: &AppHandle, active: bool) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.emit("privacy", active);
    }
    if let Some(ctrl) = app.get_webview_window("control") {
        let _ = ctrl.emit("privacy", active);
    }
    obs::obs_privacy(active);
}

fn sync_privacy(app: &AppHandle) {
    let settings = get_settings();
    if settings.privacy_password_guard {
        let app_handle = app.clone();
        privacy::start_privacy(Arc::new(move |active| {
            let prev = PRIVATE_LAST.swap(active, Ordering::AcqRel);
            if prev != active {
                broadcast_privacy(&app_handle, active);
            }
        }));
    } else {
        privacy::stop_privacy();
    }
    let active = privacy::privacy_active();
    let prev = PRIVATE_LAST.swap(active, Ordering::AcqRel);
    if prev != active {
        broadcast_privacy(app, active);
    }
}

fn start_hooks(app: &AppHandle) {
    let app_send = app.clone();
    let app_priv = app.clone();
    let app_alt = app.clone();
    let app_memory = app.clone();

    input::start_input(
        Arc::new(move |event| {
            if get_settings().paused {
                return;
            }
            if PET_VISIBLE.load(Ordering::Acquire) {
                if let Some(win) = app_send.get_webview_window("main") {
                    handle_drag(&app_send, &event);
                    if let InputEvent::MouseMove { x, y, .. } = event {
                        cursor::emit_cursor(&app_send, x, y);
                    }
                    let _ = win.emit("input-event", &event);
                }
            }
            obs::obs_input(&event);
        }),
        Arc::new(|| !privacy::privacy_active() && !get_settings().paused),
        Arc::new(move || {
            if get_settings().paused {
                return;
            }
            let event = InputEvent::PrivacyTyping;
            if PET_VISIBLE.load(Ordering::Acquire) {
                if let Some(win) = app_priv.get_webview_window("main") {
                    let _ = win.emit("input-event", &event);
                }
            }
            obs::obs_input(&event);
        }),
        Arc::new(move || {
            update_hit_test(&app_alt);
        }),
        Arc::new(move || {
            let app = app_memory.clone();
            tauri::async_runtime::spawn_blocking(move || {
                if let Some(Err(error)) = run_memory_cleanup(&app) {
                    eprintln!("[TypingCat] memory cleanup failed: {error}");
                }
            });
        }),
    );
}

fn apply_setting_change(app: &AppHandle, patch: &Map<String, Value>) -> Settings {
    let prev = get_settings();

    if let Some(Value::Bool(enabled)) = patch.get("autostart") {
        if autostart::is_supported() {
            autostart::set_autostart(*enabled);
        }
    }

    let next = update_settings_patch(patch);

    if (prev.scale - next.scale).abs() > f64::EPSILON
        || prev.keyboard_layout != next.keyboard_layout
        || prev.display_id != next.display_id
    {
        position_window(app, &next);
    }

    if prev.always_on_top != next.always_on_top {
        if let Some(win) = app.get_webview_window("main") {
            win_ops::set_topmost(&win, next.always_on_top);
        }
    }

    if prev.click_through_locked != next.click_through_locked {
        update_hit_test(app);
    }

    if prev.privacy_password_guard != next.privacy_password_guard {
        sync_privacy(app);
    }

    if prev.paused != next.paused {
        if next.paused {
            input::stop_input();
        } else {
            start_hooks(app);
        }
    }

    if prev.obs_enabled != next.obs_enabled {
        if next.obs_enabled {
            obs::obs_privacy(privacy::privacy_active());
            obs::start_obs();
        } else {
            obs::stop_obs();
        }
    }

    if prev.mcp_enabled != next.mcp_enabled {
        if next.mcp_enabled {
            mcp::start_mcp_http();
        } else {
            mcp::stop_mcp_http();
        }
    }

    broadcast_settings(app, &next);
    next
}

fn show_pet_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        win_ops::setup_pet_styles(&win);
        if get_settings().always_on_top {
            win_ops::set_topmost(&win, true);
        }
        win_ops::show_inactive(&win);
        let ignored = !is_pet_hit();
        let _ = win.set_ignore_cursor_events(ignored);
        CURSOR_EVENTS_IGNORED.store(ignored, Ordering::Release);
        PET_VISIBLE.store(true, Ordering::Release);
    }
}

fn toggle_pet_visibility(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    if PET_VISIBLE.load(Ordering::Acquire) {
        win_ops::hide_window(&win);
        CURSOR_EVENTS_IGNORED.store(true, Ordering::Release);
        PET_VISIBLE.store(false, Ordering::Release);
        DRAG.lock().unwrap().dragging = false;
    } else {
        show_pet_window(app);
    }
}

fn create_control_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let ctrl = WebviewWindowBuilder::new(app, "control", WebviewUrl::App("control.html".into()))
        .title("TypingCat 控制面板")
        .inner_size(700.0, 600.0)
        .min_inner_size(540.0, 390.0)
        .resizable(true)
        .background_color(tauri::window::Color(0x19, 0x16, 0x1e, 0xff))
        .visible(false)
        .build()?;

    let ctrl_for_close = ctrl.clone();
    ctrl.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let _ = ctrl_for_close.hide();
        }
    });
    Ok(ctrl)
}

fn open_control_panel(app: &AppHandle, open: bool) {
    if !open {
        if let Some(ctrl) = app.get_webview_window("control") {
            let _ = ctrl.hide();
        }
        return;
    }
    if let Some(ctrl) = app.get_webview_window("control") {
        if let Ok(visible) = ctrl.is_visible() {
            if !visible {
                let _ = ctrl.show();
            }
        } else {
            let _ = ctrl.show();
        }
        let _ = ctrl.set_focus();
        return;
    }

    eprintln!("[TypingCat] control panel window is unavailable");
}

fn handle_menu_action(app: &AppHandle, id: &str) {
    match id {
        "action:panel" => open_control_panel(app, true),
        "action:update" => {
            win_ops::open_external("https://github.com/jaclkliao/TypingCat/releases")
        }
        "action:reset" => {
            let mut patch = Map::new();
            patch.insert("x".into(), Value::Null);
            patch.insert("y".into(), Value::Null);
            let next = update_settings_patch(&patch);
            position_window(app, &next);
            broadcast_settings(app, &next);
        }
        "action:quit" => {
            shutdown_services();
            app.exit(0);
        }
        _ => {
            let current = get_settings();
            if let Some(patch) = tray::patch_for_menu_id(id, &current) {
                apply_setting_change(app, &patch);
            }
        }
    }
}

fn create_pet_window(app: &AppHandle, settings: &Settings) -> tauri::Result<WebviewWindow> {
    let (w, h) = dimensions(settings);
    let win = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("TypingCat")
        .inner_size(w, h)
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .skip_taskbar(true)
        .focusable(false)
        .always_on_top(settings.always_on_top)
        .visible(false)
        // wry already enables autoplay by default. Keeping the default browser
        // args lets both windows share one WebView2 environment on Windows.
        .build()?;

    win_ops::setup_pet_styles(&win);
    position_window(app, settings);
    if settings.always_on_top {
        win_ops::set_topmost(&win, true);
    }
    let _ = win.set_ignore_cursor_events(true);
    CURSOR_EVENTS_IGNORED.store(true, Ordering::Release);

    let app_moved = app.clone();
    win.on_window_event(move |event| match event {
        WindowEvent::Moved(pos) => {
            cursor::update_window_position(pos.x, pos.y);
            if POSITIONING.load(Ordering::Acquire) || DRAG.lock().unwrap().dragging {
                return;
            }
            let current = get_settings();
            if current.display_id.is_some() {
                return;
            }
            let nx = pos.x as f64;
            let ny = pos.y as f64;
            if current.x != Some(nx) || current.y != Some(ny) {
                let mut patch = Map::new();
                patch.insert("x".into(), Value::from(nx));
                patch.insert("y".into(), Value::from(ny));
                let next = update_settings_patch(&patch);
                broadcast_settings(&app_moved, &next);
            }
        }
        WindowEvent::Resized(size) => {
            cursor::update_window_size(size.width, size.height);
        }
        WindowEvent::Destroyed => {
            cursor::clear_window_bounds();
            PET_VISIBLE.store(false, Ordering::Release);
        }
        _ => {}
    });

    Ok(win)
}

fn shutdown_services() {
    if QUITTING.swap(true, Ordering::AcqRel) {
        return;
    }
    input::stop_input();
    privacy::stop_privacy();
    obs::stop_obs();
    mcp::stop_mcp_http();
}

#[tauri::command]
fn initial() -> InitialPayload {
    InitialPayload {
        settings: get_settings(),
        cats: all_cats(),
        privacy: privacy::privacy_active(),
        autostart_supported: autostart::is_supported(),
    }
}

#[tauri::command]
fn set_setting(app: AppHandle, key: String, value: Value) -> Settings {
    let mut patch = Map::new();
    patch.insert(key, value);
    apply_setting_change(&app, &patch)
}

#[tauri::command]
fn hit_test(app: AppHandle, opaque: bool) {
    HIT_OPAQUE.store(opaque, Ordering::Release);
    update_hit_test(&app);
}

#[tauri::command]
fn context_menu(app: AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        if let Ok(menu) = tray::build_menu(&app) {
            let _ = win.popup_menu(&menu);
        }
    }
}

#[tauri::command]
fn cursor_state() -> Option<CursorInfo> {
    cursor::get_last_cursor()
}

#[tauri::command]
fn unlock_audio() -> bool {
    true
}

#[tauri::command]
fn memory_info() -> memory::MemoryInfo {
    memory::info()
}

#[tauri::command]
async fn memory_processes() -> Result<Vec<memory::MemoryProcess>, String> {
    tauri::async_runtime::spawn_blocking(memory::processes)
        .await
        .map_err(|error| error.to_string())?
}

fn run_memory_cleanup(app: &AppHandle) -> Option<Result<(), String>> {
    let _guard = MEMORY_CLEANING.try_lock().ok()?;
    let _ = app.emit("memory-cleaning", ());
    let result = memory::clean();
    let _ = app.emit("memory-cleaned", result.as_ref().ok());
    Some(result.map(|_| ()))
}

#[tauri::command]
async fn clean_memory(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        run_memory_cleanup(&app).unwrap_or_else(|| Err("正在清理内存".into()))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(target_os = "windows")]
fn start_memory_monitor(app: AppHandle) {
    use std::time::{Duration, Instant};

    std::thread::spawn(move || {
        let mut pressure = memory::AutoCleanup::default();
        while !QUITTING.load(Ordering::Acquire) {
            let settings = get_settings();
            let usage = settings.memory_meter_enabled.then(memory::info);
            let percent = usage
                .filter(|sample| sample.total_bytes > 0)
                .map(|sample| sample.used_percent);
            let threshold = settings.memory_threshold;
            if pressure.ready(percent, threshold, Instant::now()) {
                if let Some(result) = run_memory_cleanup(&app) {
                    pressure.record(threshold, Instant::now());
                    if let Err(error) = result {
                        eprintln!("[TypingCat] automatic memory cleanup failed: {error}");
                    }
                }
            }
            std::thread::sleep(Duration::from_secs(5));
        }
    });
}

#[tauri::command]
fn toggle_panel(app: AppHandle, open: Option<bool>) {
    let should_open = match open {
        Some(value) => value,
        None => app
            .get_webview_window("control")
            .and_then(|window| window.is_visible().ok())
            .map(|visible| !visible)
            .unwrap_or(true),
    };
    open_control_panel(&app, should_open);
}

#[tauri::command]
fn pet_ready(app: AppHandle) {
    show_pet_window(&app);
}

pub fn run() {
    init_store();
    if std::env::args().any(|a| a == "--mcp") {
        mcp::run_mcp_stdio();
        return;
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_pet_window(app);
        }))
        .invoke_handler(tauri::generate_handler![
            initial,
            set_setting,
            hit_test,
            context_menu,
            cursor_state,
            unlock_audio,
            memory_info,
            memory_processes,
            clean_memory,
            toggle_panel,
            pet_ready,
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            let settings = get_settings();

            if let Ok(res_dir) = app.path().resource_dir() {
                obs::set_dist_dir(res_dir.join("dist"));
            }

            let _win = create_pet_window(&handle, &settings)?;

            if let Err(error) = create_control_window(&handle) {
                eprintln!("[TypingCat] failed to create control panel: {error}");
            }

            tray::create_tray(
                &handle,
                |app, id| handle_menu_action(app, id),
                |app| toggle_pet_visibility(app),
                |app| open_control_panel(app, true),
            )?;

            let mcp_handle = handle.clone();
            mcp::set_on_settings_change(Arc::new(move || {
                let next = get_settings();
                position_window(&mcp_handle, &next);
                broadcast_settings(&mcp_handle, &next);
            }));

            sync_privacy(&handle);
            if !settings.paused {
                start_hooks(&handle);
            }
            #[cfg(target_os = "windows")]
            start_memory_monitor(handle.clone());

            // Fallback show in case frontend pet_ready arrives slightly later.
            show_pet_window(&handle);
            Ok(())
        })
        .on_window_event(|_window, event| {
            if let WindowEvent::Destroyed = event {
                // Keep app alive in tray even if control window closes; main exit comes from tray quit.
            }
        })
        .build(tauri::generate_context!())
        .expect("TypingCat failed to build")
        .run(|_app_handle, event| {
            if let tauri::RunEvent::ExitRequested { api, .. } = event {
                if !QUITTING.load(Ordering::Acquire) {
                    api.prevent_exit();
                } else {
                    shutdown_services();
                }
            } else if let tauri::RunEvent::Exit = event {
                shutdown_services();
            }
        });
}
