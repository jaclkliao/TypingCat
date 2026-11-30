use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};

use crate::input;
use crate::types::CursorInfo;

static LAST_CURSOR: Mutex<Option<CursorInfo>> = Mutex::new(None);

#[derive(Clone, Copy)]
struct WindowBounds {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

static WINDOW_BOUNDS: Mutex<Option<WindowBounds>> = Mutex::new(None);

pub fn set_window_bounds(x: i32, y: i32, width: u32, height: u32) {
    if let Ok(mut bounds) = WINDOW_BOUNDS.lock() {
        *bounds = Some(WindowBounds {
            x,
            y,
            width: width.max(1),
            height: height.max(1),
        });
    }
}

pub fn update_window_position(x: i32, y: i32) {
    if let Ok(mut bounds) = WINDOW_BOUNDS.lock() {
        if let Some(current) = bounds.as_mut() {
            current.x = x;
            current.y = y;
        }
    }
}

pub fn update_window_size(width: u32, height: u32) {
    if let Ok(mut bounds) = WINDOW_BOUNDS.lock() {
        if let Some(current) = bounds.as_mut() {
            current.width = width.max(1);
            current.height = height.max(1);
        }
    }
}

pub fn clear_window_bounds() {
    if let Ok(mut bounds) = WINDOW_BOUNDS.lock() {
        *bounds = None;
    }
}

pub fn get_last_cursor() -> Option<CursorInfo> {
    LAST_CURSOR.lock().unwrap().clone()
}

pub fn emit_cursor(app: &AppHandle, screen_x: i32, screen_y: i32) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };

    let bounds = match WINDOW_BOUNDS.lock().ok().and_then(|guard| *guard) {
        Some(bounds) => bounds,
        None => {
            let Ok(pos) = win.outer_position() else {
                return;
            };
            let Ok(size) = win.outer_size() else {
                return;
            };
            let bounds = WindowBounds {
                x: pos.x,
                y: pos.y,
                width: size.width.max(1),
                height: size.height.max(1),
            };
            set_window_bounds(bounds.x, bounds.y, bounds.width, bounds.height);
            bounds
        }
    };

    let rel_x = (screen_x - bounds.x) as f64 / bounds.width as f64;
    let rel_y = (screen_y - bounds.y) as f64 / bounds.height as f64;
    let inside_window = (0.0..=1.0).contains(&rel_x) && (0.0..=1.0).contains(&rel_y);
    let alt_override = input::is_alt_down();

    let next = CursorInfo {
        rel_x,
        rel_y,
        inside_window,
        alt_override,
    };

    let mut guard = LAST_CURSOR.lock().unwrap();
    let changed = match &*guard {
        Some(prev) => {
            (prev.rel_x - next.rel_x).abs() > f64::EPSILON
                || (prev.rel_y - next.rel_y).abs() > f64::EPSILON
                || prev.alt_override != next.alt_override
                || prev.inside_window != next.inside_window
        }
        None => true,
    };
    if !changed {
        return;
    }
    *guard = Some(next.clone());
    drop(guard);

    let _ = win.emit("cursor-info", next);
}
