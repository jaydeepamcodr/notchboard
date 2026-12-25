//! Opening and closing the shelf: hover detection, hotkeys, focus hand-back.
use std::sync::atomic::{AtomicBool, AtomicI32, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::platform;
use crate::state::AppState;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Via {
    Hover,
    Hotkey,
    Capture,
    Tray,
    Click,
}

impl Via {
    fn wants_focus(self) -> bool {
        !matches!(self, Via::Hover)
    }
}

#[derive(Default)]
pub struct ShelfState {
    open: AtomicBool,
    /// UI says: typing, dragging or a menu is open — don't auto-close.
    interactive: AtomicBool,
    /// Auto-close on mouse leave is armed once the pointer has been inside the shelf.
    armed: AtomicBool,
    prev_pid: AtomicI32,
    confirm_until: Mutex<Option<Instant>>,
}

impl ShelfState {
    pub fn is_open(&self) -> bool {
        self.open.load(Ordering::Relaxed)
    }

    pub fn set_interactive(&self, v: bool) {
        self.interactive.store(v, Ordering::Relaxed);
    }

    pub fn confirm_shown(&self, ms: u64) {
        *self.confirm_until.lock().unwrap() = Some(Instant::now() + Duration::from_millis(ms));
    }

    fn confirm_visible(&self) -> bool {
        self.confirm_until.lock().unwrap().is_some_and(|t| Instant::now() < t)
    }
}

#[derive(Serialize, Clone)]
struct OpenPayload {
    via: Via,
}

pub fn open(app: &AppHandle, via: Via) {
    let state = app.state::<AppState>();
    if !state.settings().notch.enabled || state.is_hidden() {
        return;
    }
    let Some(w) = app.get_webview_window("notch") else { return };
    if !state.shelf.is_open() {
        let own = std::process::id() as i32;
        if let Some(pid) = platform::frontmost_pid().filter(|p| *p != own) {
            state.shelf.prev_pid.store(pid, Ordering::Relaxed);
        }
        state.shelf.open.store(true, Ordering::Relaxed);
        state.shelf.armed.store(via == Via::Hover, Ordering::Relaxed);
        let _ = w.set_ignore_cursor_events(false);
    }
    if via.wants_focus() {
        platform::activate_self(app);
        let _ = w.set_focus();
    }
    let _ = app.emit("shelf:open", OpenPayload { via });
}

/// `restore_focus`: give focus back to the app that was frontmost before the shelf opened.
pub fn close(app: &AppHandle, restore_focus: bool) {
    let state = app.state::<AppState>();
    if !state.shelf.open.swap(false, Ordering::Relaxed) {
        return;
    }
    state.shelf.interactive.store(false, Ordering::Relaxed);
    if let Some(w) = app.get_webview_window("notch") {
        let _ = w.set_ignore_cursor_events(true);
    }
    let _ = app.emit("shelf:close", ());
    if restore_focus && platform::is_self_active() {
        let pid = state.shelf.prev_pid.load(Ordering::Relaxed);
        if pid > 0 {
            platform::activate_pid(pid);
        }
    }
}

pub fn toggle(app: &AppHandle, via: Via) {
    if app.state::<AppState>().shelf.is_open() {
        close(app, true);
    } else {
        open(app, via);
    }
}

/// The notch window lost focus (user clicked another app).
pub fn on_blur(app: &AppHandle) {
    let state = app.state::<AppState>();
    if state.shelf.is_open() && !state.shelf.interactive.load(Ordering::Relaxed) {
        close(app, false);
    }
}

/// Poll the mouse: open on hover over the notch, close after leaving the shelf.
pub fn watch_hover(app: AppHandle) {
    thread::Builder::new()
        .name("hover-watch".into())
        .spawn(move || {
            let mut inside_since: Option<Instant> = None;
            let mut outside_since: Option<Instant> = None;
            loop {
                let state = app.state::<AppState>();
                let geo = state.geometry.read().unwrap().clone();
                let s = state.settings();
                let mut interval = Duration::from_millis(200);
                if let Some(g) = geo.filter(|_| s.notch.enabled && !state.is_hidden()) {
                    let (mx, my) = platform::mouse_location();
                    if my - g.screen_y < 120.0 {
                        interval = Duration::from_millis(50);
                    }
                    if state.shelf.is_open() {
                        interval = Duration::from_millis(50);
                        inside_since = None;
                        if g.shelf_rect().contains(mx, my) {
                            state.shelf.armed.store(true, Ordering::Relaxed);
                            outside_since = None;
                        } else if state.shelf.armed.load(Ordering::Relaxed)
                            && !state.shelf.interactive.load(Ordering::Relaxed)
                        {
                            let since = *outside_since.get_or_insert_with(Instant::now);
                            if since.elapsed() >= Duration::from_millis(s.notch.close_delay_ms as u64) {
                                outside_since = None;
                                let a = app.clone();
                                let _ = app.run_on_main_thread(move || close(&a, true));
                            }
                        }
                    } else {
                        outside_since = None;
                        let in_zone = s.notch.open_on_hover
                            && (g.hover_zone().contains(mx, my)
                                || (state.shelf.confirm_visible() && g.confirm_rect().contains(mx, my)));
                        if in_zone {
                            let since = *inside_since.get_or_insert_with(Instant::now);
                            if since.elapsed() >= Duration::from_millis(s.notch.hover_delay_ms as u64) {
                                inside_since = None;
                                let a = app.clone();
                                let _ = app.run_on_main_thread(move || open(&a, Via::Hover));
                            }
                        } else {
                            inside_since = None;
                        }
                    }
                }
                thread::sleep(interval);
            }
        })
        .expect("spawn hover watcher");
}
