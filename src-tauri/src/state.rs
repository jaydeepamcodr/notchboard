use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU32, Ordering};
use std::sync::{Mutex, MutexGuard, RwLock};

use notchboard_core::license::LicenseRecord;
use notchboard_core::settings::Settings;
use notchboard_core::store::{Deleted, Store};
use notchboard_core::types::Geometry;

use crate::lock::Lock;
use crate::queue::Queue;
use crate::reminders::Reminder;
use crate::shelf::ShelfState;
use crate::shortcuts::Action;

pub struct AppState {
    pub settings: RwLock<Settings>,
    pub settings_path: PathBuf,
    pub cache_dir: PathBuf,
    pub geometry: RwLock<Option<Geometry>>,
    /// Clipboard change counts produced by Notchboard itself (writes, clears).
    pub own_writes: Mutex<VecDeque<isize>>,
    pub store: Mutex<Store>,
    /// False when the saved history could not be opened, so copies are only kept until the app quits.
    pub saved: bool,
    pub lock: Lock,
    pub license: RwLock<Option<LicenseRecord>>,
    pub dev_pro: bool,
    pub shelf: ShelfState,
    pub hidden_fullscreen: AtomicBool,
    pub shortcuts: Mutex<HashMap<u32, Action>>,
    pub shortcut_errors: Mutex<Vec<String>>,
    /// The reminder showing in the notch.
    pub reminder: Mutex<Option<Reminder>>,
    pub queue: Mutex<Queue>,
    /// Change count of a private copy, which must never be put back after pasting.
    pub guarded_copy: AtomicIsize,
    /// Just deleted cards, for Undo.
    pub trash: Mutex<Vec<(String, Deleted)>>,
    /// How many times the history was cleared since launch.
    pub clears: AtomicU32,
}

impl AppState {
    pub fn settings(&self) -> Settings {
        self.settings.read().unwrap().clone()
    }

    pub fn store(&self) -> MutexGuard<'_, Store> {
        self.store.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn is_pro(&self) -> bool {
        let now = notchboard_core::now_ms();
        self.dev_pro || self.license.read().unwrap().as_ref().is_some_and(|r| r.is_active(now))
    }

    pub fn record_own_write(&self, change_count: isize) {
        let mut w = self.own_writes.lock().unwrap();
        if w.len() == 20 {
            w.pop_front();
        }
        w.push_back(change_count);
    }

    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    pub fn is_own_write(&self, change_count: isize) -> bool {
        self.own_writes.lock().unwrap().contains(&change_count)
    }

    pub fn guard_clipboard(&self, change_count: isize) {
        self.guarded_copy.store(change_count, Ordering::Relaxed);
    }

    pub fn is_guarded(&self, change_count: isize) -> bool {
        self.guarded_copy.load(Ordering::Relaxed) == change_count
    }

    pub fn reminder_showing(&self) -> bool {
        self.reminder.lock().unwrap().is_some()
    }

    pub fn is_hidden(&self) -> bool {
        self.hidden_fullscreen.load(Ordering::Relaxed)
    }
}

/// Built with NOTCHBOARD_DEMO=1: Pro is unlocked and nothing is shared with the real app. Not for handing out.
pub const DEMO: bool = option_env!("NOTCHBOARD_DEMO").is_some();

/// Debug builds can unlock Pro with NOTCHBOARD_DEV_PRO=1 for testing.
pub fn dev_pro_override() -> bool {
    DEMO || cfg!(debug_assertions) && std::env::var("NOTCHBOARD_DEV_PRO").is_ok_and(|v| v == "1")
}
