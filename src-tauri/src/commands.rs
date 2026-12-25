use std::fs;
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::thread;
use std::time::Duration;

use base64::Engine;
use notchboard_core::backup;
use notchboard_core::capture;
use notchboard_core::confirm;
use notchboard_core::license::LicenseStatus;
use notchboard_core::images;
use notchboard_core::now_ms;
use notchboard_core::remind;
use notchboard_core::settings::{Settings, FREE_MAX_PINS, FREE_MAX_REMINDERS, FREE_MAX_REPLIES};
use notchboard_core::store::{hash_content, Collection, Counts, FileInfo, Full, Item, ListQuery, Meta, NewItem, PinResult, Tally};
use notchboard_core::transform;
use notchboard_core::types::{ConfirmKind, Geometry, Kind};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;

use crate::files::write_private;
use crate::ingest;
use crate::latest::{self, LatestFiles};
use crate::lock::{self, LockView};
use crate::platform;
use crate::queue::{self, QueueView};
use crate::reminders::{self, Reminder};
use crate::shelf;
use crate::state::AppState;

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
pub fn set_settings(app: AppHandle, state: State<'_, AppState>, mut settings: Settings) -> Res<Settings> {
    // Only unlocking shows everything again; the settings window may be older than that.
    settings.state.hidden = state.settings().state.hidden;
    lock::check_change(&state, &settings)?;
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
pub fn tip_shown(app: AppHandle, state: State<'_, AppState>, count: u32) -> Res<()> {
    let s = {
        let mut s = state.settings.write().unwrap();
        s.state.tips_shown = count;
        crate::settings::save(&state.settings_path, &s).map_err(err)?;
        s.clone()
    };
    app.emit("settings:changed", s).map_err(err)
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
    lock::check_change(&state, &s)?;
    crate::settings::update(&app, s)?;
    if let Some(w) = app.get_webview_window("onboarding") {
        let _ = w.close();
    }
    Ok(())
}

// ---------- lock and privacy ----------

#[tauri::command]
pub fn lock_state(state: State<'_, AppState>) -> LockView {
    lock::view(&state)
}

#[tauri::command(async)]
pub fn unlock(app: AppHandle) -> Res<()> {
    lock::unlock(&app)
}

#[tauri::command]
pub fn hide_everything(app: AppHandle) {
    lock::hide_everything(&app);
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrivacyReport {
    items: i64,
    private: i64,
    bytes: u64,
    /// False when macOS did not give the key: copies are only kept until the app quits.
    saved: bool,
    tallies: Vec<Tally>,
}

#[tauri::command(async)]
pub fn privacy_report(state: State<'_, AppState>) -> Res<PrivacyReport> {
    let store = state.store();
    Ok(PrivacyReport {
        items: store.count().map_err(err)?,
        private: store.count_private(now_ms()).map_err(err)?,
        bytes: store.bytes(),
        saved: state.saved,
        tallies: store.tallies().map_err(err)?,
    })
}

// ---------- items ----------

/// Everything in a card, unless it is locked.
fn read_full(state: &AppState, id: &str) -> Res<Option<Full>> {
    let full = state.store().get_full(id).map_err(err)?;
    match &full {
        Some(f) => lock::check_item(state, &f.item)?,
        None => lock::check(state)?,
    }
    Ok(full)
}

/// A locked card cannot be changed or deleted either.
fn check_id(state: &AppState, id: &str) -> Res<()> {
    let item = state.store().get(id).map_err(err)?;
    item.map_or_else(|| lock::check(state), |i| lock::check_item(state, &i))
}

#[tauri::command]
pub fn get_items(state: State<'_, AppState>, query: ListQuery) -> Res<Vec<Item>> {
    let mut q = query;
    if !state.is_pro() {
        q.collection_id = None;
    }
    if lock::is_locked(&state) {
        return Ok(vec![]);
    }
    let mut items = state.store().list(&q, now_ms()).map_err(err)?;
    for i in items.iter_mut().filter(|i| lock::hides(&state, i)) {
        i.redact();
    }
    Ok(items)
}

#[tauri::command]
pub fn get_counts(state: State<'_, AppState>) -> Res<Counts> {
    if lock::is_locked(&state) {
        return Ok(Counts::default());
    }
    state.store().counts(now_ms()).map_err(err)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FullView {
    text: Option<String>,
    image: Option<String>,
    files: Vec<FileInfo>,
}

#[tauri::command]
pub fn get_item_full(state: State<'_, AppState>, id: String) -> Res<Option<FullView>> {
    let full = read_full(&state, &id)?;
    Ok(full.map(|f| FullView {
        text: f.text.map(|t| t.chars().take(5000).collect()),
        files: f.item.files,
        image: f.image_png.map(|png| format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png))),
    }))
}

/// All of the text, for editing or combining. `get_item_full` only returns enough to show.
#[tauri::command]
pub fn get_item_text(state: State<'_, AppState>, id: String) -> Res<String> {
    read_full(&state, &id)?.and_then(|f| f.text).ok_or("Item no longer exists".into())
}

#[derive(Serialize)]
pub struct FileThumb {
    src: String,
    /// Only the file type's icon: there is nothing to see inside.
    icon: bool,
}

/// What Finder shows for the first file of a card.
#[tauri::command(async)]
pub fn file_thumb(state: State<'_, AppState>, id: String, large: bool) -> Res<Option<FileThumb>> {
    check_id(&state, &id)?;
    let file = state.store().get(&id).map_err(err)?.and_then(|i| i.files.into_iter().find(|f| f.exists));
    let thumb = file.and_then(|f| platform::file_thumbnail(&f.path, if large { 1200.0 } else { 640.0 }));
    Ok(thumb.map(|(png, icon)| FileThumb {
        src: format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png)),
        icon,
    }))
}

#[tauri::command]
pub fn copy_item(app: AppHandle, state: State<'_, AppState>, id: String, plain: Option<bool>) -> Res<()> {
    if !ingest::write_item(&app, &id, plain.unwrap_or(false))? {
        return Err("Item no longer exists".into());
    }
    shelf::learn(&app, &id);
    if state.settings().history.close_shelf_on_copy {
        shelf::finish(&app, true);
    }
    Ok(())
}

#[tauri::command(async)]
pub fn latest_files(state: State<'_, AppState>) -> Res<LatestFiles> {
    if !state.settings().history.latest_files || lock::is_locked(&state) {
        return Ok(LatestFiles::default());
    }
    Ok(latest::find())
}

/// Make a card of the last screenshot or download.
#[tauri::command(async)]
pub fn keep_latest(app: AppHandle, state: State<'_, AppState>, path: String) -> Res<Item> {
    let source = latest::source_of(&path).ok_or("That file was moved or deleted")?;
    let id = ingest::keep_file(&app, path, source)?;
    state.store().get(&id).map_err(err)?.ok_or("Couldn't keep that file".into())
}

/// `put_back`: return the user's own last copy to the clipboard afterwards, when that is turned on.
pub fn paste(app: &AppHandle, id: &str, plain: bool, put_back: bool) -> Res<()> {
    paste_after(app, put_back, || {
        if ingest::write_item(app, id, plain)? { Ok(()) } else { Err("Item no longer exists".into()) }
    })
}

fn paste_after(app: &AppHandle, put_back: bool, write: impl FnOnce() -> Res<()>) -> Res<()> {
    let state = app.state::<AppState>();
    let put_back = put_back && state.settings().history.restore_clipboard && !state.is_guarded(platform::change_count());
    let before = if put_back && platform::can_post_events() { platform::snapshot_clipboard() } else { None };
    write()?;
    if !platform::can_post_events() {
        return Err("no_accessibility".into());
    }
    shelf::finish(app, true);
    let ours = platform::change_count();
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(Duration::from_millis(150));
        platform::wait_for_modifiers();
        platform::post_cmd_v();
        if let Some(before) = before {
            // Apps read the clipboard a little after ⌘V arrives.
            thread::sleep(Duration::from_millis(800));
            if platform::change_count() == ours {
                app.state::<AppState>().record_own_write(platform::restore_clipboard(&before));
            }
        }
    });
    Ok(())
}

#[tauri::command]
pub fn paste_item(app: AppHandle, id: String, plain: Option<bool>) -> Res<()> {
    shelf::learn(&app, &id);
    paste(&app, &id, plain.unwrap_or(false), true)
}

/// Paste an edited version of a card. It becomes a new copy; the original stays as it is.
#[tauri::command]
pub fn paste_text(app: AppHandle, state: State<'_, AppState>, text: String) -> Res<()> {
    if !state.settings().history.edit_before_paste {
        return Err("Editing before pasting is turned off in Settings".into());
    }
    paste_after(&app, true, || {
        copy_text(text);
        Ok(())
    })
}

#[tauri::command]
pub fn paste_index(app: AppHandle, state: State<'_, AppState>, index: usize) -> Res<()> {
    if !state.is_pro() {
        return Err("pro_required".into());
    }
    let id = state.store().nth_id(index.saturating_sub(1), now_ms()).map_err(err)?.ok_or("No item at that number")?;
    paste(&app, &id, false, true)
}

/// A paste shortcut was pressed without the permission: explain it in the shelf.
pub fn ask_to_paste(app: &AppHandle) {
    if app.state::<AppState>().settings().notch.enabled {
        shelf::open(app, shelf::Via::Permission);
    } else {
        request_accessibility(app.clone());
    }
}

/// Global "paste last item" shortcut.
pub fn paste_last(app: &AppHandle) {
    let id = app.state::<AppState>().store().latest_id(now_ms()).ok().flatten();
    if let Some(id) = id {
        match paste(app, &id, false, false) {
            Err(e) if e == "no_accessibility" => ask_to_paste(app),
            Err(e) if e == "locked" => ingest::warn(app, "Notchboard is locked", Some("Open it to unlock".into())),
            _ => {}
        }
    }
}

/// How long a deleted card can be put back. It is only kept in memory.
const UNDO_FOR: Duration = Duration::from_secs(20);

#[tauri::command]
pub fn delete_item(app: AppHandle, state: State<'_, AppState>, id: String) -> Res<()> {
    check_id(&state, &id)?;
    let Some(deleted) = state.store().take(&id).map_err(err)? else { return Ok(()) };
    state.trash.lock().unwrap().push((id.clone(), deleted));
    let handle = app.clone();
    thread::spawn(move || {
        thread::sleep(UNDO_FOR);
        handle.state::<AppState>().trash.lock().unwrap().retain(|(i, _)| *i != id);
    });
    let _ = app.emit("items:changed", ());
    crate::tray::refresh(&app);
    Ok(())
}

/// Undo a delete.
#[tauri::command]
pub fn restore_item(app: AppHandle, state: State<'_, AppState>, id: String) -> Res<()> {
    let found = {
        let mut trash = state.trash.lock().unwrap();
        trash.iter().position(|(i, _)| *i == id).map(|n| trash.remove(n).1)
    };
    let deleted = found.ok_or("It's too late to undo that")?;
    state.store().put_back(&deleted).map_err(err)?;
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
    check_id(&state, &id)?;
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
    lock::check(&state)?;
    state.store().reorder_pins(&ids).map_err(err)?;
    let _ = app.emit("items:changed", ());
    Ok(())
}

#[tauri::command]
pub fn set_collection(app: AppHandle, state: State<'_, AppState>, id: String, collection_id: Option<String>) -> Res<()> {
    if !state.is_pro() {
        return Err("pro_required".into());
    }
    check_id(&state, &id)?;
    state.store().set_collection(&id, collection_id.as_deref()).map_err(err)?;
    let _ = app.emit("items:changed", ());
    Ok(())
}

/// Hide a card until it is unlocked, or stop hiding it.
#[tauri::command]
pub fn set_private(app: AppHandle, state: State<'_, AppState>, id: String, private: bool) -> Res<()> {
    check_id(&state, &id)?;
    if !state.store().set_private(&id, private).map_err(err)? {
        return Err("This card can't be made private".into());
    }
    let _ = app.emit("items:changed", ());
    crate::tray::refresh(&app);
    reminders::check(&app);
    Ok(())
}

#[tauri::command]
pub fn toggle_task(app: AppHandle, state: State<'_, AppState>, id: String) -> Res<()> {
    check_id(&state, &id)?;
    state.store().toggle_done(&id).map_err(err)?;
    let _ = app.emit("items:changed", ());
    reminders::check(&app);
    Ok(())
}

#[tauri::command]
pub fn clear_history(app: AppHandle, keep_pinned: bool) -> Res<usize> {
    clear(&app, keep_pinned)
}

/// How long a cleared history can be put back.
const UNDO_CLEAR_FOR: Duration = Duration::from_secs(60);

pub fn clear(app: &AppHandle, keep_pinned: bool) -> Res<usize> {
    let state = app.state::<AppState>();
    lock::check_clear(&state)?;
    let n = state.store().clear(keep_pinned).map_err(err)?;
    state.trash.lock().unwrap().clear();
    let round = state.clears.fetch_add(1, Ordering::Relaxed) + 1;
    let handle = app.clone();
    thread::spawn(move || {
        thread::sleep(UNDO_CLEAR_FOR);
        let state = handle.state::<AppState>();
        // A later clear starts the minute again.
        if state.clears.load(Ordering::Relaxed) == round {
            if let Err(e) = state.store().forget_cleared() {
                log::warn!("could not remove cleared items: {e}");
            }
            crate::tray::refresh(&handle);
        }
    });
    let _ = app.emit("items:changed", ());
    crate::tray::refresh(app);
    Ok(n)
}

#[tauri::command]
pub fn undo_clear(app: AppHandle, state: State<'_, AppState>) -> Res<usize> {
    if !state.store().can_undo_clear() {
        return Err("It's too late to undo that".into());
    }
    let n = state.store().undo_clear(now_ms()).map_err(err)?;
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
    let Some(mut p) = capture::parse(&text, s.capture.prefixes) else { return Ok(None) };
    let pro = state.is_pro();
    let mut remind_at = None;
    let mut reminders_full = false;
    if p.kind == Kind::Task && s.capture.reminders {
        if let Some((at, rest)) = remind::find_ms(&p.text, now_ms()) {
            if can_remind(&state, None)? {
                remind_at = Some(at);
                p.text = rest;
            } else {
                reminders_full = true;
            }
        }
    }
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
        remind_at,
        hash: hash_content(kind, Some(&p.text), &[], None),
        ..Default::default()
    };
    let id = ingest::store_item(&app, &s, item, false).ok_or("Could not save")?;
    if s.capture.copy_after_capture {
        ingest::write_item(&app, &id, true)?;
    }
    if reminders_full {
        ingest::warn(&app, "Saved without a reminder", Some(format!("Free keeps {FREE_MAX_REMINDERS} at a time")));
        return state.store().get(&id).map_err(err);
    }
    let label = if remind_at.is_some() { "Reminder set" } else if kind == Kind::Task { "Task saved" } else if kind == Kind::Link { "Link saved" } else { "Note saved" };
    if s.confirm.enabled {
        let ck = if kind == Kind::Task { ConfirmKind::Task } else { ConfirmKind::Note };
        ingest::emit_confirm(&app, &s, confirm::simple(ck, label, Some(notchboard_core::text::preview(&p.text, 40))));
    }
    if pro && s.capture.export != "none" {
        crate::export::spawn(app.clone(), kind, p.text, p.tags);
    }
    state.store().get(&id).map_err(err)
}

fn can_remind(state: &AppState, except: Option<&str>) -> Res<bool> {
    Ok(state.is_pro() || state.store().count_reminders(except).map_err(err)? < FREE_MAX_REMINDERS)
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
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
    #[serde(default)]
    remind_at: Option<i64>,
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
            check_id(&state, id)?;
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
    let mut remind_at = note.remind_at.filter(|_| note.task && !note.done && s.capture.reminders);
    if remind_at.is_some() && !can_remind(&state, Some(&id))? {
        // Like pins: the task is saved, and the UI explains why there is no reminder.
        remind_at = None;
    }
    state.store().set_reminder(&id, remind_at).map_err(err)?;
    let _ = app.emit("items:changed", ());
    crate::tray::refresh(&app);
    reminders::check(&app);
    if !note.restore {
        if note.id.is_none() && s.capture.copy_after_capture {
            ingest::write_item(&app, &id, true)?;
        }
        if s.confirm.enabled {
            let label = match (note.id.is_some(), note.task) {
                (true, _) => "Changes saved",
                (false, true) if remind_at.is_some() => "Reminder set",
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

/// Text dropped on the Note, Task or Reply pocket.
pub fn keep_text(app: &AppHandle, pocket: &str, text: String) -> Res<()> {
    if pocket != "toReply" {
        let note = NoteInput { id: None, task: pocket == "toTask", text, tags: vec![], pinned: false, restore: false, done: false, remind_at: None };
        return save_note(app.clone(), app.state(), note).map(|_| ());
    }
    let preview = notchboard_core::text::preview(&text, 40);
    save_reply(app.clone(), app.state(), ReplyInput { id: None, name: String::new(), text })
        .map_err(|e| if e == "reply_limit" { format!("Free keeps {FREE_MAX_REPLIES} replies") } else { e })?;
    let s = app.state::<AppState>().settings();
    ingest::emit_confirm(app, &s, confirm::simple(ConfirmKind::Text, "Saved to Replies", Some(preview)));
    Ok(())
}

/// A new card dropped on Pin or on a collection. Returns what to tell the user; the card is kept either way.
pub fn put_in(app: &AppHandle, pocket: &str, id: &str) -> Res<String> {
    if pocket == "pin" {
        return match pin_item(app.clone(), app.state(), id.into(), true) {
            Err(e) if e == "pin_limit" => Err(format!("Kept, but free keeps {FREE_MAX_PINS} pins")),
            r => r.map(|_| "Pinned".into()),
        };
    }
    let Some(c) = pocket.strip_prefix("c:") else { return Ok("Kept in your pocket".into()) };
    let state = app.state::<AppState>();
    let name = state.store().collections().map_err(err)?.into_iter().find(|x| x.id == c).map(|x| x.name).ok_or("Kept in your pocket")?;
    set_collection(app.clone(), app.state(), id.into(), Some(c.into())).map_err(|_| "Kept in your pocket".to_string())?;
    Ok(format!("Added to {name}"))
}

/// Which pocket the last drop landed on.
#[tauri::command]
pub fn drop_into(app: AppHandle, state: State<'_, AppState>, pocket: Option<String>) {
    if let Some(cap) = state.shelf.take_dropped() {
        thread::spawn(move || ingest::dropped(&app, cap, pocket.as_deref()));
    }
}

// ---------- reminders ----------

#[derive(Serialize)]
pub struct FoundTime {
    at: i64,
    text: String,
}

/// The time written in a task, and the task without it.
#[tauri::command]
pub fn parse_reminder(state: State<'_, AppState>, text: String) -> Option<FoundTime> {
    if !state.settings().capture.reminders {
        return None;
    }
    remind::find_ms(&text, now_ms()).map(|(at, text)| FoundTime { at, text })
}

#[tauri::command]
pub fn get_reminder(state: State<'_, AppState>) -> Option<Reminder> {
    state.reminder.lock().unwrap().clone()
}

/// `action`: "done", "snooze" (with `minutes`) or "dismiss" (keeps the task).
#[tauri::command]
pub fn reminder_action(app: AppHandle, state: State<'_, AppState>, id: String, action: String, minutes: Option<i64>) -> Res<()> {
    match action.as_str() {
        "done" => {
            if state.store().get(&id).map_err(err)?.is_some_and(|i| !i.done) {
                state.store().toggle_done(&id).map_err(err)?;
            }
        }
        "snooze" => {
            let at = now_ms() + minutes.unwrap_or(10).clamp(1, 7 * 24 * 60) * 60_000;
            state.store().set_reminder(&id, Some(at)).map_err(err)?;
        }
        _ => state.store().set_reminder(&id, None).map_err(err)?,
    }
    shelf::hand_back_focus(&state);
    let _ = app.emit("items:changed", ());
    reminders::check(&app);
    Ok(())
}

// ---------- saved replies ----------

#[derive(Deserialize)]
pub struct ReplyInput {
    id: Option<String>,
    name: String,
    text: String,
}

#[tauri::command]
pub fn save_reply(app: AppHandle, state: State<'_, AppState>, reply: ReplyInput) -> Res<()> {
    let s = state.settings();
    if !s.history.replies {
        return Err("Saved replies are turned off in Settings".into());
    }
    if reply.text.trim().is_empty() {
        return Ok(());
    }
    let name = Some(reply.name.trim()).filter(|n| !n.is_empty());
    match &reply.id {
        Some(id) => {
            check_id(&state, id)?;
            if !state.store().update_reply(id, name, &reply.text).map_err(err)? {
                return Err("This reply no longer exists".into());
            }
        }
        None => {
            if !state.is_pro() && state.store().count_replies().map_err(err)? >= FREE_MAX_REPLIES {
                return Err("reply_limit".into());
            }
            let item = NewItem {
                kind: Some(Kind::Reply),
                hash: hash_content(Kind::Reply, Some(&reply.text), &[], None),
                meta: Meta { title: name.map(str::to_string), ..Default::default() },
                text: Some(reply.text),
                ..Default::default()
            };
            ingest::store_item(&app, &s, item, false).ok_or("Could not save")?;
        }
    }
    let _ = app.emit("items:changed", ());
    Ok(())
}

// ---------- text tools ----------

/// Read the text in an image card (or a single image file) and copy it. Everything happens on this Mac.
#[tauri::command(async)]
pub fn copy_image_text(app: AppHandle, state: State<'_, AppState>, id: String) -> Res<()> {
    let s = state.settings();
    if !state.is_pro() {
        return Err("pro_required".into());
    }
    if !s.history.image_text {
        return Err("Copying text from images is turned off in Settings".into());
    }
    let full = read_full(&state, &id)?.ok_or("Item no longer exists")?;
    let bytes = match (&full.item.kind, full.item.files.as_slice()) {
        (Kind::File, [f]) => {
            if !images::is_image_name(&f.name) {
                return Err("That file isn't an image".into());
            }
            fs::read(&f.path).map_err(|_| "The file was moved or deleted")?
        }
        _ => full.image_png.ok_or("image file missing")?,
    };
    let text = platform::recognize_text(&bytes)?;
    if text.trim().is_empty() {
        return Err("No text found in this image".into());
    }
    copy_result(&app, text);
    Ok(())
}

/// Copy a tidied version of a card's text. The original stays as it is.
#[tauri::command]
pub fn fix_text(app: AppHandle, state: State<'_, AppState>, id: String, fix: String) -> Res<()> {
    if !state.is_pro() {
        return Err("pro_required".into());
    }
    let text = read_full(&state, &id)?.and_then(|f| f.text).ok_or("Item no longer exists")?;
    let text = transform::apply(&fix, &text)?;
    copy_result(&app, text);
    Ok(())
}

/// A new copy: it goes into history and is confirmed like any other.
fn copy_result(app: &AppHandle, text: String) {
    platform::write_clipboard(&ingest::ClipWrite::Text { text, rtf: None, html: None });
    if app.state::<AppState>().settings().history.close_shelf_on_copy {
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || shelf::finish(&handle, true));
    }
}

// ---------- paste in order ----------

fn queue_allowed(state: &AppState) -> Res<()> {
    let s = state.settings();
    if !state.is_pro() {
        return Err("pro_required".into());
    }
    if !s.history.queue || !s.history.enabled {
        return Err("Paste in order is turned off in Settings".into());
    }
    Ok(())
}

#[tauri::command]
pub fn queue_get(app: AppHandle) -> QueueView {
    queue::view(&app)
}

/// Collect the next copies, to paste them one by one.
#[tauri::command]
pub fn queue_start(app: AppHandle, state: State<'_, AppState>) -> Res<()> {
    queue_allowed(&state)?;
    queue::start(&app);
    Ok(())
}

#[tauri::command]
pub fn queue_set(app: AppHandle, state: State<'_, AppState>, ids: Vec<String>) -> Res<()> {
    queue_allowed(&state)?;
    queue::set(&app, ids);
    Ok(())
}

#[tauri::command]
pub fn queue_clear(app: AppHandle) {
    queue::clear(&app);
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
    lock::check(&state)?;
    state.store().delete_collection(&id).map_err(err)?;
    let mut s = state.settings();
    let pocket = format!("c:{id}");
    if s.notch.pocket_list.contains(&pocket) {
        s.notch.pocket_list.retain(|p| *p != pocket);
        crate::settings::update(&app, s)?;
    }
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
    state.shelf.own_drag_started();
    let full = read_full(&state, &id)?.ok_or("Item no longer exists")?;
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
            let path = dir.join(format!("{id}.png"));
            write_private(&path, &full.image_png.ok_or("image file missing")?).map_err(err)?;
            let icon = match full.item.thumb.as_deref().and_then(|t| t.strip_prefix("data:image/png;base64,")) {
                Some(b64) => {
                    let p = dir.join(format!("{id}-thumb.png"));
                    let bytes = base64::engine::general_purpose::STANDARD.decode(b64).map_err(err)?;
                    write_private(&p, &bytes).map_err(err)?;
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
    let url = read_full(&state, &id)?.and_then(|f| f.text).ok_or("No link")?;
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("Not a web link".into());
    }
    shelf::finish(&app, false);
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
    let full = read_full(&state, &id)?.ok_or("Item no longer exists")?;
    let paths: Vec<String> = full.item.files.iter().map(|f| f.path.clone()).collect();
    if paths.is_empty() {
        return Err("No file path".into());
    }
    platform::write_clipboard(&ingest::ClipWrite::Text { text: paths.join("\n"), rtf: None, html: None });
    Ok(())
}

/// Open a card's files, or a copy of its image, in the app macOS uses for them.
#[tauri::command]
pub fn open_item(app: AppHandle, state: State<'_, AppState>, id: String) -> Res<()> {
    let full = read_full(&state, &id)?.ok_or("Item no longer exists")?;
    let paths: Vec<String> = if full.item.kind == Kind::Image {
        let dir = drag_dir(&state).join(&id);
        fs::create_dir_all(&dir).map_err(err)?;
        let path = dir.join("Image.png");
        write_private(&path, &full.image_png.ok_or("image file missing")?).map_err(err)?;
        vec![path.to_string_lossy().into_owned()]
    } else {
        full.item.files.into_iter().filter(|f| f.exists).map(|f| f.path).collect()
    };
    if paths.is_empty() {
        return Err("The file was moved or deleted".into());
    }
    for path in paths {
        app.opener().open_path(path, None::<&str>).map_err(err)?;
    }
    shelf::finish(&app, false);
    Ok(())
}

#[tauri::command]
pub fn reveal_item(app: AppHandle, state: State<'_, AppState>, id: String) -> Res<()> {
    let full = read_full(&state, &id)?.ok_or("Item no longer exists")?;
    let path = full
        .item
        .files
        .iter()
        .find(|f| f.exists)
        .map(|f| PathBuf::from(&f.path))
        .ok_or("Nothing to show in Finder")?;
    shelf::finish(&app, false);
    app.opener().reveal_item_in_dir(path).map_err(err)
}

// ---------- shelf ----------

#[tauri::command]
pub fn shelf_set_interactive(state: State<'_, AppState>, interactive: bool) {
    state.shelf.set_interactive(interactive);
}

#[tauri::command]
pub fn shelf_set_kept(state: State<'_, AppState>, kept: bool) {
    state.shelf.set_kept(kept);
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
        "files" => "x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders",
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
pub async fn test_export(app: AppHandle) -> Res<()> {
    let state = app.state::<AppState>();
    if !state.is_pro() {
        return Err("pro_required".into());
    }
    let target = state.settings().capture.export;
    crate::export::run(&app, &target, Kind::Note, "Notchboard test note", &[]).await
}

// ---------- backup ----------

/// With a password the file is encrypted; without one everybody can read it.
#[tauri::command(async)]
pub fn export_history(state: State<'_, AppState>, path: String, password: Option<String>) -> Res<()> {
    if !state.is_pro() {
        return Err("pro_required".into());
    }
    lock::check(&state)?;
    let json = state.store().export_json().map_err(err)?;
    let file = match password {
        Some(p) => backup::lock(&json, &p)?,
        None => json,
    };
    write_private(&PathBuf::from(path), file.as_bytes()).map_err(err)
}

#[tauri::command(async)]
pub fn import_history(app: AppHandle, state: State<'_, AppState>, path: String, password: Option<String>) -> Res<usize> {
    if !state.is_pro() {
        return Err("pro_required".into());
    }
    lock::check(&state)?;
    let json = backup::open(&fs::read_to_string(path).map_err(err)?, password.as_deref())?;
    let n = state.store().import_json(&json, now_ms()).map_err(err)?;
    let _ = app.emit("items:changed", ());
    let _ = app.emit("collections:changed", ());
    Ok(n)
}

// ---------- windows ----------

#[tauri::command]
pub fn open_settings(app: AppHandle, tab: Option<String>) {
    shelf::close(&app, false);
    crate::windows::open_settings(&app, tab.as_deref());
}

#[tauri::command]
pub fn open_welcome(app: AppHandle) {
    crate::windows::open_onboarding(&app);
}
