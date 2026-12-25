//! What happens after the clipboard changed: decide, store, confirm.
use std::io::Cursor;

use notchboard_core::classify::Classified;
use notchboard_core::confirm;
use notchboard_core::images;
use notchboard_core::pipeline::{self, Decision};
use notchboard_core::remind;
use notchboard_core::sensitive::SensitiveKind;
use notchboard_core::settings::{SensitiveMode, Settings};
use notchboard_core::store::{hash_content, Meta, NewItem};
use notchboard_core::text;
use notchboard_core::types::{ConfirmKind, ConfirmPayload, ImageInfo, Kind, RawClip};
use notchboard_core::{now_ms, urlclean};
use tauri::{AppHandle, Emitter, Manager};

use crate::platform;
use crate::state::AppState;

/// Everything the platform layer read for one clipboard change.
pub struct Captured {
    pub raw: RawClip,
    pub image_bytes: Option<Vec<u8>>,
    pub rtf: Option<Vec<u8>>,
    pub html: Option<String>,
}

/// Content to put back on the clipboard.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub enum ClipWrite {
    Text { text: String, rtf: Option<Vec<u8>>, html: Option<String> },
    Url { url: String },
    Image { png: Vec<u8> },
    Files { paths: Vec<String> },
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn image_info(bytes: &[u8]) -> Option<ImageInfo> {
    let reader = image::ImageReader::new(Cursor::new(bytes)).with_guessed_format().ok()?;
    let (width, height) = reader.into_dimensions().ok()?;
    Some(ImageInfo { width, height, bytes: bytes.len() })
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn handle(app: &AppHandle, cap: Captured, cc: isize) {
    let state = app.state::<AppState>();
    let s = state.settings();
    match pipeline::process(&cap.raw, &s) {
        Decision::Ignore => {}
        Decision::Sensitive(kind) => {
            state.shelf.copied();
            log::info!("sensitive copy ({kind:?})");
            state.guard_clipboard(cc);
            let _ = state.store().tally(if kind == SensitiveKind::Concealed { "password" } else { "private" }, now_ms());
            if s.history.enabled && kind != SensitiveKind::Concealed && s.privacy.sensitive_mode != SensitiveMode::DontStore {
                if let Some(t) = cap.raw.text.as_deref() {
                    let mut item = base_item(Kind::Text, &cap.raw);
                    item.text = Some(t.to_string());
                    item.sensitive = true;
                    item.expires_at = Some(now_ms() + s.privacy.masked_expiry_sec as i64 * 1000);
                    item.hash = hash_content(Kind::Text, Some(t), &[], None);
                    store_item(app, &s, item, false);
                }
            }
            if s.confirm.enabled {
                emit_confirm(app, &s, confirm::sensitive(&s));
            }
            if s.privacy.auto_clear {
                platform::schedule_clear(app.clone(), cc, s.privacy.auto_clear_sec);
            }
        }
        Decision::Item(c) => {
            state.shelf.copied();
            let mut waiting = None;
            let mut private = false;
            if s.history.enabled {
                if let Some(item) = build_item(&c, &cap, &s) {
                    let link = c.kind == Kind::Link;
                    let id = store_item(app, &s, item, link && s.history.fetch_link_titles);
                    private = id.as_ref().and_then(|id| state.store().get(id).ok().flatten()).is_some_and(|i| i.sensitive);
                    waiting = id.and_then(|id| crate::queue::collect(app, &id));
                }
            }
            if s.confirm.enabled {
                let mut p = confirm::for_item(&c, &s, cap.raw.source_name.as_deref(), cap.raw.source_bundle.as_deref());
                if private {
                    // The user made this very card private before.
                    p = confirm::simple(ConfirmKind::Sensitive, "Private card copied", None);
                }
                if let Some(n) = waiting {
                    p.label = format!("Added · {n} to paste");
                }
                emit_confirm(app, &s, p);
            }
        }
    }
}

/// Keep something the user dragged onto the notch. Same privacy rules as a copy, but it was asked for, so pausing doesn't matter.
/// `pocket`: what it was dropped on ("pin", "toNote", "toTask", "toReply" or "c:" and a collection), if anything.
pub fn dropped(app: &AppHandle, cap: Captured, pocket: Option<&str>) {
    let state = app.state::<AppState>();
    let mut s = state.settings();
    s.state.paused = false;
    if !s.history.enabled {
        return warn(app, "Clipboard history is off", None);
    }
    match pipeline::process(&cap.raw, &s) {
        Decision::Ignore => warn(app, "Couldn't keep that", None),
        Decision::Sensitive(_) => warn(app, "Looks private, so it wasn't kept", None),
        Decision::Item(c) => {
            let as_text = matches!(pocket, Some("toNote" | "toTask" | "toReply"));
            if let (true, Some(p), Some(text)) = (as_text, pocket, c.text.clone()) {
                return match crate::commands::keep_text(app, p, text) {
                    Ok(()) => {}
                    Err(e) => warn(app, &e, None),
                };
            }
            match build_item(&c, &cap, &s) {
                Some(item) => {
                    if let Some(id) = store_item(app, &s, item, false) {
                        let label = match pocket {
                            _ if as_text => "Kept as a card. Only text can go there".to_string(),
                            Some(p) => crate::commands::put_in(app, p, &id).unwrap_or_else(|e| e),
                            None => "Kept in your pocket".into(),
                        };
                        let preview = state.store().get(&id).ok().flatten().map(|i| i.preview);
                        emit_confirm(app, &s, confirm::simple(c.kind.into(), &label, preview));
                    }
                }
                None => warn(app, "Saving this kind is turned off in Settings", None),
            }
        }
    }
}

/// Keep a file the user picked in the shelf. Asked for, so pausing doesn't matter.
pub fn keep_file(app: &AppHandle, path: String, source: &str) -> Result<String, String> {
    let mut s = app.state::<AppState>().settings();
    s.state.paused = false;
    let raw = RawClip { files: vec![path], source_name: Some(source.into()), ..Default::default() };
    let cap = Captured { raw, image_bytes: None, rtf: None, html: None };
    let Decision::Item(c) = pipeline::process(&cap.raw, &s) else { return Err("Couldn't keep that file".into()) };
    let item = build_item(&c, &cap, &s).ok_or("Saving files is turned off in Settings → Clipboard → Advanced")?;
    store_item(app, &s, item, false).ok_or("Couldn't keep that file".into())
}

fn base_item(kind: Kind, raw: &RawClip) -> NewItem {
    NewItem {
        kind: Some(kind),
        source_bundle: raw.source_bundle.clone(),
        source_name: raw.source_name.clone(),
        ..Default::default()
    }
}

fn build_item(c: &Classified, cap: &Captured, s: &Settings) -> Option<NewItem> {
    let mut item = base_item(c.kind, &cap.raw);
    match c.kind {
        Kind::Image => {
            if !s.history.save_images {
                return None;
            }
            let bytes = cap.image_bytes.as_deref()?;
            let p = images::process(bytes, s.history.keep_original_images)?;
            item.meta = Meta { width: Some(p.width), height: Some(p.height), size: Some(p.png.len() as u64), ..Default::default() };
            item.hash = hash_content(Kind::Image, None, &[], Some(bytes));
            item.image_png = Some(p.png);
            item.thumb_png = Some(p.thumb);
        }
        Kind::File => {
            if !s.history.save_files {
                return None;
            }
            item.files = c.files.clone();
            item.hash = hash_content(Kind::File, None, &c.files, None);
        }
        Kind::Link => {
            let url = c.text.clone()?;
            let url = if s.history.clean_urls { urlclean::clean_url(&url) } else { url };
            item.meta = Meta { domain: c.domain.clone(), ..Default::default() };
            item.hash = hash_content(Kind::Link, Some(&url), &[], None);
            item.text = Some(url);
        }
        _ => {
            let t = c.text.clone()?;
            item.meta = Meta {
                chars: Some(text::char_count(&t)),
                lines: Some(text::line_count(&t)),
                hex: c.hex.clone(),
                ..Default::default()
            };
            item.hash = hash_content(c.kind, Some(&t), &[], None);
            if s.history.save_rich_text {
                item.rtf = cap.rtf.clone();
                item.html = cap.html.clone();
            }
            item.text = Some(t);
        }
    }
    Some(item)
}

/// Save, keep within limits, cache the source icon and tell the UI.
pub fn store_item(app: &AppHandle, s: &Settings, item: NewItem, fetch_title: bool) -> Option<String> {
    let state = app.state::<AppState>();
    let bundle = item.source_bundle.clone();
    let now = now_ms();
    let res = {
        let store = state.store();
        let res = store.insert(item, s.history.dedupe, now);
        if let Err(e) = store.cleanup(now, s.history.retention_days, s.history.max_items) {
            log::warn!("cleanup failed: {e}");
        }
        if let Some(b) = bundle.as_deref() {
            if !store.has_icon(b) {
                if let Some(png) = platform::app_icon(b).and_then(|tiff| images::icon_png(&tiff)) {
                    let _ = store.icon_put(b, &png, now);
                }
            }
        }
        res
    };
    match res {
        Ok(ins) => {
            let _ = app.emit("items:changed", ());
            crate::tray::refresh(app);
            if fetch_title && !ins.duplicate {
                crate::links::fetch_title(app.clone(), ins.id.clone());
            }
            Some(ins.id)
        }
        Err(e) => {
            log::error!("could not save item: {e}");
            None
        }
    }
}

pub fn emit_confirm(app: &AppHandle, s: &Settings, mut p: ConfirmPayload) {
    let state = app.state::<AppState>();
    if crate::lock::is_locked(&state) && !matches!(p.kind, ConfirmKind::Sensitive | ConfirmKind::Cleared | ConfirmKind::Warning) {
        p.preview = None;
        p.hex = None;
    }
    if s.state.hidden && p.kind != ConfirmKind::Warning {
        return;
    }
    let extra = if p.kind == ConfirmKind::Sensitive { 1000 } else { 0 };
    state.shelf.confirm_shown(s.confirm.duration_ms as u64 + extra);
    let _ = app.emit("clip:confirm", &p);
    let sound = if s.general.sounds {
        match s.confirm.sound.as_str() {
            "pop" => Some("Pop"),
            "tick" => Some("Tink"),
            _ => None,
        }
    } else {
        None
    };
    if s.general.haptics || sound.is_some() {
        platform::feedback(app, s.general.haptics, sound);
    }
}

/// Called after an auto-clear emptied the clipboard.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn cleared(app: &AppHandle, new_cc: isize) {
    let state = app.state::<AppState>();
    state.record_own_write(new_cc);
    let _ = state.store().tally("cleared", now_ms());
    let s = state.settings();
    if s.confirm.enabled {
        emit_confirm(app, &s, confirm::cleared());
    }
}

/// Put a stored item back on the clipboard. Returns false if it no longer exists.
pub fn write_item(app: &AppHandle, id: &str, plain: bool) -> Result<bool, String> {
    let state = app.state::<AppState>();
    let s = state.settings();
    let plain = plain || (state.is_pro() && s.history.plain_text_default);
    let full = state.store().get_full(id).map_err(|e| e.to_string())?;
    let Some(full) = full else { return Ok(false) };
    crate::lock::check_item(&state, &full.item)?;
    let w = match full.item.kind {
        Kind::Image => ClipWrite::Image { png: full.image_png.ok_or("image file missing")? },
        Kind::File => ClipWrite::Files { paths: full.item.files.iter().filter(|f| f.exists).map(|f| f.path.clone()).collect() },
        Kind::Link if !plain => ClipWrite::Url { url: full.text.unwrap_or_default() },
        _ => {
            let mut t = full.text.unwrap_or_default();
            if full.item.kind == Kind::Reply {
                t = remind::expand(&t, now_ms());
            }
            if state.is_pro() && s.history.trim_whitespace {
                t = t.trim().to_string();
            }
            if plain {
                ClipWrite::Text { text: t, rtf: None, html: None }
            } else {
                ClipWrite::Text { text: t, rtf: full.rtf, html: full.html }
            }
        }
    };
    let cc = platform::write_clipboard(&w);
    state.record_own_write(cc);
    let _ = state.store().touch(id, now_ms());
    let _ = app.emit("items:changed", ());
    if s.confirm.enabled && s.confirm.confirm_own_copies {
        let p = confirm::simple(full.item.kind.into(), "Copied", Some(full.item.preview.clone()));
        emit_confirm(app, &s, p);
    }
    Ok(true)
}

pub fn warn(app: &AppHandle, label: &str, detail: Option<String>) {
    let s = app.state::<AppState>().settings();
    let p = confirm::simple(notchboard_core::types::ConfirmKind::Warning, label, detail);
    emit_confirm(app, &s, p);
}
