use objc2_core_graphics::{
    CGEvent, CGEventFlags, CGEventTapLocation, CGPreflightPostEventAccess, CGRequestPostEventAccess,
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

/// Press ⌘V in the frontmost app.
pub fn post_cmd_v() {
    for down in [true, false] {
        let event = CGEvent::new_keyboard_event(None, KEY_V, down);
        CGEvent::set_flags(event.as_deref(), CGEventFlags::MaskCommand);
        CGEvent::post(CGEventTapLocation::HIDEventTap, event.as_deref());
    }
}
