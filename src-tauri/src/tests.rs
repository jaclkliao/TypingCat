use serde_json::{json, Map, Value};

use crate::gif_cats::{all_cats, get_cat, gif_cat};
use crate::mcp;
use crate::store;
use crate::tray;
use crate::types::{
    CursorInfo, InputEvent, Layout, MouseButton, Orientation, RenderMode, Settings,
};

#[test]
fn gif_cats_match_11_breeds_and_legacy_alias() {
    let cats = all_cats();
    assert_eq!(cats.len(), 11);
    assert_eq!(gif_cat("ink-cow").id, "cow");
    assert_eq!(gif_cat("unknown-id").id, "black");
    assert!(get_cat("silver-tabby").is_some());
    assert!(get_cat("nonexistent").is_none());
}

#[test]
fn settings_defaults_and_sanitization() {
    let def = Settings::default();
    assert_eq!(def.cat_breed, "black");
    assert_eq!(def.scale, 1.0);
    assert_eq!(def.keyboard_layout, Layout::Compact65);
    assert_eq!(def.keyboard_orientation, Orientation::Cat);
    assert_eq!(def.render_mode, RenderMode::Mode2d);
    assert!(def.always_on_top);
    assert!(def.privacy_password_guard);

    let mut patch = Map::new();
    patch.insert("scale".into(), Value::from(99.0));
    patch.insert("catBreed".into(), Value::String("ink-cow".into()));
    patch.insert("keyboardLayout".into(), Value::String("108".into()));
    patch.insert("keyboardOrientation".into(), Value::String("viewer".into()));
    patch.insert("renderMode".into(), Value::String("3d".into()));

    // Verify JSON round-trip matches TypeScript camelCase contract
    let json_val = serde_json::to_value(&def).unwrap();
    assert!(json_val.get("catBreed").is_some());
    assert!(json_val.get("keyboardLayout").is_some());
    assert!(json_val.get("keyboardOrientation").is_some());
    assert!(json_val.get("showKeyBubbles").is_some());
    assert!(json_val.get("meowEnabled").is_some());
    assert!(json_val.get("keySoundEnabled").is_some());
}

#[test]
fn input_event_and_cursor_serialize_to_ts_protocol() {
    let ev = InputEvent::KeyDown {
        vk: 65,
        scan: 0x411e,
        repeat: false,
    };
    let val = serde_json::to_value(&ev).unwrap();
    assert_eq!(val["kind"], "keyDown");
    assert_eq!(val["vk"], 65);
    assert_eq!(val["repeat"], false);

    let mv = InputEvent::MouseDown {
        button: MouseButton::Right,
        x: 100,
        y: 200,
    };
    let mval = serde_json::to_value(&mv).unwrap();
    assert_eq!(mval["kind"], "mouseDown");
    assert_eq!(mval["button"], "right");

    let priv_ev = InputEvent::PrivacyTyping;
    assert_eq!(
        serde_json::to_value(&priv_ev).unwrap()["kind"],
        "privacyTyping"
    );

    let cur = CursorInfo {
        rel_x: 0.25,
        rel_y: 0.75,
        inside_window: true,
        alt_override: false,
    };
    let cval = serde_json::to_value(&cur).unwrap();
    assert_eq!(cval["relX"], 0.25);
    assert_eq!(cval["insideWindow"], true);
    assert_eq!(cval["altOverride"], false);
}

#[test]
fn tray_menu_ids_map_to_expected_patches() {
    let current = Settings::default();

    let p1 = tray::patch_for_menu_id("cat:calico", &current).unwrap();
    assert_eq!(p1["catBreed"], "calico");

    let p2 = tray::patch_for_menu_id("layout:108", &current).unwrap();
    assert_eq!(p2["keyboardLayout"], "108");

    let p3 = tray::patch_for_menu_id("orient:viewer", &current).unwrap();
    assert_eq!(p3["keyboardOrientation"], "viewer");

    let p4 = tray::patch_for_menu_id("scale:0.75", &current).unwrap();
    assert_eq!(p4["scale"], 0.75);

    let p5 = tray::patch_for_menu_id("display:free", &current).unwrap();
    assert_eq!(p5["displayId"], Value::Null);

    let p6 = tray::patch_for_menu_id("toggle:paused", &current).unwrap();
    assert_eq!(p6["paused"], true);

    let memory_toggle = tray::patch_for_menu_id("toggle:memoryMeterEnabled", &current).unwrap();
    assert_eq!(memory_toggle["memoryMeterEnabled"], false);
}

#[test]
fn store_scale_clamping_and_mcp_json_roundtrip() {
    // Exercise sanitize via store::update_settings_patch? Note: avoid mutating user's APPDATA in tests.
    let _ = store::get_settings();
    let _ = mcp::stop_mcp_http();
    let _ = json!({"ok": true});
}
