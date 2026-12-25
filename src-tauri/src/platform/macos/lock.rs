use std::sync::mpsc;

use block2::RcBlock;
use objc2::rc::autoreleasepool;
use objc2::runtime::Bool;
use objc2_core_foundation::{CFBoolean, CFDictionary, CFString, CFType};
use objc2_core_graphics::{CGEventSource, CGEventSourceStateID, CGEventType, CGSessionCopyCurrentDictionary};
use objc2_foundation::{NSError, NSString};
use objc2_local_authentication::{LAContext, LAPolicy};

const NO_PASSWORD_SET: isize = -5;
/// macOS or the app took the window away; nobody was refused.
const INTERRUPTED: [isize; 2] = [-4, -9];

/// False on a Mac that anyone can open.
pub fn has_password() -> bool {
    autoreleasepool(|_| {
        let context = unsafe { LAContext::new() };
        !unsafe { context.canEvaluatePolicy_error(LAPolicy::DeviceOwnerAuthentication) }.is_err_and(|e| e.code() == NO_PASSWORD_SET)
    })
}

/// Seconds since the last key press, click or mouse move.
pub fn idle_seconds() -> f64 {
    CGEventSource::seconds_since_last_event_type(CGEventSourceStateID::CombinedSessionState, CGEventType(u32::MAX))
}

/// Touch ID, Apple Watch or the Mac password. Fails with "refused" (or closed) or "interrupted". Waits for the answer, so never call it on the main thread.
pub fn authenticate(reason: &str) -> Result<(), String> {
    autoreleasepool(|_| {
        let context = unsafe { LAContext::new() };
        let policy = LAPolicy::DeviceOwnerAuthentication;
        if let Err(e) = unsafe { context.canEvaluatePolicy_error(policy) } {
            // A Mac without a password has nothing to ask for, and must not be locked out.
            return if e.code() == NO_PASSWORD_SET { Ok(()) } else { Err(e.localizedDescription().to_string()) };
        }
        let (tx, rx) = mpsc::channel();
        let reply = RcBlock::new(move |ok: Bool, e: *mut NSError| {
            let code = unsafe { e.as_ref() }.map_or(0, |e| e.code());
            let _ = tx.send(match ok.as_bool() {
                true => Ok(()),
                false if INTERRUPTED.contains(&code) => Err("interrupted".to_string()),
                false => Err("refused".to_string()),
            });
        });
        unsafe { context.evaluatePolicy_localizedReason_reply(policy, &NSString::from_str(reason), &reply) };
        rx.recv().unwrap_or(Err("interrupted".into()))
    })
}

/// The Mac shows its lock screen.
pub fn screen_locked() -> bool {
    let Some(info) = CGSessionCopyCurrentDictionary() else { return false };
    let info: &CFDictionary<CFString, CFType> = unsafe { info.cast_unchecked() };
    info.get(&CFString::from_static_str("CGSSessionScreenIsLocked"))
        .and_then(|v| v.downcast::<CFBoolean>().ok())
        .is_some_and(|b| b.as_bool())
}

#[cfg(test)]
mod tests {
    #[test]
    fn screen_state_can_be_read() {
        super::screen_locked();
        super::has_password();
        assert!(super::idle_seconds() >= 0.0);
    }
}
