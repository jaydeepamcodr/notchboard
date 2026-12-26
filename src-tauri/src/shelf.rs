//! Opening and closing the shelf: hover detection, hotkeys, focus hand-back.
use std::sync::atomic::{AtomicBool, AtomicI32, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use notchboard_core::now_ms;
use notchboard_core::places;
use notchboard_core::settings::Settings;
use notchboard_core::store::ListQuery;
use serde::Serialize;
use tauri::{AppHandle, DragDropEvent, Emitter, Manager};

use crate::ingest::Captured;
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
    Drop,
    Permission,
}

impl Via {
    fn wants_focus(self) -> bool {
        !matches!(self, Via::Hover | Via::Drop)
    }
}

#[derive(Default)]
pub struct ShelfState {
    open: AtomicBool,
    /// UI says: typing, dragging or a menu is open — don't auto-close.
    interactive: AtomicBool,
    /// Auto-close on mouse leave is armed once the pointer has been inside the shelf.
    armed: AtomicBool,
    /// The drag in progress started from one of our own cards.
    own_drag: AtomicBool,
    /// The user asked the shelf to stay open until they close it.
    kept: AtomicBool,
    prev_pid: AtomicI32,
    /// The shelf was opened from one of our own windows, which gets the focus back instead.
    prev_window: Mutex<Option<&'static str>>,
    copied_at: Mutex<Option<Instant>>,
    /// The drag in progress carries files.
    drag_files: AtomicBool,
    /// Dropped, and waiting for the UI to say on which pocket.
    dropped: Mutex<Option<Captured>>,
    confirm_until: Mutex<Option<Instant>>,
}

impl ShelfState {
    pub fn is_open(&self) -> bool {
        self.open.load(Ordering::Relaxed)
    }

    pub fn set_interactive(&self, v: bool) {
        self.interactive.store(v, Ordering::Relaxed);
    }

    pub fn set_kept(&self, v: bool) {
        self.kept.store(v, Ordering::Relaxed);
    }

    pub fn own_drag_started(&self) {
        self.own_drag.store(true, Ordering::Relaxed);
    }

    /// Don't close until the pointer has been inside again.
    pub fn disarm(&self) {
        self.armed.store(false, Ordering::Relaxed);
    }

    pub fn copied(&self) {
        *self.copied_at.lock().unwrap() = Some(Instant::now());
    }

    pub fn take_dropped(&self) -> Option<Captured> {
        self.dropped.lock().unwrap().take()
    }

    pub fn confirm_shown(&self, ms: u64) {
        *self.confirm_until.lock().unwrap() = Some(Instant::now() + Duration::from_millis(ms));
    }

    fn opened_from(&self, pid: i32, window: Option<&'static str>) {
        self.prev_pid.store(pid, Ordering::Relaxed);
        *self.prev_window.lock().unwrap() = window;
    }

    fn confirm_visible(&self) -> bool {
        self.confirm_until.lock().unwrap().is_some_and(|t| Instant::now() < t)
    }
}

#[derive(Serialize, Clone)]
struct OpenPayload {
    via: Via,
    /// Open on this pocket, chosen for the app with this name.
    pocket: Option<String>,
    app: Option<String>,
}

/// Something copied this recently is what the shelf was opened for.
const JUST_COPIED: Duration = Duration::from_secs(20);

/// The pocket to open for the app in front, and the app's name.
fn smart_pocket(state: &AppState, s: &Settings, pid: i32) -> Option<(String, String)> {
    if !s.notch.pockets || !s.notch.smart_pocket || !s.history.enabled {
        return None;
    }
    if state.shelf.copied_at.lock().unwrap().is_some_and(|t| t.elapsed() < JUST_COPIED) {
        return None;
    }
    let (bundle, name) = platform::app_of(pid)?;
    let store = state.store();
    let place = places::pick(&bundle, &store.habits(&bundle).unwrap_or_default(), &s.notch.pocket_list)?;
    let off = (place == "notes" && !s.capture.enabled) || (place == "replies" && !s.history.replies);
    let query = ListQuery { filter: place.clone(), limit: 1, ..Default::default() };
    if off || store.list(&query, now_ms()).ok()?.is_empty() {
        return None;
    }
    Some((place, name))
}

/// Remember what is used in which app, for `smart_pocket`.
pub fn learn(app: &AppHandle, id: &str) {
    let state = app.state::<AppState>();
    let s = state.settings();
    let pid = state.shelf.prev_pid.load(Ordering::Relaxed);
    if !s.notch.smart_pocket || pid <= 0 {
        return;
    }
    let Some((bundle, _)) = platform::app_of(pid) else { return };
    if s.privacy.is_ignored_app(Some(&bundle)) {
        return;
    }
    let store = state.store();
    if let Ok(Some(item)) = store.get(id) {
        let _ = store.add_habit(&bundle, places::place_of(item.kind));
    }
}

pub fn open(app: &AppHandle, via: Via) {
    let state = app.state::<AppState>();
    let s = state.settings();
    let mut smart = None;
    if !s.notch.enabled || state.is_hidden() || (s.state.hidden && matches!(via, Via::Hover | Via::Drop)) {
        return;
    }
    let Some(w) = app.get_webview_window("notch") else { return };
    if !state.shelf.is_open() {
        let own = std::process::id() as i32;
        if let Some(pid) = platform::frontmost_pid().filter(|p| *p != own) {
            state.shelf.opened_from(pid, None);
            if matches!(via, Via::Hover | Via::Hotkey | Via::Click | Via::Tray) && !crate::lock::is_locked(&state) {
                // With the keyboard the first key pastes or searches; Notes and Replies start with a form to write in.
                smart = smart_pocket(&state, &s, pid).filter(|(p, _)| via != Via::Hotkey || !matches!(p.as_str(), "notes" | "replies"));
            }
        } else {
            let window = ["onboarding", "settings"].into_iter().find(|l| app.get_webview_window(l).is_some_and(|w| w.is_focused().unwrap_or(false)));
            if window.is_some() {
                state.shelf.opened_from(0, window);
            }
        }
        state.shelf.open.store(true, Ordering::Relaxed);
        crate::lock::shelf_opened(&state);
        state.shelf.armed.store(matches!(via, Via::Hover | Via::Drop), Ordering::Relaxed);
        let _ = w.set_ignore_cursor_events(false);
    }
    if via.wants_focus() {
        platform::activate_self(app);
        let _ = w.set_focus();
    }
    let (pocket, name) = smart.unzip();
    let _ = app.emit("shelf:open", OpenPayload { via, pocket, app: name });
}

/// `restore_focus`: give focus back to the app that was frontmost before the shelf opened.
pub fn close(app: &AppHandle, restore_focus: bool) {
    let state = app.state::<AppState>();
    if !state.shelf.open.swap(false, Ordering::Relaxed) {
        return;
    }
    state.shelf.interactive.store(false, Ordering::Relaxed);
    state.shelf.kept.store(false, Ordering::Relaxed);
    if let Some(w) = app.get_webview_window("notch") {
        let _ = w.set_ignore_cursor_events(true);
    }
    let _ = app.emit("shelf:close", ());
    if restore_focus {
        hand_back_focus(app);
    }
    crate::lock::shelf_closed(app);
}

/// The system's Touch ID window took the keyboard: get it back.
pub fn take_focus(app: &AppHandle) {
    if let (true, Some(w)) = (app.state::<AppState>().shelf.is_open(), app.get_webview_window("notch")) {
        platform::activate_self(app);
        let _ = w.set_focus();
    }
}

/// A card was used: close, unless the shelf should stay open.
pub fn finish(app: &AppHandle, restore_focus: bool) {
    let state = app.state::<AppState>();
    if !state.shelf.kept.load(Ordering::Relaxed) {
        close(app, restore_focus);
    } else if restore_focus {
        hand_back_focus(app);
    }
}

/// Clicking the notch may have made us the active app: return to the one before.
pub fn hand_back_focus(app: &AppHandle) {
    let state = app.state::<AppState>();
    if platform::is_self_active() {
        let window = *state.shelf.prev_window.lock().unwrap();
        if let Some(w) = window.and_then(|l| app.get_webview_window(l)) {
            let _ = w.set_focus();
            return;
        }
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
    if state.lock.is_asking() {
        return;
    }
    if state.shelf.is_open() && !state.shelf.interactive.load(Ordering::Relaxed) && !state.shelf.kept.load(Ordering::Relaxed) {
        close(app, false);
    }
}

/// Where one of our own cards is held over the shelf, in window points.
#[derive(Serialize, Clone)]
struct CardAt {
    x: f64,
    y: f64,
}

/// Where something from another app is held over the shelf.
#[derive(Serialize, Clone)]
struct DropAt {
    x: f64,
    y: f64,
    files: bool,
}

/// How long the UI has to say which pocket something was dropped on.
const DROP_WAIT: Duration = Duration::from_secs(1);

/// Something is being dragged over, or was dropped on, the open shelf.
pub fn on_drag(app: &AppHandle, event: &DragDropEvent) {
    let state = app.state::<AppState>();
    let s = state.settings();
    if state.shelf.own_drag.load(Ordering::Relaxed) {
        // macOS reports points here, although the type says physical pixels.
        let _ = match event {
            DragDropEvent::Enter { position: p, .. } | DragDropEvent::Over { position: p } => app.emit("card:over", Some(CardAt { x: p.x, y: p.y })),
            DragDropEvent::Drop { position: p, .. } => app.emit("card:drop", CardAt { x: p.x, y: p.y }),
            _ => app.emit("card:over", None::<CardAt>),
        };
        return;
    }
    if !s.notch.drop_in {
        return;
    }
    match event {
        DragDropEvent::Enter { paths, position: p } => {
            state.shelf.drag_files.store(!paths.is_empty(), Ordering::Relaxed);
            let _ = app.emit("drop:over", Some(DropAt { x: p.x, y: p.y, files: !paths.is_empty() }));
        }
        DragDropEvent::Over { position: p } => {
            let files = state.shelf.drag_files.load(Ordering::Relaxed);
            let _ = app.emit("drop:over", Some(DropAt { x: p.x, y: p.y, files }));
        }
        DragDropEvent::Leave => {
            let _ = app.emit("drop:over", None::<DropAt>);
        }
        DragDropEvent::Drop { paths, position: p } => {
            let files = !paths.is_empty();
            let paths = paths.iter().map(|p| p.to_string_lossy().into_owned()).collect();
            let cap = platform::read_drag(paths, s.history.save_rich_text);
            *state.shelf.dropped.lock().unwrap() = Some(cap);
            let _ = app.emit("drop:land", DropAt { x: p.x, y: p.y, files });
            let app = app.clone();
            thread::spawn(move || {
                thread::sleep(DROP_WAIT);
                if let Some(cap) = app.state::<AppState>().shelf.take_dropped() {
                    crate::ingest::dropped(&app, cap, None);
                }
            });
        }
        _ => {}
    }
}

/// Poll the mouse: open on hover over the notch, close after leaving the shelf.
pub fn watch_hover(app: AppHandle) {
    thread::Builder::new()
        .name("hover-watch".into())
        .spawn(move || {
            let mut inside_since: Option<Instant> = None;
            let mut outside_since: Option<Instant> = None;
            let mut released_at: Option<Instant> = None;
            let mut idle_drags = platform::drag_state().1;
            let mut over_reminder = false;
            loop {
                let state = app.state::<AppState>();
                let geo = state.geometry.read().unwrap().clone();
                let s = state.settings();
                let mut interval = Duration::from_millis(200);
                if let Some(g) = geo.filter(|_| s.notch.enabled && !state.is_hidden()) {
                    let (mx, my) = platform::mouse_location();
                    let (pressed, drags) = platform::drag_state();
                    if pressed {
                        released_at = None;
                    } else {
                        idle_drags = drags;
                        // The drop itself is reported a moment after the button goes up.
                        if released_at.get_or_insert_with(Instant::now).elapsed() > Duration::from_secs(1) {
                            state.shelf.own_drag.store(false, Ordering::Relaxed);
                        }
                    }
                    let dragging = pressed && drags != idle_drags;
                    // The window lets clicks through except on the reminder itself.
                    let on_reminder = !state.shelf.is_open() && state.reminder_showing() && g.reminder_rect().contains(mx, my);
                    if on_reminder != over_reminder {
                        over_reminder = on_reminder;
                        if on_reminder {
                            let own = std::process::id() as i32;
                            let pid = platform::frontmost_pid().filter(|p| *p != own).unwrap_or(0);
                            state.shelf.opened_from(pid, None);
                        }
                        if !state.shelf.is_open() {
                            if let Some(w) = app.get_webview_window("notch") {
                                let _ = w.set_ignore_cursor_events(!on_reminder);
                            }
                        }
                    }
                    if my - g.screen_y < 120.0 {
                        interval = Duration::from_millis(50);
                    }
                    if state.shelf.is_open() {
                        interval = Duration::from_millis(50);
                        inside_since = None;
                        let kept = state.shelf.kept.load(Ordering::Relaxed);
                        if kept {
                            // Other apps can be used meanwhile; paste into the latest one.
                            let own = std::process::id() as i32;
                            if let Some(pid) = platform::frontmost_pid().filter(|p| *p != own) {
                                state.shelf.opened_from(pid, None);
                            }
                            outside_since = None;
                        }
                        if g.shelf_rect().contains(mx, my) {
                            state.shelf.armed.store(true, Ordering::Relaxed);
                            outside_since = None;
                        } else if state.shelf.armed.load(Ordering::Relaxed)
                            && !state.shelf.interactive.load(Ordering::Relaxed)
                            && !state.lock.is_asking()
                            && !kept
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
                        if dragging && s.notch.drop_in && s.history.enabled && g.drop_zone().contains(mx, my) {
                            let a = app.clone();
                            let _ = app.run_on_main_thread(move || open(&a, Via::Drop));
                        }
                        let in_zone = s.notch.open_on_hover
                            && !pressed
                            && !state.reminder_showing()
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
