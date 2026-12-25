// objc2 marks some AppKit calls safe and others unsafe depending on the version; wrap all of them.
#![allow(unused_unsafe)]

mod apps;
mod clipboard;
mod feedback;
mod geometry;
mod input;
mod secrets;
mod window;

pub use apps::{activate_pid, activate_self, app_icon, frontmost_is_fullscreen, frontmost_pid, is_self_active, running_apps};
pub use clipboard::{clipboard_access, schedule_clear, start_clipboard_monitor, write_clipboard};
pub use feedback::feedback;
pub use geometry::{compute_geometry, mouse_location};
pub use input::{can_post_events, post_cmd_v, request_post_events};
pub use secrets::{secret_delete, secret_get, secret_set};
pub use window::setup_notch_window;
