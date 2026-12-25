mod commands;
mod export;
mod files;
mod ingest;
mod latest;
mod license;
mod links;
mod lock;
mod notch;
mod platform;
mod queue;
mod reminders;
mod settings;
mod shelf;
mod shortcuts;
mod state;
mod tray;
mod vault;
mod windows;

use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU32};
use std::sync::{Mutex, RwLock};
use std::thread;
use std::time::Duration;

use notchboard_core::now_ms;
use tauri::{Manager, RunEvent, WindowEvent};

use crate::shelf::ShelfState;
use crate::state::{dev_pro_override, AppState};

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| windows::open_settings(app, None)))
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, None))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| shortcuts::handle(app, shortcut, event))
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_drag::init())
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let settings_path = app.path().app_config_dir()?.join("settings.json");
            let data_dir = app.path().app_data_dir()?;
            let cache_dir = app.path().app_cache_dir()?;
            let _ = std::fs::remove_dir_all(cache_dir.join("drag"));
            files::make_private(&data_dir)?;
            files::make_private(&cache_dir)?;

            let license = license::load_record();
            let dev_pro = dev_pro_override();
            let pro = dev_pro || license.as_ref().is_some_and(|r| r.is_active(now_ms()));
            let mut settings = settings::load(&settings_path, pro);
            let (store, saved) = vault::open(&data_dir, &cache_dir)?;
            settings::load_guarded(&mut settings, &store, pro)?;

            app.manage(AppState {
                settings: RwLock::new(settings),
                settings_path,
                cache_dir,
                geometry: RwLock::new(None),
                own_writes: Mutex::new(VecDeque::with_capacity(20)),
                store: Mutex::new(store),
                saved,
                lock: lock::Lock::default(),
                license: RwLock::new(license),
                dev_pro,
                shelf: ShelfState::default(),
                hidden_fullscreen: AtomicBool::new(false),
                shortcuts: Mutex::new(HashMap::new()),
                shortcut_errors: Mutex::new(Vec::new()),
                reminder: Mutex::new(None),
                queue: Mutex::new(queue::Queue::default()),
                guarded_copy: AtomicIsize::new(-1),
                trash: Mutex::new(Vec::new()),
                clears: AtomicU32::new(0),
            });
            let handle = app.handle().clone();

            tray::create(&handle)?;

            let window = app.get_webview_window("notch").expect("notch window in tauri.conf.json");
            platform::setup_notch_window(&window);
            window.set_ignore_cursor_events(true)?;

            notch::place(&handle);
            notch::watch(handle.clone());
            shelf::watch_hover(handle.clone());
            platform::start_clipboard_monitor(handle.clone());
            shortcuts::register_all(&handle);
            settings::apply(&handle);
            reminders::watch(handle.clone());
            start_cleanup(handle.clone());
            license::revalidate_if_needed(handle.clone());

            if !handle.state::<AppState>().settings().state.onboarding_done {
                windows::open_onboarding(&handle);
            }
            if !saved {
                windows::open_settings(&handle, Some("privacy"));
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "notch" {
                match event {
                    WindowEvent::Focused(false) => shelf::on_blur(window.app_handle()),
                    WindowEvent::DragDrop(e) => shelf::on_drag(window.app_handle(), e),
                    _ => {}
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            commands::set_settings,
            commands::set_paused,
            commands::get_geometry,
            commands::app_info,
            commands::mark_seen,
            commands::tip_shown,
            commands::finish_onboarding,
            commands::get_items,
            commands::get_item_full,
            commands::get_item_text,
            commands::get_counts,
            commands::file_thumb,
            commands::latest_files,
            commands::keep_latest,
            commands::copy_item,
            commands::paste_item,
            commands::paste_text,
            commands::paste_index,
            commands::delete_item,
            commands::restore_item,
            commands::pin_item,
            commands::reorder_pins,
            commands::set_collection,
            commands::toggle_task,
            commands::save_note,
            commands::parse_reminder,
            commands::get_reminder,
            commands::reminder_action,
            commands::save_reply,
            commands::copy_image_text,
            commands::fix_text,
            commands::queue_get,
            commands::queue_start,
            commands::queue_set,
            commands::queue_clear,
            commands::clear_history,
            commands::undo_clear,
            commands::capture,
            commands::get_collections,
            commands::save_collection,
            commands::delete_collection,
            commands::prepare_drag,
            commands::open_link,
            commands::open_item,
            commands::reveal_item,
            commands::copy_file_path,
            commands::copy_text,
            commands::shelf_set_interactive,
            commands::shelf_set_kept,
            commands::shelf_close,
            commands::shelf_open,
            commands::shortcut_errors,
            commands::check_permissions,
            commands::request_accessibility,
            commands::open_system_settings,
            commands::running_apps,
            commands::license_status,
            commands::license_activate,
            commands::license_deactivate,
            commands::open_buy_page,
            commands::test_export,
            commands::export_history,
            commands::import_history,
            commands::open_settings,
            commands::open_welcome,
            commands::drop_into,
            commands::lock_state,
            commands::unlock,
            commands::set_private,
            commands::hide_everything,
            commands::privacy_report,
        ])
        .build(tauri::generate_context!())
        .expect("error while running Notchboard")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                let cache = &app.state::<AppState>().cache_dir;
                let _ = std::fs::remove_dir_all(cache.join("drag"));
                let _ = std::fs::remove_dir_all(cache.join("session"));
            }
        });
}

const CLEANUP_EVERY: Duration = Duration::from_secs(5 * 60);
/// Long enough for the app that got a dragged picture to have read it.
const KEEP_COPIES: Duration = Duration::from_secs(30 * 60);

/// Expire and trim history and temporary copies, on launch and every few minutes.
fn start_cleanup(app: tauri::AppHandle) {
    thread::spawn(move || loop {
        let state = app.state::<AppState>();
        let s = state.settings();
        let result = state.store().cleanup(now_ms(), s.history.retention_days, s.history.max_items);
        if let Err(e) = result {
            log::warn!("cleanup failed: {e}");
        }
        files::remove_older(&state.cache_dir.join("drag"), KEEP_COPIES);
        thread::sleep(CLEANUP_EVERY);
    });
}
