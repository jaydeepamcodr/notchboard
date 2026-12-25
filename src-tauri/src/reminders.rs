//! Task reminders: one at a time drops down from the notch and stays until it is handled.
use std::thread;
use std::time::Duration;

use notchboard_core::{now_ms, text};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::lock;
use crate::platform;
use crate::state::AppState;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Reminder {
    pub id: String,
    pub text: String,
    pub at: i64,
}

pub fn watch(app: AppHandle) {
    thread::Builder::new()
        .name("reminders".into())
        .spawn(move || loop {
            check(&app);
            thread::sleep(Duration::from_secs(1));
        })
        .expect("spawn reminder watcher");
}

/// Show the reminder that is due, or take it away once it was handled somewhere else.
pub fn check(app: &AppHandle) {
    let state = app.state::<AppState>();
    let s = state.settings();
    let on = !s.state.hidden && s.notch.enabled && s.capture.enabled && s.capture.reminders;
    let due = if on { state.store().due_reminder(now_ms()).ok().flatten() } else { None };
    let due = due.map(|i| Reminder { text: if lock::hides(&state, &i) { "You have a reminder".into() } else { text::preview(&i.snippet, 120) }, at: i.remind_at.unwrap_or_default(), id: i.id });
    let fresh = {
        let mut current = state.reminder.lock().unwrap();
        if *current == due {
            return;
        }
        let fresh = due.is_some() && current.as_ref().map(|r| (&r.id, r.at)) != due.as_ref().map(|r| (&r.id, r.at));
        *current = due.clone();
        fresh
    };
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || crate::notch::check_fullscreen(&handle));
    let _ = app.emit("reminder:changed", &due);
    if fresh {
        platform::feedback(app, s.general.haptics, s.capture.reminder_sound.then_some("Glass"));
    }
}
