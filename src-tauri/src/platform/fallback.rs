//! Stand-ins so the app compiles and the UI can be developed on non-macOS machines.
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use notchboard_core::types::{Geometry, RawClip};
use tauri::{AppHandle, WebviewWindow};

use crate::ingest::{Captured, ClipWrite};

pub fn setup_notch_window(_window: &WebviewWindow) {}

pub fn compute_geometry(_mode: &str, _mouse: Option<(f64, f64)>) -> Option<Geometry> {
    Some(Geometry::for_screen(0.0, 0.0, 1440.0, 900.0, None, 1.0))
}

pub fn mouse_location() -> (f64, f64) {
    (-1000.0, -1000.0)
}

pub fn drag_state() -> (bool, isize) {
    (false, 0)
}

pub fn change_count() -> isize {
    0
}

pub fn clear_clipboard() -> isize {
    0
}

pub fn authenticate(_reason: &str) -> Result<(), String> {
    Ok(())
}

pub fn screen_locked() -> bool {
    false
}

pub fn has_password() -> bool {
    true
}

pub fn idle_seconds() -> f64 {
    0.0
}

pub type Snapshot = Vec<Vec<(String, Vec<u8>)>>;

pub fn snapshot_clipboard() -> Option<Snapshot> {
    None
}

pub fn restore_clipboard(_snapshot: &Snapshot) -> isize {
    0
}

pub fn read_drag(paths: Vec<String>, _rich: bool) -> Captured {
    Captured { raw: RawClip { files: paths, ..Default::default() }, image_bytes: None, rtf: None, html: None }
}

pub fn recognize_text(_image: &[u8]) -> Result<String, String> {
    Err("Reading text from images is only available on macOS".into())
}

pub fn wait_for_modifiers() {}

pub fn start_clipboard_monitor(_app: AppHandle) {
    log::warn!("clipboard monitoring is only implemented on macOS");
}

pub fn write_clipboard(_w: &ClipWrite) -> isize {
    0
}

pub fn schedule_clear(_app: AppHandle, _cc: isize, _secs: u32) {}

pub fn clipboard_access() -> &'static str {
    "granted"
}

pub fn frontmost_pid() -> Option<i32> {
    None
}

pub fn app_of(_pid: i32) -> Option<(String, String)> {
    None
}

pub fn is_self_active() -> bool {
    true
}

pub fn activate_self(_app: &AppHandle) {}

pub fn activate_pid(_pid: i32) -> bool {
    false
}

pub fn file_thumbnail(_path: &str, _size: f64) -> Option<(Vec<u8>, bool)> {
    None
}

pub fn added_at(_path: &Path) -> Option<i64> {
    None
}

pub fn is_screenshot(_path: &Path) -> bool {
    false
}

pub fn screenshot_dir() -> Option<PathBuf> {
    None
}

pub fn app_icon(_bundle: &str) -> Option<Vec<u8>> {
    None
}

pub fn running_apps() -> Vec<(String, String)> {
    vec![]
}

pub fn frontmost_is_fullscreen(_g: &Geometry) -> bool {
    false
}

pub fn can_post_events() -> bool {
    false
}

pub fn request_post_events() -> bool {
    false
}

pub fn post_cmd_v() {}

pub fn feedback(_app: &AppHandle, _haptic: bool, _sound: Option<&'static str>) {}

static SECRETS: Mutex<Option<HashMap<String, Vec<u8>>>> = Mutex::new(None);

pub fn secret_get(account: &str) -> Result<Option<Vec<u8>>, String> {
    Ok(SECRETS.lock().unwrap().as_ref().and_then(|m| m.get(account).cloned()))
}

pub fn secret_set(account: &str, value: &[u8]) -> Result<(), String> {
    SECRETS.lock().unwrap().get_or_insert_with(HashMap::new).insert(account.into(), value.to_vec());
    Ok(())
}

pub fn secret_delete(account: &str) {
    if let Some(m) = SECRETS.lock().unwrap().as_mut() {
        m.remove(account);
    }
}
