use std::sync::Mutex;

use serde_json::{Map, Value};
use tauri::image::Image;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Wry};

use crate::autostart;
use crate::gif_cats::all_cats;
use crate::store::get_settings;
use crate::types::{Layout, Orientation, Settings};

static TRAY: Mutex<Option<TrayIcon<Wry>>> = Mutex::new(None);

pub const SCALES: &[f64] = &[0.2, 0.5, 0.75, 1.0, 1.25, 1.5];

pub fn monitor_id(mon: &tauri::Monitor) -> i64 {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    mon.name().hash(&mut hasher);
    mon.position().x.hash(&mut hasher);
    mon.position().y.hash(&mut hasher);
    mon.size().width.hash(&mut hasher);
    mon.size().height.hash(&mut hasher);
    // Keep within 53-bit signed integer range so JS numbers represent it exactly.
    (hasher.finish() & 0x000F_FFFF_FFFF_FFFF) as i64
}

pub fn build_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let settings = get_settings();
    let autostart_supported = autostart::is_supported();

    let skin_items = all_cats()
        .into_iter()
        .map(|cat| {
            let label = format!("{} {}", cat.emoji.as_deref().unwrap_or("🐈"), cat.name);
            let checked = settings.cat_breed == cat.id;
            CheckMenuItem::with_id(
                app,
                format!("cat:{}", cat.id),
                label,
                true,
                checked,
                None::<&str>,
            )
        })
        .collect::<tauri::Result<Vec<_>>>()?;
    let skin_refs: Vec<&dyn tauri::menu::IsMenuItem<Wry>> = skin_items
        .iter()
        .map(|i| i as &dyn tauri::menu::IsMenuItem<Wry>)
        .collect();
    let skin_sub = Submenu::with_items(app, "皮肤", true, &skin_refs)?;

    let layout_65 = CheckMenuItem::with_id(
        app,
        "layout:65",
        "65% 紧凑",
        true,
        settings.keyboard_layout == Layout::Compact65,
        None::<&str>,
    )?;
    let layout_108 = CheckMenuItem::with_id(
        app,
        "layout:108",
        "108 全尺寸",
        true,
        settings.keyboard_layout == Layout::Full108,
        None::<&str>,
    )?;
    let layout_sub = Submenu::with_items(app, "键盘布局", true, &[&layout_65, &layout_108])?;

    let view_cat = CheckMenuItem::with_id(
        app,
        "orient:cat",
        "面向猫咪",
        true,
        settings.keyboard_orientation == Orientation::Cat,
        None::<&str>,
    )?;
    let view_viewer = CheckMenuItem::with_id(
        app,
        "orient:viewer",
        "面向观众",
        true,
        settings.keyboard_orientation == Orientation::Viewer,
        None::<&str>,
    )?;
    let view_sub = Submenu::with_items(app, "视角", true, &[&view_cat, &view_viewer])?;

    let scale_items = SCALES
        .iter()
        .map(|&v| {
            let pct = (v * 100.0).round() as i64;
            let checked = (settings.scale - v).abs() < 0.005;
            CheckMenuItem::with_id(
                app,
                format!("scale:{v}"),
                format!("{pct}%"),
                true,
                checked,
                None::<&str>,
            )
        })
        .collect::<tauri::Result<Vec<_>>>()?;
    let scale_refs: Vec<&dyn tauri::menu::IsMenuItem<Wry>> = scale_items
        .iter()
        .map(|i| i as &dyn tauri::menu::IsMenuItem<Wry>)
        .collect();
    let scale_sub = Submenu::with_items(app, "尺寸", true, &scale_refs)?;

    let mut display_items = vec![CheckMenuItem::with_id(
        app,
        "display:free",
        "自由摆放",
        true,
        settings.display_id.is_none(),
        None::<&str>,
    )?];
    if let Ok(monitors) = app.available_monitors() {
        for (idx, mon) in monitors.iter().enumerate() {
            let id = monitor_id(mon);
            let sz = mon.size();
            let scale = mon.scale_factor();
            let w = (sz.width as f64 / scale).round() as u32;
            let h = (sz.height as f64 / scale).round() as u32;
            display_items.push(CheckMenuItem::with_id(
                app,
                format!("display:{id}"),
                format!("显示器 {} ({w}×{h})", idx + 1),
                true,
                settings.display_id == Some(id),
                None::<&str>,
            )?);
        }
    }
    let display_refs: Vec<&dyn tauri::menu::IsMenuItem<Wry>> = display_items
        .iter()
        .map(|i| i as &dyn tauri::menu::IsMenuItem<Wry>)
        .collect();
    let display_sub = Submenu::with_items(app, "显示器", true, &display_refs)?;

    let sep1 = PredefinedMenuItem::separator(app)?;
    let open_panel = MenuItem::with_id(app, "action:panel", "打开控制面板", true, None::<&str>)?;

    let t_meow = CheckMenuItem::with_id(
        app,
        "toggle:meowEnabled",
        "猫叫声",
        true,
        settings.meow_enabled,
        None::<&str>,
    )?;
    let t_purr = CheckMenuItem::with_id(
        app,
        "toggle:soundEnabled",
        "呼噜声",
        true,
        settings.sound_enabled,
        None::<&str>,
    )?;
    let t_bubbles = CheckMenuItem::with_id(
        app,
        "toggle:showKeyBubbles",
        "按键气泡",
        true,
        settings.show_key_bubbles,
        None::<&str>,
    )?;
    let t_keysound = CheckMenuItem::with_id(
        app,
        "toggle:keySoundEnabled",
        "按键麻将音",
        true,
        settings.key_sound_enabled,
        None::<&str>,
    )?;
    let t_memory_meter = CheckMenuItem::with_id(
        app,
        "toggle:memoryMeterEnabled",
        "内存条开启",
        true,
        settings.memory_meter_enabled,
        None::<&str>,
    )?;
    let t_top = CheckMenuItem::with_id(
        app,
        "toggle:alwaysOnTop",
        "始终置顶",
        true,
        settings.always_on_top,
        None::<&str>,
    )?;
    let t_click = CheckMenuItem::with_id(
        app,
        "toggle:clickThroughLocked",
        "锁定点击穿透（Alt 临时解锁）",
        true,
        settings.click_through_locked,
        None::<&str>,
    )?;
    let t_privacy = CheckMenuItem::with_id(
        app,
        "toggle:privacyPasswordGuard",
        "密码防偷窥",
        true,
        settings.privacy_password_guard,
        None::<&str>,
    )?;
    let t_autostart = CheckMenuItem::with_id(
        app,
        "toggle:autostart",
        "开机自启",
        autostart_supported,
        settings.autostart,
        None::<&str>,
    )?;
    let t_paused = CheckMenuItem::with_id(
        app,
        "toggle:paused",
        "暂停监听",
        true,
        settings.paused,
        None::<&str>,
    )?;

    let sep2 = PredefinedMenuItem::separator(app)?;
    let check_update = MenuItem::with_id(app, "action:update", "检查更新", true, None::<&str>)?;
    let reset_corner = MenuItem::with_id(app, "action:reset", "重置到右下角", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "action:quit", "退出", true, None::<&str>)?;

    Menu::with_items(
        app,
        &[
            &skin_sub,
            &layout_sub,
            &view_sub,
            &scale_sub,
            &display_sub,
            &sep1,
            &open_panel,
            &t_meow,
            &t_purr,
            &t_bubbles,
            &t_keysound,
            &t_memory_meter,
            &t_top,
            &t_click,
            &t_privacy,
            &t_autostart,
            &t_paused,
            &sep2,
            &check_update,
            &reset_corner,
            &quit,
        ],
    )
}

pub fn refresh_tray_menu(app: &AppHandle) {
    if let Ok(menu) = build_menu(app) {
        if let Some(tray) = TRAY.lock().unwrap().as_ref() {
            let _ = tray.set_menu(Some(menu));
        }
    }
}

pub fn create_tray(
    app: &AppHandle,
    on_menu: impl Fn(&AppHandle, &str) + Send + Sync + 'static,
    on_toggle_pet: impl Fn(&AppHandle) + Send + Sync + 'static,
    on_open_panel: impl Fn(&AppHandle) + Send + Sync + 'static,
) -> tauri::Result<()> {
    let menu = build_menu(app)?;
    let icon = Image::from_bytes(include_bytes!("../icons/typingcat.png"))?;

    let tray = TrayIconBuilder::with_id("typingcat-tray")
        .icon(icon)
        .tooltip("TypingCat")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| {
            on_menu(app, event.id.as_ref());
        })
        .on_tray_icon_event(move |tray, event| match event {
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } => {
                on_toggle_pet(tray.app_handle());
            }
            TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } => {
                on_open_panel(tray.app_handle());
            }
            _ => {}
        })
        .build(app)?;

    *TRAY.lock().unwrap() = Some(tray);
    Ok(())
}

pub fn patch_for_menu_id(id: &str, current: &Settings) -> Option<Map<String, Value>> {
    let mut patch = Map::new();
    if let Some(cat_id) = id.strip_prefix("cat:") {
        patch.insert("catBreed".into(), Value::String(cat_id.to_string()));
        return Some(patch);
    }
    if let Some(layout) = id.strip_prefix("layout:") {
        patch.insert("keyboardLayout".into(), Value::String(layout.to_string()));
        return Some(patch);
    }
    if let Some(orient) = id.strip_prefix("orient:") {
        patch.insert(
            "keyboardOrientation".into(),
            Value::String(orient.to_string()),
        );
        return Some(patch);
    }
    if let Some(scale_str) = id.strip_prefix("scale:") {
        if let Ok(v) = scale_str.parse::<f64>() {
            patch.insert("scale".into(), Value::from(v));
            return Some(patch);
        }
    }
    if let Some(disp) = id.strip_prefix("display:") {
        if disp == "free" {
            patch.insert("displayId".into(), Value::Null);
        } else if let Ok(v) = disp.parse::<i64>() {
            patch.insert("displayId".into(), Value::from(v));
        }
        return Some(patch);
    }
    if let Some(key) = id.strip_prefix("toggle:") {
        let next = match key {
            "meowEnabled" => !current.meow_enabled,
            "soundEnabled" => !current.sound_enabled,
            "showKeyBubbles" => !current.show_key_bubbles,
            "keySoundEnabled" => !current.key_sound_enabled,
            "memoryMeterEnabled" => !current.memory_meter_enabled,
            "alwaysOnTop" => !current.always_on_top,
            "clickThroughLocked" => !current.click_through_locked,
            "privacyPasswordGuard" => !current.privacy_password_guard,
            "autostart" => !current.autostart,
            "paused" => !current.paused,
            _ => return None,
        };
        patch.insert(key.to_string(), Value::Bool(next));
        return Some(patch);
    }
    None
}
