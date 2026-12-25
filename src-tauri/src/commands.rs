use std::fs;
use std::path::PathBuf;
use std::thread;
use std::time::Duration;

use base64::Engine;
use notchboard_core::capture;
use notchboard_core::confirm;
use notchboard_core::license::LicenseStatus;
use notchboard_core::now_ms;
use notchboard_core::settings::{Settings, FREE_MAX_PINS};
use notchboard_core::store::{hash_content, Collection, Item, ListQuery, NewItem, PinResult};
use notchboard_core::types::{ConfirmKind, Geometry, Kind};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;

use crate::ingest;
use crate::platform;
use crate::shelf;
use crate::state::AppState;
use crate::updater::UpdateInfo;

type Res<T> = Result<T, String>;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

// ---------- settings ----------

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Settings {
    state.settings()
}

#[tauri::command]
pub fn set_settings(app: AppHandle, settings: Settings) -> Res<Settings> {
    crate::settings::update(&app, settings)
}

/// Pause or resume recording. With `minutes`, recording resumes on its own after that time.
#[tauri::command]
pub fn set_paused(app: AppHandle, state: State<'_, AppState>, paused: bool, minutes: Option<u64>) -> Res<Settings> {
    let mut s = state.settings();
    s.state.paused = paused;
    let r = crate::settings::update(&app, s);
    let _ = app.emit("pause:changed", paused);
    if let (true, Some(m)) = (paused, minutes) {
        let app = app.clone();
        thread::spawn(move || {
            thread::sleep(Duration::from_secs(m * 60));
            let state = app.state::<AppState>();
            let mut s = state.settings();
            if s.state.paused {
                s.state.paused = false;
                let _ = crate::settings::update(&app, s);
                let _ = app.emit("pause:changed", false);
            }
        });
    }
    r
}

#[tauri::command]
pub fn get_geometry(state: State<'_, AppState>) -> Option<Geometry> {
    state.geometry.read().unwrap().clone()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    version: String,
    pro: bool,
    data_dir: String,
}

#[tauri::command]
pub fn app_info(app: AppHandle, state: State<'_, AppState>) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        pro: state.is_pro(),
        data_dir: state.store().dir().to_string_lossy().into_owned(),
    }
}

#[tauri::command]
pub fn mark_seen(state: State<'_, AppState>) -> Res<()> {
    let mut s = state.settings.write().unwrap();
    s.state.last_seen_at = now_ms() as u64;
    crate::settings::save(&state.settings_path, &s).map_err(err)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OnboardingChoices {
    confirm: bool,
    history: bool,
    capture: bool,
    sensitive: bool,
    hover: bool,
}

#[tauri::command]
pub fn finish_onboarding(app: AppHandle, state: State<'_, AppState>, choices: OnboardingChoices) -> Res<()> {
    let mut s = state.settings();
    s.confirm.enabled = choices.confirm;
    s.history.enabled = choices.history;
    s.capture.enabled = choices.capture;
    s.privacy.detect_sensitive = choices.sensitive;
    s.notch.open_on_hover = choices.hover;
    s.state.onboarding_done = true;
    crate::settings::update(&app, s)?;
    if let Some(w) = app.get_webview_window("onboarding") {
        let _ = w.close();
    }
    Ok(())
}

// ---------- items ----------

#[tauri::command]
pub fn get_items(state: State<'_, AppState>, query: ListQuery) -> Res<Vec<Item>> {
    let mut q = query;
    if !state.is_pro() {
        q.query = None;
        q.collection_id = None;
    }
    state.store().list(&q, now_ms()).map_err(err)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FullView {
    text: Option<String>,
    image: Option<String>,
}

#[tauri::command]
pub fn get_item_full(state: State<'_, AppState>, id: String) -> Res<Option<FullView>> {
    let full = state.store().get_full(&id).map_err(err)?;
    Ok(full.map(|f| FullView {
        text: f.text.map(|t| t.chars().take(5000).collect()),
        image: f.image_png.map(|png| format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png))),
    }))
}

#[tauri::command]
pub fn copy_item(app: AppHandle, state: State<'_, AppState>, id: String, plain: Option<bool>) -> Res<()> {
    if !ingest::write_item(&app, &id, plain.unwrap_or(false))? {
        return Err("Item no longer exists".into());
    }
    if state.settings().history.close_shelf_on_copy {
        shelf::close(&app, true);
    }
    Ok(())
}

fn paste(app: &AppHandle, id: &str, plain: bool) -> Res<()> {
    if !ingest::write_item(app, id, plain)? {
        return Err("Item no longer exists".into());
    }
    if !platform::can_post_events() {
        return Err("no_accessibility".into());
    }
    shelf::close(app, true);
    thread::spawn(|| {
        thread::sleep(Duration::from_millis(150));
        platform::post_cmd_v();
    });
    Ok(())
}

#[tauri::command]
pub fn paste_item(app: AppHandle, id: String, plain: Option<bool>) -> Res<()> {
    paste(&app, &id, plain.unwrap_or(false))
}

#[tauri::command]
pub fn paste_index(app: AppHandle, state: State<'_, AppState>, index: usize) -> Res<()> {
    if !state.is_pro() {
        return Err("pro_required".into());
    }
    let id = state.store().nth_id(index.saturating_sub(1), now_ms()).map_err(err)?.ok_or("No item at that number")?;
    paste(&app, &id, false)
}

/// Global "paste last item" shortcut.
pub fn paste_last(app: &AppHandle) {
    let id = app.state::<AppState>().store().latest_id(now_ms()).ok().flatten();
    if let Some(id) = id {
        match paste(app, &id, false) {
            Err(e) if e == "no_accessibility" => ingest::warn(app, "Copied — allow Accessibility to paste", None),
            _ => {}
        }
    }
}

#[tauri::command]
pub fn delete_item(app: AppHandle, state: State<'_, AppState>, id: String) -> Res<()> {
    state.store().delete(&id).map_err(err)?;
    let _ = app.emit("items:changed", ());
    crate::tray::refresh(&app);
    Ok(())
}

#[tauri::command]
pub fn pin_item(app: AppHandle, state: State<'_, AppState>, id: String, pinned: bool) -> Res<()> {
    let s = state.settings();
    if !s.history.pins_enabled {
        return Err("Pins are turned off in Settings".into());
    }
    let max = (!state.is_pro()).then_some(FREE_MAX_PINS);
    match state.store().set_pinned(&id, pinned, max).map_err(err)? {
        PinResult::LimitReached => Err("pin_limit".into()),
        PinResult::NotFound => Err("Item no longer exists".into()),
        PinResult::Ok => {
            let _ = app.emit("items:changed", ());
            Ok(())
        }
    }
}

#[tauri::command]
pub fn reorder_pins(app: AppHandle, state: State<'_, AppState>, ids: Vec<String>) -> Res<()> {
    state.store().reorder_pins(&ids).map_err(err)?;
    let _ = app.emit("items:changed", ());
    Ok(())
}

#[tauri::command]
pub fn set_collection(app: AppHandle, state: State<'_, AppState>, id: String, collection_id: Option<String>) -> Res<()> {
    if !state.is_pro() {
        return Err("pro_required".into());
    }
    state.store().set_collection(&id, collection_id.as_deref()).map_err(err)?;
    let _ = app.emit("items:changed", ());
    Ok(())
}

#[tauri::command]
pub fn toggle_task(app: AppHandle, state: State<'_, AppState>, id: String) -> Res<()> {
    state.store().toggle_done(&id).map_err(err)?;
    let _ = app.emit("items:changed", ());
    Ok(())
}

#[tauri::command]
pub fn clear_history(app: AppHandle, state: State<'_, AppState>, keep_pinned: bool) -> Res<usize> {
    let n = state.store().clear(keep_pinned).map_err(err)?;
    let _ = app.emit("items:changed", ());
    crate::tray::refresh(&app);
    Ok(n)
}

#[tauri::command]
pub fn capture(app: AppHandle, state: State<'_, AppState>, text: String) -> Res<Option<Item>> {
    let s = state.settings();
    if !s.capture.enabled {
        return Err("Quick capture is turned off".into());
    }
    let Some(p) = capture::parse(&text, s.capture.prefixes) else { return Ok(None) };
    let pro = state.is_pro();
    let collection_id = if pro && s.history.collections {
        p.tags.iter().find_map(|t| state.store().collection_by_name(t).ok().flatten())
    } else {
        None
    };
    let pinned = p.pinned && s.history.pins_enabled && {
        let max = if pro { u32::MAX } else { FREE_MAX_PINS };
        let pins = state
            .store()
            .list(&ListQuery { filter: "pinned".into(), limit: 1000, ..Default::default() }, now_ms())
            .map(|l| l.len() as u32)
            .unwrap_or(0);
        pins < max
    };
    let kind = p.kind;
    let item = NewItem {
        kind: Some(kind),
        text: Some(p.text.clone()),
        tags: p.tags.clone(),
        pinned,
        collection_id,
        hash: hash_content(kind, Some(&p.text), &[], None),
        ..Default::default()
    };
    let id = ingest::store_item(&app, &s, item, false).ok_or("Could not save")?;
    if s.capture.copy_after_capture {
        ingest::write_item(&app, &id, true)?;
    }
    let label = if kind == Kind::Task { "Task saved" } else if kind == Kind::Link { "Link saved" } else { "Note saved" };
    if s.confirm.enabled {
        let ck = if kind == Kind::Task { ConfirmKind::Task } else { ConfirmKind::Note };
        ingest::emit_confirm(&app, &s, confirm::simple(ck, label, Some(notchboard_core::text::preview(&p.text, 40))));
    }
    if pro && s.capture.export != "none" {
        crate::export::spawn(app.clone(), kind, p.text, p.tags);
    }
    state.store().get(&id).map_err(err)
}

#[derive(serde::Deserialize)]
pub struct NoteInput {
    id: Option<String>,
    task: bool,
    text: String,
    tags: Vec<String>,
    pinned: bool,
    #[serde(default)]
    restore: bool,
    #[serde(default)]
    done: bool,
}

/// Save a note or task from the notepad: a new one, or changes to an existing one when `id` is set.
#[tauri::command]
pub fn save_note(app: AppHandle, state: State<'_, AppState>, note: NoteInput) -> Res<Option<Item>> {
    let s = state.settings();
    if !s.capture.enabled {
        return Err("Notes are turned off in Settings".into());
    }
    let text = note.text.trim().to_string();
    if text.is_empty() {
        return Ok(None);
    }
    let pro = state.is_pro();
    let kind = if note.task { Kind::Task } else { Kind::Note };
    let id = match &note.id {
        Some(id) => {
            if !state.store().update_note(id, kind, &text, &note.tags, now_ms()).map_err(err)? {
                return Err("This note no longer exists".into());
            }
            id.clone()
        }
        None => {
            let collection_id = if pro && s.history.collections {
                note.tags.iter().find_map(|t| state.store().collection_by_name(t).ok().flatten())
            } else {
                None
            };
            let item = NewItem {
                kind: Some(kind),
                text: Some(text.clone()),
                tags: note.tags.clone(),
                collection_id,
                hash: hash_content(kind, Some(&text), &[], None),
                ..Default::default()
            };
            ingest::store_item(&app, &s, item, false).ok_or("Could not save")?
        }
    };
    if note.done && note.id.is_none() {
        state.store().toggle_done(&id).map_err(err)?;
    }
    let was_pinned = state.store().get(&id).map_err(err)?.is_some_and(|i| i.pinned);
    if note.pinned != was_pinned && (s.history.pins_enabled || !note.pinned) {
        let max = if pro { None } else { Some(FREE_MAX_PINS) };
        // At the free pin limit the note is still saved; the UI sees `pinned: false` and explains.
        state.store().set_pinned(&id, note.pinned, max).map_err(err)?;
    }
    let _ = app.emit("items:changed", ());
    crate::tray::refresh(&app);
    if !note.restore {
        if note.id.is_none() && s.capture.copy_after_capture {
            ingest::write_item(&app, &id, true)?;
        }
        if s.confirm.enabled {
            let label = match (note.id.is_some(), note.task) {
                (true, _) => "Changes saved",
                (false, true) => "Task saved",
                (false, false) => "Note saved",
            };
            let ck = if note.task { ConfirmKind::Task } else { ConfirmKind::Note };
            ingest::emit_confirm(&app, &s, confirm::simple(ck, label, Some(notchboard_core::text::preview(&text, 40))));
        }
        if note.id.is_none() && pro && s.capture.export != "none" {
            crate::export::spawn(app.clone(), kind, text, note.tags);
        }
    }
    state.store().get(&id).map_err(err)
}

// ---------- collections ----------

#[tauri::command]
pub fn get_collections(state: State<'_, AppState>) -> Res<Vec<Collection>> {
    state.store().collections().map_err(err)
}

#[tauri::command]
pub fn save_collection(app: AppHandle, state: State<'_, AppState>, collection: Collection) -> Res<Collection> {
    if !state.is_pro() {
        return Err("pro_required".into());
    }
    if collection.name.trim().is_empty() {
        return Err("Give the collection a name".into());
    }
    let c = state.store().save_collection(&collection).map_err(err)?;
    let _ = app.emit("collections:changed", ());
    Ok(c)
}

#[tauri::command]
pub fn delete_collection(app: AppHandle, state: State<'_, AppState>, id: String) -> Res<()> {
    state.store().delete_collection(&id).map_err(err)?;
    let _ = app.emit("collections:changed", ());
    let _ = app.emit("items:changed", ());
    Ok(())
}

// ---------- drag, open, reveal ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DragPayload {
    paths: Vec<String>,
    icon: String,
    text: Option<String>,
}

fn drag_dir(state: &AppState) -> PathBuf {
    let d = state.cache_dir.join("drag");
    let _ = fs::create_dir_all(&d);
    d
}

fn generic_icon(state: &AppState) -> String {
    let p = drag_dir(state).join("_file.png");
    if !p.exists() {
        let _ = fs::write(&p, include_bytes!("../icons/64x64.png"));
    }
    p.to_string_lossy().into_owned()
}

/// What to hand to the native drag session: file paths for images/files, the full text otherwise.
#[tauri::command]
pub fn prepare_drag(state: State<'_, AppState>, id: String) -> Res<DragPayload> {
    let full = state.store().get_full(&id).map_err(err)?.ok_or("Item no longer exists")?;
    match full.item.kind {
        Kind::File => {
            let paths: Vec<String> = full.item.files.iter().filter(|f| f.exists).map(|f| f.path.clone()).collect();
            if paths.is_empty() {
                return Err("The file was moved or deleted".into());
            }
            Ok(DragPayload { paths, icon: generic_icon(&state), text: None })
        }
        Kind::Image => {
            let dir = drag_dir(&state);
            let path = match full.image_path {
                Some(p) => p,
                None => {
                    let p = dir.join(format!("{id}.png"));
                    fs::write(&p, full.image_png.ok_or("image file missing")?).map_err(err)?;
                    p
                }
            };
            let icon = match full.item.thumb.as_deref().and_then(|t| t.strip_prefix("data:image/png;base64,")) {
                Some(b64) => {
                    let p = dir.join(format!("{id}-thumb.png"));
                    let bytes = base64::engine::general_purpose::STANDARD.decode(b64).map_err(err)?;
                    fs::write(&p, bytes).map_err(err)?;
                    p.to_string_lossy().into_owned()
                }
                None => generic_icon(&state),
            };
            Ok(DragPayload { paths: vec![path.to_string_lossy().into_owned()], icon, text: None })
        }
        _ => Ok(DragPayload { paths: vec![], icon: generic_icon(&state), text: full.text }),
    }
}

#[tauri::command]
pub fn open_link(app: AppHandle, state: State<'_, AppState>, id: String) -> Res<()> {
    let url = state.store().get_full(&id).map_err(err)?.and_then(|f| f.text).ok_or("No link")?;
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("Not a web link".into());
    }
    shelf::close(&app, false);
    app.opener().open_url(url, None::<&str>).map_err(err)
}

/// Put text on the clipboard as an ordinary copy (onboarding "try it").
#[tauri::command]
pub fn copy_text(text: String) {
    platform::write_clipboard(&ingest::ClipWrite::Text { text, rtf: None, html: None });
}

/// Copy the paths of a file card as text. This is a new copy, so it goes into history like any other.
#[tauri::command]
pub fn copy_file_path(state: State<'_, AppState>, id: String) -> Res<()> {
    let full = state.store().get_full(&id).map_err(err)?.ok_or("Item no longer exists")?;
    let paths: Vec<String> = full.item.files.iter().map(|f| f.path.clone()).collect();
    if paths.is_empty() {
        return Err("No file path".into());
    }
    platform::write_clipboard(&ingest::ClipWrite::Text { text: paths.join("\n"), rtf: None, html: None });
    Ok(())
}

#[tauri::command]
pub fn reveal_item(app: AppHandle, state: State<'_, AppState>, id: String) -> Res<()> {
    let full = state.store().get_full(&id).map_err(err)?.ok_or("Item no longer exists")?;
    let path = full
        .item
        .files
        .iter()
        .find(|f| f.exists)
        .map(|f| PathBuf::from(&f.path))
        .or(full.image_path)
        .ok_or("Nothing to show in Finder")?;
    shelf::close(&app, false);
    app.opener().reveal_item_in_dir(path).map_err(err)
}

// ---------- shelf ----------

#[tauri::command]
pub fn shelf_set_interactive(state: State<'_, AppState>, interactive: bool) {
    state.shelf.set_interactive(interactive);
}

#[tauri::command]
pub fn shelf_close(app: AppHandle, restore_focus: Option<bool>) {
    shelf::close(&app, restore_focus.unwrap_or(true));
}

#[tauri::command]
pub fn shelf_open(app: AppHandle) {
    shelf::open(&app, shelf::Via::Click);
}

#[tauri::command]
pub fn shortcut_errors(state: State<'_, AppState>) -> Vec<String> {
    state.shortcut_errors.lock().unwrap().clone()
}

// ---------- permissions ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Permissions {
    accessibility: bool,
    clipboard: &'static str,
}

#[tauri::command]
pub fn check_permissions() -> Permissions {
    Permissions { accessibility: platform::can_post_events(), clipboard: platform::clipboard_access() }
}

#[tauri::command]
pub fn request_accessibility(app: AppHandle) -> bool {
    let ok = platform::request_post_events();
    if !ok {
        let _ = open_system_settings(app, "accessibility".into());
    }
    ok
}

#[tauri::command]
pub fn open_system_settings(app: AppHandle, pane: String) -> Res<()> {
    let url = match pane.as_str() {
        "accessibility" => "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
        "automation" => "x-apple.systempreferences:com.apple.preference.security?Privacy_Automation",
        "clipboard" => "x-apple.systempreferences:com.apple.preference.security?Privacy_Pasteboard",
        _ => "x-apple.systempreferences:com.apple.preference.security",
    };
    app.opener().open_url(url, None::<&str>).map_err(err)
}

#[derive(Serialize)]
pub struct RunningApp {
    bundle: String,
    name: String,
}

#[tauri::command]
pub fn running_apps() -> Vec<RunningApp> {
    let mut apps: Vec<RunningApp> =
        platform::running_apps().into_iter().map(|(bundle, name)| RunningApp { bundle, name }).collect();
    apps.sort_by_key(|a| a.name.to_lowercase());
    apps
}

// ---------- licence ----------

#[tauri::command]
pub fn license_status(app: AppHandle) -> LicenseStatus {
    crate::license::status(&app)
}

#[tauri::command]
pub async fn license_activate(app: AppHandle, key: String) -> Res<LicenseStatus> {
    crate::license::activate(&app, &key).await
}

#[tauri::command]
pub async fn license_deactivate(app: AppHandle) -> Res<LicenseStatus> {
    crate::license::deactivate(&app).await
}

#[tauri::command]
pub fn open_buy_page(app: AppHandle) -> Res<()> {
    app.opener().open_url(crate::license::BUY_URL, None::<&str>).map_err(err)
}

// ---------- capture export ----------

#[tauri::command]
pub fn set_notion_token(token: String) -> Res<()> {
    let t = token.trim();
    if t.is_empty() {
        platform::secret_delete(crate::export::NOTION_ACCOUNT);
        Ok(())
    } else {
        platform::secret_set(crate::export::NOTION_ACCOUNT, t.as_bytes())
    }
}

#[tauri::command]
pub fn has_notion_token() -> bool {
    platform::secret_get(crate::export::NOTION_ACCOUNT).is_some()
}

#[tauri::command]
pub async fn test_export(app: AppHandle) -> Res<()> {
    let state = app.state::<AppState>();
    if !state.is_pro() {
        return Err("pro_required".into());
    }
    let target = state.settings().capture.export;
    crate::export::run(&app, &target, Kind::Note, "Notchboard test note", &[]).await
}

// ---------- backup ----------

#[tauri::command]
pub fn export_history(state: State<'_, AppState>, path: String) -> Res<()> {
    if !state.is_pro() {
        return Err("pro_required".into());
    }
    let json = state.store().export_json().map_err(err)?;
    fs::write(path, json).map_err(err)
}

#[tauri::command]
pub fn import_history(app: AppHandle, state: State<'_, AppState>, path: String) -> Res<usize> {
    if !state.is_pro() {
        return Err("pro_required".into());
    }
    let json = fs::read_to_string(path).map_err(err)?;
    let n = state.store().import_json(&json, now_ms()).map_err(err)?;
    let _ = app.emit("items:changed", ());
    let _ = app.emit("collections:changed", ());
    Ok(n)
}

// ---------- windows & updates ----------

#[tauri::command]
pub fn open_settings(app: AppHandle, tab: Option<String>) {
    shelf::close(&app, false);
    crate::windows::open_settings(&app, tab.as_deref());
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> Res<UpdateInfo> {
    crate::updater::check(&app).await
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> Res<()> {
    crate::updater::install(&app).await
}
