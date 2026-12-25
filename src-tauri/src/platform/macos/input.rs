use std::thread;
use std::time::{Duration, Instant};

use objc2_core_graphics::{
    CGEvent, CGEventSource, CGEventSourceStateID, CGEventFlags, CGEventTapLocation, CGPreflightPostEventAccess, CGRequestPostEventAccess,
};

/// kVK_ANSI_V
const KEY_V: u16 = 9;

/// Whether we may send key presses to other apps (Accessibility permission).
pub fn can_post_events() -> bool {
    CGPreflightPostEventAccess()
}

/// Shows the system prompt / adds the app to the Accessibility list.
pub fn request_post_events() -> bool {
    CGRequestPostEventAccess()
}

/// Give the user a moment to let go of the shortcut keys, so they don't mix with the ⌘V we send.
pub fn wait_for_modifiers() {
    let held = CGEventFlags::MaskAlternate | CGEventFlags::MaskShift | CGEventFlags::MaskControl | CGEventFlags::MaskCommand;
    let start = Instant::now();
    while start.elapsed() < Duration::from_millis(700)
        && CGEventSource::flags_state(CGEventSourceStateID::HIDSystemState).intersects(held)
    {
        thread::sleep(Duration::from_millis(20));
    }
}

/// Press ⌘V in the frontmost app.
pub fn post_cmd_v() {
    for down in [true, false] {
        let event = CGEvent::new_keyboard_event(None, KEY_V, down);
        CGEvent::set_flags(event.as_deref(), CGEventFlags::MaskCommand);
        CGEvent::post(CGEventTapLocation::HIDEventTap, event.as_deref());
    }
}
