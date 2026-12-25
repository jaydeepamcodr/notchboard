use std::fs;
use std::path::Path;
use std::thread;

use base64::Engine;
use notchboard_core::crypto::Cipher;
use notchboard_core::settings::Settings;
use notchboard_core::now_ms;
use tauri::{AppHandle, Emitter, Manager};

use crate::platform;
use crate::state::AppState;

const KEY_ACCOUNT: &str = "history-key";

pub fn load(path: &Path, pro: bool) -> Settings {
    let mut s = fs::read_to_string(path).map(|j| Settings::from_json(&j)).unwrap_or_default();
    s.clamp(pro);
    s
}

pub fn save(path: &Path, s: &Settings) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, serde_json::to_vec_pretty(s)?)?;
    fs::rename(tmp, path)
}

/// Replace the settings, save them, apply side effects and tell every window.
pub fn update(app: &AppHandle, mut next: Settings) -> Result<Settings, String> {
    let state = app.state::<AppState>();
    next.clamp(state.is_pro());
    let prev = state.settings();
    *state.settings.write().unwrap() = next.clone();
    save(&state.settings_path, &next).map_err(|e| e.to_string())?;

    if prev.privacy.encrypt_history != next.privacy.encrypt_history {
        set_encryption(app, next.privacy.encrypt_history);
    }
    if prev.notch.smart_pocket && !next.notch.smart_pocket {
        let _ = state.store().forget_habits();
    }
    if prev.shortcuts != next.shortcuts || prev.capture.enabled != next.capture.enabled || prev.capture.hotkey_enabled != next.capture.hotkey_enabled {
        crate::shortcuts::register_all(app);
    }
    if prev.history.max_items != next.history.max_items || prev.history.retention_days != next.history.retention_days {
        let _ = state.store().cleanup(now_ms(), next.history.retention_days, next.history.max_items);
        let _ = app.emit("items:changed", ());
    }
    if prev.notch.display != next.notch.display {
        let a = app.clone();
        let _ = app.run_on_main_thread(move || crate::notch::place(&a));
    }
    apply(app);
    app.emit("settings:changed", &next).map_err(|e| e.to_string())?;
    Ok(next)
}

/// Re-clamp after the licence changed (Pro features switch off/on).
pub fn reclamp(app: &AppHandle) {
    let s = app.state::<AppState>().settings();
    let _ = update(app, s);
}

/// Apply settings that change native behaviour.
pub fn apply(app: &AppHandle) {
    let state = app.state::<AppState>();
    let s = state.settings();

    app.set_theme(match s.general.appearance.as_str() {
        "light" => Some(tauri::Theme::Light),
        "dark" => Some(tauri::Theme::Dark),
        _ => None,
    });
    if let Some(w) = app.get_webview_window("notch") {
        let _ = w.set_content_protected(s.privacy.hide_from_capture);
        if s.notch.enabled && !state.is_hidden() {
            let _ = w.show();
        } else {
            if state.shelf.is_open() {
                crate::shelf::close(app, false);
            }
            let _ = w.hide();
        }
    }
    if let Some(tray) = app.tray_by_id(crate::tray::TRAY_ID) {
        let _ = tray.set_visible(s.general.show_menu_bar_icon);
    }
    crate::tray::refresh(app);

    // Registering the dev binary as a login item is unhelpful, so only release builds do this.
    if !cfg!(debug_assertions) {
        use tauri_plugin_autostart::ManagerExt;
        let auto = app.autolaunch();
        let enabled = auto.is_enabled().unwrap_or(false);
        if s.general.launch_at_login && !enabled {
            let _ = auto.enable();
        } else if !s.general.launch_at_login && enabled {
            let _ = auto.disable();
        }
    }
}

fn existing_key() -> Option<Cipher> {
    let b64 = platform::secret_get(KEY_ACCOUNT)?;
    let key = base64::engine::general_purpose::STANDARD.decode(b64).ok()?;
    Cipher::from_key(&key)
}

fn new_key() -> Result<Cipher, String> {
    let key = Cipher::generate_key();
    platform::secret_set(KEY_ACCOUNT, base64::engine::general_purpose::STANDARD.encode(&key).as_bytes())?;
    Cipher::from_key(&key).ok_or_else(|| "bad key".into())
}

/// On startup: load the key if one exists so encrypted rows stay readable, then match the setting.
pub fn init_encryption(app: &AppHandle) {
    let state = app.state::<AppState>();
    let key = existing_key();
    let had_key = key.is_some();
    state.store().set_cipher(key);
    let want = state.settings().privacy.encrypt_history;
    if want != had_key {
        set_encryption(app, want);
    }
}

/// Encrypt or decrypt the whole history in the background.
pub fn set_encryption(app: &AppHandle, enabled: bool) {
    let app = app.clone();
    thread::spawn(move || {
        let state = app.state::<AppState>();
        let next = if enabled {
            match existing_key().map(Ok).unwrap_or_else(new_key) {
                Ok(c) => Some(c),
                Err(e) => {
                    log::error!("could not create encryption key: {e}");
                    return;
                }
            }
        } else {
            None
        };
        let res = state.store.lock().unwrap_or_else(|e| e.into_inner()).reencrypt(next);
        match res {
            Ok(n) => {
                log::info!("history re-written ({n} items, encrypted: {enabled})");
                if !enabled {
                    platform::secret_delete(KEY_ACCOUNT);
                }
            }
            Err(e) => log::error!("re-encryption failed: {e}"),
        }
        let _ = app.emit("items:changed", ());
    });
}
