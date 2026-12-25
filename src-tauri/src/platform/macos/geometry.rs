use std::sync::atomic::{AtomicU64, Ordering};

use notchboard_core::types::Geometry;
use objc2::MainThreadMarker;
use objc2_app_kit::{NSEvent, NSPasteboard, NSPasteboardNameDrag, NSScreen};

/// Height of the menu-bar screen, needed to flip AppKit's bottom-left y axis. Updated on the main thread.
static PRIMARY_H: AtomicU64 = AtomicU64::new(0);

fn primary_h() -> f64 {
    f64::from_bits(PRIMARY_H.load(Ordering::Relaxed))
}

/// Mouse position in top-left logical coordinates (same space as Tauri window positions).
pub fn mouse_location() -> (f64, f64) {
    let p = unsafe { NSEvent::mouseLocation() };
    (p.x, primary_h() - p.y)
}

/// Whether the mouse button is down, and a counter that goes up each time a drag starts anywhere.
pub fn drag_state() -> (bool, isize) {
    unsafe {
        let pressed = NSEvent::pressedMouseButtons() & 1 == 1;
        (pressed, NSPasteboard::pasteboardWithName(NSPasteboardNameDrag).changeCount())
    }
}

/// Pick the screen for the notch window and measure it. Main thread only.
/// `mode`: "builtin" (notched screen, else menu-bar screen), "main" (menu-bar screen), "all" (screen under the mouse).
pub fn compute_geometry(mode: &str, mouse: Option<(f64, f64)>) -> Option<Geometry> {
    let mtm = MainThreadMarker::new()?;
    let screens = NSScreen::screens(mtm);
    let primary = screens.iter().next()?;
    let ph = primary.frame().size.height;
    PRIMARY_H.store(ph.to_bits(), Ordering::Relaxed);

    let top_left = |s: &NSScreen| {
        let f = s.frame();
        (f.origin.x, ph - (f.origin.y + f.size.height), f.size.width, f.size.height)
    };

    let screen = match mode {
        "all" => mouse
            .and_then(|(mx, my)| {
                screens.iter().find(|s| {
                    let (x, y, w, h) = top_left(s);
                    mx >= x && mx < x + w && my >= y && my < y + h
                })
            })
            .unwrap_or_else(|| primary.clone()),
        "main" => primary.clone(),
        _ => screens
            .iter()
            .find(|s| unsafe { s.safeAreaInsets() }.top > 0.0)
            .unwrap_or_else(|| primary.clone()),
    };

    let (x, y, w, h) = top_left(&screen);
    let insets = unsafe { screen.safeAreaInsets() };
    let notch = if insets.top > 0.0 {
        let left = unsafe { screen.auxiliaryTopLeftArea() };
        let right = unsafe { screen.auxiliaryTopRightArea() };
        Some((left.size.width, w - left.size.width - right.size.width, insets.top))
    } else {
        None
    };
    Some(Geometry::for_screen(x, y, w, h, notch, screen.backingScaleFactor()))
}
