use notchboard_core::now_ms;
use notchboard_core::store::ListQuery;
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, Wry};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

use crate::shelf::{self, Via};
use crate::state::AppState;

pub const TRAY_ID: &str = "main";

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let menu = build_menu(app)?;
    TrayIconBuilder::with_id(TRAY_ID)
        .icon_templated(Image::from_bytes(include_bytes!("../icons/tray.png"))?)
        .tooltip("Notchboard")
        .menu(&menu)
        .on_menu_event(|app, event| on_menu(app, event.id.as_ref()))
        .build(app)?;
    Ok(())
}

fn accel(s: &str) -> Option<String> {
    (!s.trim().is_empty()).then(|| s.to_string())
}

fn build_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let state = app.state::<AppState>();
    let s = state.settings();
    let pro = state.is_pro();

    let open = MenuItem::with_id(app, "open", "Open Shelf", true, accel(&s.shortcuts.toggle_shelf))?;
    let capture = MenuItem::with_id(app, "capture", "Quick Capture", s.capture.enabled, accel(&s.shortcuts.capture))?;
    let pause_label = if s.state.paused { "Resume Recording" } else { "Pause Recording" };
    let pause = MenuItem::with_id(app, "pause", pause_label, true, accel(&s.shortcuts.pause))?;

    let hide = MenuItem::with_id(app, "hide", "Hide Everything Now", !s.state.hidden, accel(&s.shortcuts.hide))?;
    let locked = crate::lock::is_locked(&state);

    let recent = Submenu::with_id(app, "recent", "Recent", true)?;
    let query = ListQuery { filter: "all".into(), limit: 5, ..Default::default() };
    let items = if locked { vec![] } else { state.store().list(&query, now_ms()).unwrap_or_default() };
    if locked {
        recent.append(&MenuItem::with_id(app, "unlock", "Unlock…", true, None::<&str>)?)?;
    } else if items.is_empty() {
        recent.append(&MenuItem::with_id(app, "recent-empty", "Nothing copied yet", false, None::<&str>)?)?;
    }
    for it in items {
        let label = if it.sensitive { "••••••".to_string() } else { notchboard_core::text::truncate_middle(&it.preview, 40) };
        recent.append(&MenuItem::with_id(app, format!("recent:{}", it.id), label, true, None::<&str>)?)?;
    }

    let clear = MenuItem::with_id(app, "clear", "Clear History…", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Settings…", true, Some("CmdOrCtrl+,"))?;
    let quit = MenuItem::with_id(app, "quit", "Quit Notchboard", true, Some("CmdOrCtrl+Q"))?;
    let sep = || PredefinedMenuItem::separator(app);

    let menu = Menu::with_items(app, &[&open, &capture, &sep()?, &pause, &hide, &sep()?, &recent, &clear, &sep()?, &settings])?;
    if !pro {
        menu.append(&MenuItem::with_id(app, "pro", "Unlock Pro…", true, None::<&str>)?)?;
    }
    if state.store().can_undo_clear() {
        menu.insert(&MenuItem::with_id(app, "undo-clear", "Undo Clear History", true, None::<&str>)?, 8)?;
    }
    menu.append(&sep()?)?;
    menu.append(&quit)?;
    Ok(menu)
}

/// Rebuild the menu (recent items, pause label, Pro entry).
pub fn refresh(app: &AppHandle) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else { return };
    if let Ok(menu) = build_menu(app) {
        let _ = tray.set_menu(Some(menu));
    }
}

fn on_menu(app: &AppHandle, id: &str) {
    match id {
        "open" => shelf::open(app, Via::Tray),
        "capture" => shelf::open(app, Via::Capture),
        "pause" => toggle_pause(app),
        "hide" => crate::lock::hide_everything(app),
        "unlock" => {
            let app = app.clone();
            std::thread::spawn(move || crate::lock::unlock(&app));
        }
        "clear" => confirm_clear(app),
        "undo-clear" => {
            let _ = crate::commands::undo_clear(app.clone(), app.state());
        }
        "settings" => crate::windows::open_settings(app, None),
        "pro" => crate::windows::open_settings(app, Some("pro")),
        "quit" => app.exit(0),
        other => {
            if let Some(item) = other.strip_prefix("recent:") {
                if crate::ingest::write_item(app, item, false).is_err_and(|e| e == "locked") {
                    crate::ingest::warn(app, "That card is locked", Some("Open Notchboard to unlock".into()));
                }
            }
        }
    }
}

pub fn toggle_pause(app: &AppHandle) {
    let mut s = app.state::<AppState>().settings();
    s.state.paused = !s.state.paused;
    let paused = s.state.paused;
    if crate::settings::update(app, s).is_ok() {
        let _ = app.emit("pause:changed", paused);
    }
}

fn confirm_clear(app: &AppHandle) {
    let handle = app.clone();
    app.dialog()
        .message("Delete everything in your clipboard history? Pinned items are kept. You can undo this for a minute.")
        .title("Clear History")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("Clear".into(), "Cancel".into()))
        .show(move |ok| {
            if ok {
                let handle = handle.clone();
                std::thread::spawn(move || {
                    let locked = crate::commands::clear(&handle, true).is_err_and(|e| e == "locked");
                    if locked && crate::lock::unlock(&handle).is_ok() {
                        let _ = crate::commands::clear(&handle, true);
                    }
                });
            }
        });
}
