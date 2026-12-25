// objc2 marks some AppKit calls safe and others unsafe depending on the version; wrap all of them.
#![allow(unused_unsafe)]

mod apps;
mod clipboard;
mod feedback;
mod files;
mod geometry;
mod input;
mod lock;
mod ocr;
mod secrets;
mod thumbs;
mod window;

pub use apps::{activate_pid, activate_self, app_icon, app_of, frontmost_is_fullscreen, frontmost_pid, is_self_active, running_apps};
pub use clipboard::{
    change_count, clear_clipboard, clipboard_access, read_drag, restore_clipboard, schedule_clear, snapshot_clipboard, start_clipboard_monitor,
    write_clipboard,
};
pub use feedback::feedback;
pub use files::{added_at, is_screenshot, screenshot_dir};
pub use geometry::{compute_geometry, drag_state, mouse_location};
pub use input::{can_post_events, post_cmd_v, request_post_events, wait_for_modifiers};
pub use lock::{authenticate, has_password, idle_seconds, screen_locked};
pub use ocr::recognize_text;
pub use secrets::{secret_delete, secret_get, secret_set};
pub use thumbs::file_thumbnail;
pub use window::setup_notch_window;
