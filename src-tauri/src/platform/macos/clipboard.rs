use std::thread;
use std::time::{Duration, SystemTime};

use notchboard_core::sensitive;
use notchboard_core::types::RawClip;
use objc2::rc::{autoreleasepool, Retained};
use objc2::runtime::ProtocolObject;
use objc2::sel;
use objc2_app_kit::{
    NSPasteboard, NSPasteboardAccessBehavior, NSPasteboardItem, NSPasteboardNameDrag, NSPasteboardTypeFileURL, NSPasteboardTypeHTML,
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

/// Empty the clipboard. Returns the new change count.
pub fn clear_clipboard() -> isize {
    unsafe { NSPasteboard::generalPasteboard().clearContents() }
}

pub fn change_count() -> isize {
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
        state.guard_clipboard(cc);
        let _ = state.store().tally("ignored", notchboard_core::now_ms());
        return;
    }
    let pb = unsafe { NSPasteboard::generalPasteboard() };
    let captured = read_pasteboard(&pb, bundle, name, s.history.save_rich_text);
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

/// What was just dropped on the notch. `paths` are the files the window reported.
pub fn read_drag(paths: Vec<String>, rich: bool) -> Captured {
    autoreleasepool(|_| read_drop(&*unsafe { NSPasteboard::pasteboardWithName(NSPasteboardNameDrag) }, paths, rich))
}

fn read_drop(pb: &NSPasteboard, paths: Vec<String>, rich: bool) -> Captured {
    let (bundle, name) = frontmost_app();
    let mut c = read_pasteboard(pb, bundle, name, rich);
    if !paths.is_empty() {
        c.raw.files = paths;
    }
    // A picture dragged out of a web page also carries its address; the picture is what was meant.
    let only_link = c.raw.url.is_some() && c.raw.text.as_deref().is_none_or(|t| !t.trim().contains(char::is_whitespace));
    if c.raw.files.is_empty() && c.image_bytes.is_none() && only_link {
        if let Some(bytes) = image_data(pb) {
            c.raw.image = ingest::image_info(&bytes);
            c.raw.text = None;
            c.raw.url = None;
            c.image_bytes = Some(bytes);
        }
    }
    c
}

fn image_data(pb: &NSPasteboard) -> Option<Vec<u8>> {
    unsafe { [NSPasteboardTypePNG, NSPasteboardTypeTIFF].iter().find_map(|t| pb.dataForType(t)).map(|d| d.to_vec()) }
}

/// Everything on the clipboard, per item: type and data.
pub type Snapshot = Vec<Vec<(String, Vec<u8>)>>;

const SNAPSHOT_MAX: usize = 20 * 1024 * 1024;

/// Remember the clipboard so it can be put back. None when it is empty, private or very large.
pub fn snapshot_clipboard() -> Option<Snapshot> {
    autoreleasepool(|_| snapshot_of(&*unsafe { NSPasteboard::generalPasteboard() }))
}

fn snapshot_of(pb: &NSPasteboard) -> Option<Snapshot> {
    unsafe {
        let mut out = Snapshot::new();
        let mut size = 0;
        for item in pb.pasteboardItems()?.iter() {
            let types: Vec<String> = item.types().iter().map(|t| t.to_string()).collect();
            if sensitive::is_concealed(&types) {
                return None;
            }
            let mut data = Vec::new();
            for t in types {
                let Some(d) = item.dataForType(&NSString::from_str(&t)) else { continue };
                size += d.len();
                if size > SNAPSHOT_MAX {
                    return None;
                }
                data.push((t, d.to_vec()));
            }
            out.push(data);
        }
        (!out.is_empty()).then_some(out)
    }
}

/// Put a snapshot back. Returns the new change count.
pub fn restore_clipboard(snapshot: &Snapshot) -> isize {
    autoreleasepool(|_| restore_to(&*unsafe { NSPasteboard::generalPasteboard() }, snapshot))
}

fn restore_to(pb: &NSPasteboard, snapshot: &Snapshot) -> isize {
    unsafe {
        pb.clearContents();
        let items: Vec<Retained<ProtocolObject<dyn NSPasteboardWriting>>> = snapshot
            .iter()
            .map(|data| {
                let item = NSPasteboardItem::new();
                for (t, d) in data {
                    item.setData_forType(&NSData::with_bytes(d), &NSString::from_str(t));
                }
                ProtocolObject::from_retained(item)
            })
            .collect();
        pb.writeObjects(&NSArray::from_retained_slice(&items));
        pb.changeCount()
    }
}

fn read_pasteboard(pb: &NSPasteboard, source_bundle: Option<String>, source_name: Option<String>, rich: bool) -> Captured {
    unsafe {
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
            image_data(pb)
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

#[cfg(test)]
mod tests {
    use super::*;
    use notchboard_core::classify::classify;
    use notchboard_core::types::Kind;
    use std::sync::atomic::{AtomicU32, Ordering};

    fn board(data: &[(&str, &[u8])]) -> Retained<NSPasteboard> {
        // Not pasteboardWithUniqueName: writes to those get lost when other tests run at the same time.
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let name = format!("notchboard-test-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed));
        let pb = unsafe { NSPasteboard::pasteboardWithName(&NSString::from_str(&name)) };
        restore_to(&pb, &vec![data.iter().map(|(t, d)| (t.to_string(), d.to_vec())).collect()]);
        pb
    }

    const PNG: &[u8] = include_bytes!("../../../icons/32x32.png");

    #[test]
    fn snapshot_puts_every_format_back() {
        let pb = board(&[("public.utf8-plain-text", b"hello"), ("public.html", b"<b>hello</b>")]);
        let snap = snapshot_of(&pb).unwrap();
        unsafe { pb.clearContents() };
        assert!(snapshot_of(&pb).is_none());
        restore_to(&pb, &snap);
        assert_eq!(snapshot_of(&pb).unwrap(), snap);
        assert_eq!(unsafe { pb.stringForType(NSPasteboardTypeString) }.unwrap().to_string(), "hello");
    }

    #[test]
    fn passwords_are_never_remembered() {
        let pb = board(&[("public.utf8-plain-text", b"hunter2"), ("org.nspasteboard.ConcealedType", b"")]);
        assert!(snapshot_of(&pb).is_none());
    }

    #[test]
    fn drops_become_the_right_kind() {
        let kind = |pb: &NSPasteboard, paths: Vec<String>| classify(&read_drop(pb, paths, false).raw).unwrap().kind;
        let link: (&str, &[u8]) = ("public.url", b"https://example.com/a.png");
        let link_text: (&str, &[u8]) = ("public.utf8-plain-text", b"https://example.com/a.png");
        assert_eq!(kind(&board(&[link, link_text]), vec![]), Kind::Link);
        assert_eq!(kind(&board(&[link, link_text, ("public.png", PNG)]), vec![]), Kind::Image);
        assert_eq!(kind(&board(&[("public.png", PNG)]), vec![]), Kind::Image);
        assert_eq!(kind(&board(&[("public.utf8-plain-text", b"some words here")]), vec![]), Kind::Text);
        assert_eq!(kind(&board(&[("public.utf8-plain-text", b"/tmp/a.pdf")]), vec!["/tmp/a.pdf".into()]), Kind::File);
    }
}
