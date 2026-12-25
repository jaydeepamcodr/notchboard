use std::sync::atomic::Ordering;
use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager};

use crate::platform;
use crate::state::AppState;

/// Measure the screen, move the window onto the notch and tell the UI. Must run on the main thread.
pub fn place(app: &AppHandle) {
    let state = app.state::<AppState>();
    let s = state.settings();
    let mode = if s.notch.display == "all" && !state.is_pro() { "builtin" } else { s.notch.display.as_str() };
    let mouse = (mode == "all").then(platform::mouse_location);
    let Some(g) = platform::compute_geometry(mode, mouse) else { return };
    if state.geometry.read().unwrap().as_ref() == Some(&g) {
        return;
    }
    if state.shelf.is_open() {
        crate::shelf::close(app, false);
    }
    if let Some(w) = app.get_webview_window("notch") {
        let _ = w.set_size(LogicalSize::new(g.window_w, g.window_h));
        let _ = w.set_position(LogicalPosition::new(g.window_x, g.window_y));
    }
    *state.geometry.write().unwrap() = Some(g.clone());
    let _ = app.emit("geometry:changed", &g);
}

/// Re-measure every second (monitor changes, "all displays" mode) and hide over fullscreen apps.
pub fn watch(app: AppHandle) {
    thread::Builder::new()
        .name("geometry-watch".into())
        .spawn(move || loop {
            thread::sleep(Duration::from_secs(1));
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || {
                crate::lock::watch(&handle);
                place(&handle);
                check_fullscreen(&handle);
            });
        })
        .expect("spawn geometry watcher");
}

/// Hides over full-screen apps, except while a reminder is waiting.
pub fn check_fullscreen(app: &AppHandle) {
    let state = app.state::<AppState>();
    let s = state.settings();
    let geo = state.geometry.read().unwrap().clone();
    let hide = s.notch.enabled
        && s.notch.hide_in_fullscreen
        && !state.shelf.is_open()
        && !state.reminder_showing()
        && geo.as_ref().is_some_and(platform::frontmost_is_fullscreen);
    if state.hidden_fullscreen.swap(hide, Ordering::Relaxed) == hide {
        return;
    }
    if let Some(w) = app.get_webview_window("notch") {
        let _ = if hide || !s.notch.enabled { w.hide() } else { w.show() };
    }
    let _ = app.emit("fullscreen:changed", hide);
}
