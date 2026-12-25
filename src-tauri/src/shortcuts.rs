use std::collections::HashMap;

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};

use crate::shelf::{self, Via};
use crate::state::AppState;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    ToggleShelf,
    Capture,
    Pause,
    PasteLast,
    PasteNext,
    Hide,
}

/// (Re)register every global shortcut from the settings.
pub fn register_all(app: &AppHandle) {
    let state = app.state::<AppState>();
    let s = state.settings();
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    let mut map = HashMap::new();
    let mut errors = Vec::new();
    let mut add = |accel: &str, action: Action| {
        if accel.trim().is_empty() {
            return;
        }
        match accel.parse::<Shortcut>() {
            Ok(sc) => match gs.register(sc) {
                Ok(()) => {
                    map.insert(sc.id(), action);
                }
                Err(e) => errors.push(format!("{accel}: {e}")),
            },
            Err(e) => errors.push(format!("{accel}: {e}")),
        }
    };
    add(&s.shortcuts.toggle_shelf, Action::ToggleShelf);
    if s.capture.enabled && s.capture.hotkey_enabled {
        add(&s.shortcuts.capture, Action::Capture);
    }
    add(&s.shortcuts.pause, Action::Pause);
    add(&s.shortcuts.paste_last, Action::PasteLast);
    add(&s.shortcuts.hide, Action::Hide);
    if state.queue.lock().unwrap().is_active() {
        add(&s.shortcuts.paste_next, Action::PasteNext);
    }

    *state.shortcuts.lock().unwrap() = map;
    if !errors.is_empty() {
        log::warn!("shortcut errors: {errors:?}");
    }
    *state.shortcut_errors.lock().unwrap() = errors.clone();
    let _ = app.emit("shortcuts:errors", errors);
}

pub fn handle(app: &AppHandle, shortcut: &Shortcut, event: ShortcutEvent) {
    if event.state != ShortcutState::Pressed {
        return;
    }
    let action = app.state::<AppState>().shortcuts.lock().unwrap().get(&shortcut.id()).copied();
    match action {
        Some(Action::ToggleShelf) => shelf::toggle(app, Via::Hotkey),
        Some(Action::Capture) => shelf::open(app, Via::Capture),
        Some(Action::Pause) => crate::tray::toggle_pause(app),
        Some(Action::PasteLast) => crate::commands::paste_last(app),
        Some(Action::PasteNext) => crate::queue::paste_next(app),
        Some(Action::Hide) => crate::lock::hide_everything(app),
        None => {}
    }
}
