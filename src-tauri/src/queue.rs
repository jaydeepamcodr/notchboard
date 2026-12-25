//! "Paste in order": a line of items that one shortcut pastes one after the other.
use std::collections::VecDeque;
use std::thread;

use notchboard_core::confirm;
use notchboard_core::types::ConfirmKind;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::state::AppState;
use crate::{commands, ingest, lock, platform, shortcuts};

#[derive(Default)]
pub struct Queue {
    collecting: bool,
    ids: VecDeque<String>,
    total: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueView {
    /// New copies are added until the first paste.
    collecting: bool,
    left: usize,
    total: usize,
    next: Option<String>,
}

impl Queue {
    pub fn is_active(&self) -> bool {
        self.collecting || !self.ids.is_empty()
    }
}

pub fn view(app: &AppHandle) -> QueueView {
    let state = app.state::<AppState>();
    let (collecting, left, total, first) = {
        let q = state.queue.lock().unwrap();
        (q.collecting, q.ids.len(), q.total, q.ids.front().cloned())
    };
    let next = first.filter(|_| !lock::is_locked(&state)).and_then(|id| state.store().get(&id).ok().flatten()).map(|i| if i.sensitive { "••••••".into() } else { i.preview });
    QueueView { collecting, left, total, next }
}

fn replace(app: &AppHandle, q: Queue) {
    *app.state::<AppState>().queue.lock().unwrap() = q;
    changed(app);
}

/// The paste shortcut is only taken from other apps while there is something to paste.
fn changed(app: &AppHandle) {
    let handle = app.clone();
    thread::spawn(move || shortcuts::register_all(&handle));
    let _ = app.emit("queue:changed", view(app));
}

pub fn start(app: &AppHandle) {
    replace(app, Queue { collecting: true, ..Default::default() });
}

pub fn set(app: &AppHandle, ids: Vec<String>) {
    replace(app, Queue { collecting: false, total: ids.len(), ids: ids.into() });
}

pub fn clear(app: &AppHandle) {
    replace(app, Queue::default());
}

/// A new copy arrived. Returns how many are waiting when it was added.
pub fn collect(app: &AppHandle, id: &str) -> Option<usize> {
    let state = app.state::<AppState>();
    let n = {
        let mut q = state.queue.lock().unwrap();
        if !q.collecting {
            return None;
        }
        q.ids.push_back(id.to_string());
        q.total += 1;
        q.ids.len()
    };
    let _ = app.emit("queue:changed", view(app));
    Some(n)
}

pub fn paste_next(app: &AppHandle) {
    if !platform::can_post_events() {
        return commands::ask_to_paste(app);
    }
    let state = app.state::<AppState>();
    let first = state.queue.lock().unwrap().ids.front().cloned();
    let first = first.and_then(|id| state.store().get(&id).ok().flatten());
    if lock::is_locked(&state) || first.is_some_and(|i| lock::hides(&state, &i)) {
        return ingest::warn(app, "Notchboard is locked", Some("Open it to unlock".into()));
    }
    let pasted = loop {
        let next = state.queue.lock().unwrap().ids.pop_front();
        let Some(id) = next else { break false };
        // Items that were deleted in the meantime are skipped.
        if commands::paste(app, &id, false, false).is_ok() {
            break true;
        }
    };
    let (n, total, left) = {
        let mut q = state.queue.lock().unwrap();
        if pasted || q.total > 0 {
            q.collecting = false;
        }
        (q.total - q.ids.len(), q.total, q.ids.len())
    };
    let s = state.settings();
    if !pasted && total == 0 {
        ingest::warn(app, "Nothing to paste yet", Some("Copy a few things first".into()));
    } else if s.confirm.enabled {
        let detail = view(app).next.map_or("That was the last one".to_string(), |t| format!("Next: {t}"));
        ingest::emit_confirm(app, &s, confirm::simple(ConfirmKind::Text, &format!("Pasted {n} of {total}"), Some(detail)));
    }
    if left == 0 && total > 0 {
        clear(app);
    } else {
        let _ = app.emit("queue:changed", view(app));
    }
}
