use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Layout {
    #[serde(rename = "65")]
    Compact65,
    #[serde(rename = "108")]
    Full108,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Orientation {
    Cat,
    Viewer,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RenderMode {
    #[serde(rename = "2d")]
    Mode2d,
    #[serde(rename = "3d")]
    Mode3d,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub cat_breed: String,
    pub scale: f64,
    pub keyboard_layout: Layout,
    pub keyboard_orientation: Orientation,
    pub render_mode: RenderMode,
    pub show_key_bubbles: bool,
    pub sound_enabled: bool,
    pub meow_enabled: bool,
    pub key_sound_enabled: bool,
    pub memory_meter_enabled: bool,
    pub memory_threshold: u8,
    pub always_on_top: bool,
    pub click_through_locked: bool,
    pub privacy_password_guard: bool,
    pub autostart: bool,
    pub paused: bool,
    pub obs_enabled: bool,
    pub obs_hide_pet: bool,
    pub mcp_enabled: bool,
    pub display_id: Option<i64>,
    pub x: Option<f64>,
    pub y: Option<f64>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            cat_breed: "black".to_string(),
            scale: 1.0,
            keyboard_layout: Layout::Compact65,
            keyboard_orientation: Orientation::Cat,
            render_mode: RenderMode::Mode2d,
            show_key_bubbles: true,
            sound_enabled: true,
            meow_enabled: true,
            key_sound_enabled: true,
            memory_meter_enabled: true,
            memory_threshold: 80,
            always_on_top: true,
            click_through_locked: false,
            privacy_password_guard: true,
            autostart: false,
            paused: false,
            obs_enabled: false,
            obs_hide_pet: false,
            mcp_enabled: false,
            display_id: None,
            x: None,
            y: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Cat {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub emoji: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub builtin: Option<bool>,
    pub fur_color: String,
    pub eye_color_top: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub eye_color_bottom: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pattern: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub accent_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ear_inner_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outline_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub leg_line_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pupil_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub eye_catchlight: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub belly_bib_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub forehead_bridge_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub paw_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub nose_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mouth_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stripe_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tail_tip_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub blush_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub whisker_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fur_secondary_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mask_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub calico_patch_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tail_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tail_stripes: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub eye_rim_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub squint_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ear_outer_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ear_tip_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tail_fluffy: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MouseButton {
    Left,
    Middle,
    Right,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum InputEvent {
    KeyDown { vk: u32, scan: u32, repeat: bool },
    KeyUp { vk: u32, scan: u32 },
    MouseDown { button: MouseButton, x: i32, y: i32 },
    MouseUp { button: MouseButton, x: i32, y: i32 },
    MouseWheel { delta: i32 },
    MouseMove { x: i32, y: i32, nx: f64, ny: f64 },
    PrivacyTyping,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CursorInfo {
    pub rel_x: f64,
    pub rel_y: f64,
    pub inside_window: bool,
    pub alt_override: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InitialPayload {
    pub settings: Settings,
    pub cats: Vec<Cat>,
    pub privacy: bool,
    pub autostart_supported: bool,
}
