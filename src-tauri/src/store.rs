use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

use serde_json::{Map, Value};

use crate::gif_cats::gif_cat;
use crate::types::{Layout, Orientation, RenderMode, Settings};

static STORE: OnceLock<Mutex<Settings>> = OnceLock::new();

fn settings_path() -> PathBuf {
    #[cfg(target_os = "windows")]
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."));
    #[cfg(not(target_os = "windows"))]
    let base = std::env::var_os("HOME")
        .map(|h| PathBuf::from(h).join(".config"))
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("TypingCat").join("settings.json")
}

fn sanitize_settings(candidate: &Map<String, Value>) -> Settings {
    let mut s = Settings::default();

    if let Some(v) = candidate.get("catBreed").and_then(Value::as_str) {
        s.cat_breed = gif_cat(v).id;
    } else {
        s.cat_breed = gif_cat(&s.cat_breed).id;
    }
    if let Some(v) = candidate.get("scale").and_then(Value::as_f64) {
        let num = if v.is_finite() && v != 0.0 { v } else { 1.0 };
        s.scale = num.clamp(0.2, 1.5);
    }
    if let Some(v) = candidate.get("keyboardLayout").and_then(Value::as_str) {
        s.keyboard_layout = match v {
            "108" => Layout::Full108,
            _ => Layout::Compact65,
        };
    }
    if let Some(v) = candidate.get("keyboardOrientation").and_then(Value::as_str) {
        s.keyboard_orientation = match v {
            "viewer" => Orientation::Viewer,
            _ => Orientation::Cat,
        };
    }
    s.render_mode = RenderMode::Mode2d;

    if let Some(v) = candidate.get("showKeyBubbles").and_then(Value::as_bool) {
        s.show_key_bubbles = v;
    }
    if let Some(v) = candidate.get("soundEnabled").and_then(Value::as_bool) {
        s.sound_enabled = v;
    }
    if let Some(v) = candidate.get("meowEnabled").and_then(Value::as_bool) {
        s.meow_enabled = v;
    } else if let Some(v) = candidate.get("soundEnabled").and_then(Value::as_bool) {
        s.meow_enabled = v;
    }
    if let Some(v) = candidate.get("keySoundEnabled").and_then(Value::as_bool) {
        s.key_sound_enabled = v;
    }
    if let Some(v) = candidate.get("memoryMeterEnabled").and_then(Value::as_bool) {
        s.memory_meter_enabled = v;
    }
    if let Some(v) = candidate.get("memoryThreshold").and_then(Value::as_u64) {
        s.memory_threshold = v.clamp(1, 100) as u8;
    }
    if let Some(v) = candidate.get("alwaysOnTop").and_then(Value::as_bool) {
        s.always_on_top = v;
    }
    if let Some(v) = candidate.get("clickThroughLocked").and_then(Value::as_bool) {
        s.click_through_locked = v;
    }
    if let Some(v) = candidate
        .get("privacyPasswordGuard")
        .and_then(Value::as_bool)
    {
        s.privacy_password_guard = v;
    }
    if let Some(v) = candidate.get("autostart").and_then(Value::as_bool) {
        s.autostart = v;
    }
    if let Some(v) = candidate.get("paused").and_then(Value::as_bool) {
        s.paused = v;
    }
    if let Some(v) = candidate.get("obsEnabled").and_then(Value::as_bool) {
        s.obs_enabled = v;
    }
    if let Some(v) = candidate.get("obsHidePet").and_then(Value::as_bool) {
        s.obs_hide_pet = v;
    }
    if let Some(v) = candidate.get("mcpEnabled").and_then(Value::as_bool) {
        s.mcp_enabled = v;
    }
    if let Some(v) = candidate.get("displayId") {
        s.display_id = if v.is_null() {
            None
        } else {
            v.as_i64().or_else(|| v.as_f64().map(|n| n as i64))
        };
    }
    if let Some(v) = candidate.get("x") {
        s.x = if v.is_null() {
            None
        } else {
            v.as_f64().filter(|n| n.is_finite())
        };
    }
    if let Some(v) = candidate.get("y") {
        s.y = if v.is_null() {
            None
        } else {
            v.as_f64().filter(|n| n.is_finite())
        };
    }

    s
}

pub fn init_store() -> Settings {
    let initial = match fs::read_to_string(settings_path()) {
        Ok(raw) => match serde_json::from_str::<Value>(&raw) {
            Ok(Value::Object(map)) => sanitize_settings(&map),
            _ => Settings::default(),
        },
        Err(_) => Settings::default(),
    };
    let mutex = STORE.get_or_init(|| Mutex::new(initial.clone()));
    mutex.lock().unwrap().clone()
}

pub fn get_settings() -> Settings {
    STORE
        .get_or_init(|| Mutex::new(Settings::default()))
        .lock()
        .unwrap()
        .clone()
}

pub fn update_settings_patch(patch: &Map<String, Value>) -> Settings {
    let mutex = STORE.get_or_init(|| Mutex::new(Settings::default()));
    let mut guard = mutex.lock().unwrap();
    let mut merged = match serde_json::to_value(&*guard) {
        Ok(Value::Object(m)) => m,
        _ => Map::new(),
    };
    for (k, v) in patch {
        merged.insert(k.clone(), v.clone());
    }
    let next = sanitize_settings(&merged);
    *guard = next.clone();
    let path = settings_path();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(&next) {
        let _ = fs::write(&path, json);
    }
    next
}

#[cfg(test)]
mod store_tests {
    use super::*;

    #[test]
    fn sanitize_legacy_and_bounds() {
        let mut raw = Map::new();
        raw.insert("catBreed".into(), Value::String("ink-cow".into()));
        raw.insert("scale".into(), Value::from(3.5));
        raw.insert("soundEnabled".into(), Value::Bool(false));
        raw.insert("renderMode".into(), Value::String("3d".into()));
        raw.insert("keyboardLayout".into(), Value::String("invalid".into()));
        raw.insert("keyboardOrientation".into(), Value::String("viewer".into()));

        let s = sanitize_settings(&raw);
        assert_eq!(s.cat_breed, "cow");
        assert_eq!(s.scale, 1.5);
        assert!(!s.sound_enabled);
        assert!(!s.meow_enabled); // inherited from soundEnabled when absent
        assert_eq!(s.render_mode, RenderMode::Mode2d);
        assert_eq!(s.keyboard_layout, Layout::Compact65);
        assert_eq!(s.keyboard_orientation, Orientation::Viewer);
        assert!(s.memory_meter_enabled);
        assert_eq!(s.memory_threshold, 80);

        raw.insert("scale".into(), Value::from(0.05));
        raw.insert("meowEnabled".into(), Value::Bool(true));
        raw.insert("memoryMeterEnabled".into(), Value::Bool(false));
        raw.insert("memoryThreshold".into(), Value::from(125));
        let s2 = sanitize_settings(&raw);
        assert_eq!(s2.scale, 0.2);
        assert!(s2.meow_enabled);
        assert!(!s2.memory_meter_enabled);
        assert_eq!(s2.memory_threshold, 100);
    }
}
