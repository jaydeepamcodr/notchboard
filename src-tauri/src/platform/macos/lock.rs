use std::sync::mpsc;

use block2::RcBlock;
use objc2::rc::autoreleasepool;
use objc2::runtime::Bool;
use objc2_core_foundation::{CFBoolean, CFDictionary, CFString, CFType};
use objc2_core_graphics::CGSessionCopyCurrentDictionary;
use objc2_foundation::{NSError, NSString};
use objc2_local_authentication::{LAContext, LAPolicy};

const NO_PASSWORD_SET: isize = -5;

/// Touch ID, Apple Watch or the Mac password. Waits for the answer, so never call it on the main thread.
pub fn authenticate(reason: &str) -> Result<(), String> {
    autoreleasepool(|_| {
        let context = unsafe { LAContext::new() };
        let policy = LAPolicy::DeviceOwnerAuthentication;
        if let Err(e) = unsafe { context.canEvaluatePolicy_error(policy) } {
            // A Mac without a password has nothing to ask for, and must not be locked out.
            return if e.code() == NO_PASSWORD_SET { Ok(()) } else { Err(e.localizedDescription().to_string()) };
        }
        let (tx, rx) = mpsc::channel();
        let reply = RcBlock::new(move |ok: Bool, _: *mut NSError| {
            let _ = tx.send(ok.as_bool());
        });
        unsafe { context.evaluatePolicy_localizedReason_reply(policy, &NSString::from_str(reason), &reply) };
        if rx.recv().unwrap_or(false) { Ok(()) } else { Err("cancelled".into()) }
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
    }
}
