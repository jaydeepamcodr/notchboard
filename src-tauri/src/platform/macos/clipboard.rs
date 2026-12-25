use std::thread;
use std::time::{Duration, SystemTime};

use notchboard_core::types::RawClip;
use objc2::rc::{autoreleasepool, Retained};
use objc2::runtime::ProtocolObject;
use objc2::sel;
use objc2_app_kit::{
    NSPasteboard, NSPasteboardAccessBehavior, NSPasteboardItem, NSPasteboardTypeFileURL, NSPasteboardTypeHTML,
    NSPasteboardTypePNG, NSPasteboardTypeRTF, NSPasteboardTypeString, NSPasteboardTypeTIFF, NSPasteboardTypeURL,
    NSPasteboardWriting, NSWorkspace,
};
use objc2_foundation::{NSArray, NSData, NSObjectProtocol, NSString};
use tauri::{AppHandle, Manager};

use crate::ingest::{self, Captured, ClipWrite};
use crate::state::AppState;

const POLL: Duration = Duration::from_millis(300);

pub fn start_clipboard_monitor(app: AppHandle) {
    thread::Builder::new()
        .name("clipboard-monitor".into())
        .spawn(move || {
            let mut last = change_count();
            loop {
                thread::sleep(POLL);
                autoreleasepool(|_| tick(&app, &mut last));
            }
        })
        .expect("spawn clipboard monitor");
}

fn change_count() -> isize {
    unsafe { NSPasteboard::generalPasteboard().changeCount() }
}

fn tick(app: &AppHandle, last: &mut isize) {
    let cc = change_count();
    if cc == *last {
        return;
    }
    *last = cc;
    let state = app.state::<AppState>();
    if state.is_own_write(cc) {
        return;
    }
    let s = state.settings();
    if s.state.paused {
        return;
    }
    let (bundle, name) = frontmost_app();
    // Never read content copied from ignored apps.
    if s.privacy.is_ignored_app(bundle.as_deref()) {
        return;
    }
    let captured = read_clipboard(bundle, name, s.history.save_rich_text);
    ingest::handle(app, captured, cc);
}

fn frontmost_app() -> (Option<String>, Option<String>) {
    unsafe {
        let Some(app) = NSWorkspace::sharedWorkspace().frontmostApplication() else {
            return (None, None);
        };
        (app.bundleIdentifier().map(|s| s.to_string()), app.localizedName().map(|s| s.to_string()))
    }
}

fn read_clipboard(source_bundle: Option<String>, source_name: Option<String>, rich: bool) -> Captured {
    unsafe {
        let pb = NSPasteboard::generalPasteboard();
        let types: Vec<String> =
            pb.types().map(|list| list.iter().map(|t| t.to_string()).collect()).unwrap_or_default();
        let has = |t: &NSString| types.iter().any(|x| *x == t.to_string());

        let text = pb.stringForType(NSPasteboardTypeString).map(|s| s.to_string()).filter(|s| !s.trim().is_empty());
        let url = pb.stringForType(NSPasteboardTypeURL).map(|s| s.to_string());

        let mut files = Vec::new();
        if has(NSPasteboardTypeFileURL) {
            if let Some(items) = pb.pasteboardItems() {
                for item in items.iter() {
                    let Some(s) = item.stringForType(NSPasteboardTypeFileURL) else { continue };
                    if let Ok(u) = url::Url::parse(&s.to_string()) {
                        if let Ok(p) = u.to_file_path() {
                            files.push(p.to_string_lossy().into_owned());
                        }
                    }
                }
            }
        }

        // Apps like Word add a picture of copied text; only treat it as an image when there is no text.
        let image_bytes = if files.is_empty() && text.is_none() {
            [NSPasteboardTypePNG, NSPasteboardTypeTIFF].iter().find_map(|t| pb.dataForType(t)).map(|d| d.to_vec())
        } else {
            None
        };
        let image = image_bytes.as_deref().and_then(ingest::image_info);

        let (rtf, html) = if rich && text.is_some() {
            (
                pb.dataForType(NSPasteboardTypeRTF).map(|d| d.to_vec()),
                pb.stringForType(NSPasteboardTypeHTML).map(|s| s.to_string()),
            )
        } else {
            (None, None)
        };

        Captured {
            raw: RawClip { types, text, url, files, image, source_bundle, source_name },
            image_bytes,
            rtf,
            html,
        }
    }
}

/// Put content on the clipboard. Returns the new change count.
pub fn write_clipboard(w: &ClipWrite) -> isize {
    autoreleasepool(|_| unsafe {
        let pb = NSPasteboard::generalPasteboard();
        pb.clearContents();
        match w {
            ClipWrite::Text { text, rtf, html } => {
                pb.setString_forType(&NSString::from_str(text), NSPasteboardTypeString);
                if let Some(r) = rtf {
                    pb.setData_forType(Some(&NSData::with_bytes(r)), NSPasteboardTypeRTF);
                }
                if let Some(h) = html {
                    pb.setString_forType(&NSString::from_str(h), NSPasteboardTypeHTML);
                }
            }
            ClipWrite::Url { url } => {
                pb.setString_forType(&NSString::from_str(url), NSPasteboardTypeURL);
                pb.setString_forType(&NSString::from_str(url), NSPasteboardTypeString);
            }
            ClipWrite::Image { png } => {
                pb.setData_forType(Some(&NSData::with_bytes(png)), NSPasteboardTypePNG);
            }
            ClipWrite::Files { paths } => {
                let items: Vec<Retained<ProtocolObject<dyn NSPasteboardWriting>>> = paths
                    .iter()
                    .filter_map(|p| url::Url::from_file_path(p).ok())
                    .map(|u| {
                        let item = NSPasteboardItem::new();
                        item.setString_forType(&NSString::from_str(u.as_str()), NSPasteboardTypeFileURL);
                        ProtocolObject::from_retained(item)
                    })
                    .collect();
                pb.writeObjects(&NSArray::from_retained_slice(&items));
            }
        }
        pb.changeCount()
    })
}

/// Clear the clipboard after `secs`, but only if nothing new was copied in the meantime.
/// Uses wall-clock time so a Mac that slept past the deadline clears on wake.
pub fn schedule_clear(app: AppHandle, cc: isize, secs: u32) {
    thread::spawn(move || {
        let deadline = SystemTime::now() + Duration::from_secs(secs as u64);
        while SystemTime::now() < deadline {
            thread::sleep(Duration::from_millis(500));
        }
        autoreleasepool(|_| {
            if change_count() != cc {
                return;
            }
            let new_cc = unsafe { NSPasteboard::generalPasteboard().clearContents() };
            ingest::cleared(&app, new_cc);
        });
    });
}

/// "granted" | "ask" | "denied" | "default" — macOS 15.4+ lets users restrict clipboard reading per app.
pub fn clipboard_access() -> &'static str {
    autoreleasepool(|_| unsafe {
        let pb = NSPasteboard::generalPasteboard();
        if !pb.respondsToSelector(sel!(accessBehavior)) {
            return "granted";
        }
        match pb.accessBehavior() {
            NSPasteboardAccessBehavior::AlwaysAllow => "granted",
            NSPasteboardAccessBehavior::AlwaysDeny => "denied",
            NSPasteboardAccessBehavior::Ask => "ask",
            _ => "default",
        }
    })
}
