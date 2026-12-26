//! The lock (Touch ID or the Mac password), and hiding everything at once.
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};

use notchboard_core::confirm;
use notchboard_core::now_ms;
use notchboard_core::settings::Settings;
use notchboard_core::store::Item;
use notchboard_core::types::ConfirmKind;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::state::AppState;
use crate::{ingest, platform, queue, shelf, tray};

#[derive(Default)]
pub struct Lock {
    /// Unlocked until this time (ms). While the shelf is open it has no end.
    until: AtomicI64,
    /// When the open shelf was last used (ms).
    used_at: AtomicI64,
    /// macOS is asking for the fingerprint or password.
    asking: AtomicBool,
}

impl Lock {
    pub fn is_asking(&self) -> bool {
        self.asking.load(Ordering::Relaxed)
    }
}

/// An open shelf that nobody uses locks after this many minutes, or later when "Lock again" is longer.
const IDLE_MIN: u32 = 3;

#[derive(Debug, Clone, Copy, PartialEq, PartialOrd)]
enum Reach {
    Nothing,
    Private,
    Everything,
}

fn reach(s: &Settings) -> Reach {
    match s.privacy.lock.as_str() {
        _ if s.state.hidden => Reach::Everything,
        "all" => Reach::Everything,
        "private" => Reach::Private,
        _ => Reach::Nothing,
    }
}

fn is_unlocked(state: &AppState) -> bool {
    now_ms() < state.lock.until.load(Ordering::Relaxed)
}

/// Nothing may be shown.
pub fn is_locked(state: &AppState) -> bool {
    reach(&state.settings()) == Reach::Everything && !is_unlocked(state)
}

/// This card may not be shown.
pub fn hides(state: &AppState, item: &Item) -> bool {
    let reach = reach(&state.settings());
    let covered = reach == Reach::Everything || (item.sensitive && reach == Reach::Private) || item.is_kept_private();
    covered && !is_unlocked(state)
}

/// The UI knows this error and asks to unlock.
pub fn check(state: &AppState) -> Result<(), String> {
    if is_locked(state) { Err("locked".into()) } else { Ok(()) }
}

pub fn check_item(state: &AppState, item: &Item) -> Result<(), String> {
    if hides(state, item) { Err("locked".into()) } else { Ok(()) }
}

/// Clearing the history would delete locked cards too.
pub fn check_clear(state: &AppState) -> Result<(), String> {
    let private = !is_unlocked(state) && state.store().keeps_private().unwrap_or(false);
    if private || is_locked(state) { Err("locked".into()) } else { Ok(()) }
}

/// Settings that protect something can only be changed by whoever can unlock.
pub fn check_change(state: &AppState, next: &Settings) -> Result<(), String> {
    let now = state.settings();
    if reach(&now) == Reach::Nothing || is_unlocked(state) {
        return Ok(());
    }
    let privacy = next.privacy != now.privacy || next.shortcuts.hide != now.shortcuts.hide;
    let rest = next.history != now.history || next.capture != now.capture || next.confirm != now.confirm;
    if privacy || (rest && reach(&now) == Reach::Everything) { Err("locked".into()) } else { Ok(()) }
}

#[derive(Serialize, Clone)]
pub struct LockView {
    /// The whole shelf is locked.
    all: bool,
    /// Private cards are locked.
    private: bool,
    /// This Mac has a password. Without one there is nothing to unlock with.
    password: bool,
}

pub fn view(state: &AppState) -> LockView {
    LockView { all: is_locked(state), private: !is_unlocked(state), password: platform::has_password() }
}

pub fn changed(app: &AppHandle) {
    let _ = app.emit("lock:changed", view(&app.state::<AppState>()));
    let _ = app.emit("items:changed", ());
    let _ = app.emit("queue:changed", queue::view(app));
    tray::refresh(app);
}

pub fn shelf_opened(state: &AppState) {
    if is_unlocked(state) {
        state.lock.until.store(i64::MAX, Ordering::Relaxed);
        state.lock.used_at.store(now_ms(), Ordering::Relaxed);
    }
}

/// The shelf is open and somebody is typing in it or moving over it.
fn in_use(app: &AppHandle, state: &AppState) -> bool {
    if platform::idle_seconds() > 1.5 {
        return false;
    }
    let (x, y) = platform::mouse_location();
    let over = state.geometry.read().unwrap().as_ref().is_some_and(|g| g.shelf_rect().contains(x, y));
    over || app.get_webview_window("notch").is_some_and(|w| w.is_focused().unwrap_or(false))
}

pub fn shelf_closed(app: &AppHandle) {
    let state = app.state::<AppState>();
    if !is_unlocked(&state) {
        return;
    }
    let after = state.settings().privacy.lock_after_min as i64 * 60_000;
    state.lock.until.store(now_ms() + after, Ordering::Relaxed);
    if after == 0 {
        lock(app);
    }
}

pub fn lock(app: &AppHandle) {
    app.state::<AppState>().lock.until.store(0, Ordering::Relaxed);
    changed(app);
}

/// Called every second: lock when the time is over, nobody uses the open shelf, or the Mac itself was locked.
pub fn watch(app: &AppHandle) {
    let state = app.state::<AppState>();
    let until = state.lock.until.load(Ordering::Relaxed);
    if until == 0 {
        return;
    }
    let screen = platform::screen_locked();
    if screen || until <= now_ms() {
        if screen && reach(&state.settings()) != Reach::Nothing {
            shelf::close(app, false);
        }
        return lock(app);
    }
    if until == i64::MAX {
        let now = now_ms();
        let limit = state.settings().privacy.lock_after_min.max(IDLE_MIN) as i64 * 60_000;
        if in_use(app, &state) {
            state.lock.used_at.store(now, Ordering::Relaxed);
        } else if now - state.lock.used_at.load(Ordering::Relaxed) >= limit {
            lock(app);
        }
    }
}

/// Ask for Touch ID or the Mac password. Waits for the answer: not for the main thread.
pub fn unlock(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    if is_unlocked(&state) {
        return Ok(());
    }
    if state.lock.asking.swap(true, Ordering::Relaxed) {
        return Err("cancelled".into());
    }
    let answer = platform::authenticate("show what you copied");
    if answer.is_ok() {
        // The pointer is still on the system's window, which must not close the shelf.
        state.shelf.disarm();
        let after = state.settings().privacy.lock_after_min.max(1) as i64 * 60_000;
        let until = if state.shelf.is_open() { i64::MAX } else { now_ms() + after };
        state.lock.used_at.store(now_ms(), Ordering::Relaxed);
        state.lock.until.store(until, Ordering::Relaxed);
    }
    state.lock.asking.store(false, Ordering::Relaxed);
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || shelf::take_focus(&handle));
    if let Err(e) = answer {
        if e == "refused" {
            let _ = state.store().tally("refused", now_ms());
        }
        return Err(if e == "refused" || e == "interrupted" { "cancelled".into() } else { e });
    }
    let mut s = state.settings();
    if s.state.hidden {
        s.state.hidden = false;
        crate::settings::update(app, s)?;
    }
    changed(app);
    Ok(())
}

/// The panic button: empty the clipboard, close everything and lock. Nothing is deleted from the history.
pub fn hide_everything(app: &AppHandle) {
    let state = app.state::<AppState>();
    state.record_own_write(platform::clear_clipboard());
    queue::clear(app);
    shelf::close(app, true);
    if let Some(w) = app.get_webview_window("settings") {
        let _ = w.close();
    }
    let mut s = state.settings();
    ingest::emit_confirm(app, &s, confirm::simple(ConfirmKind::Cleared, "Everything is hidden", Some("Clipboard cleared".into())));
    s.state.hidden = true;
    s.state.tips_seen.insert("hide".into(), u32::MAX);
    if let Err(e) = crate::settings::update(app, s) {
        log::error!("could not save that everything is hidden: {e}");
    }
    lock(app);
    crate::reminders::check(app);
}
