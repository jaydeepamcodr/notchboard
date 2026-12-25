use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior};
use tauri::WebviewWindow;

/// NSMainMenuWindowLevel; Tauri's always-on-top uses the floating level, which is below the menu bar.
const MAIN_MENU_WINDOW_LEVEL: isize = 24;

pub fn setup_notch_window(window: &WebviewWindow) {
    let Ok(ptr) = window.ns_window() else {
        log::error!("notch window has no NSWindow");
        return;
    };
    let ns: &NSWindow = unsafe { &*(ptr as *const NSWindow) };
    unsafe {
        ns.setLevel(MAIN_MENU_WINDOW_LEVEL + 1);
        ns.setCollectionBehavior(
            NSWindowCollectionBehavior::CanJoinAllSpaces
                | NSWindowCollectionBehavior::Stationary
                | NSWindowCollectionBehavior::FullScreenAuxiliary
                | NSWindowCollectionBehavior::IgnoresCycle,
        );
        ns.setHidesOnDeactivate(false);
        ns.setHasShadow(false);
    }
}
