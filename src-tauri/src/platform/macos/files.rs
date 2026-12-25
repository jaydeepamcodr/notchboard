use std::ffi::CString;
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};

use objc2::rc::autoreleasepool;
use objc2::AnyThread;
use objc2_foundation::{NSDate, NSString, NSURLAddedToDirectoryDateKey, NSUserDefaults, NSURL};

/// macOS marks every screenshot and screen recording it makes, whatever the file is called.
pub fn is_screenshot(path: &Path) -> bool {
    let Ok(path) = CString::new(path.as_os_str().as_bytes()) else { return false };
    let mark = c"com.apple.metadata:kMDItemIsScreenCapture";
    unsafe { libc::getxattr(path.as_ptr(), mark.as_ptr(), std::ptr::null_mut(), 0, 0, 0) > 0 }
}

/// Where the user saves screenshots, if they changed it.
pub fn screenshot_dir() -> Option<PathBuf> {
    autoreleasepool(|_| unsafe {
        let prefs = NSUserDefaults::initWithSuiteName(NSUserDefaults::alloc(), Some(&NSString::from_str("com.apple.screencapture")))?;
        let dir = prefs.stringForKey(&NSString::from_str("location"))?.to_string();
        Some(notchboard_core::markdown::expand_home(&dir))
    })
}

/// When a file arrived in its folder, in ms.
pub fn added_at(path: &Path) -> Option<i64> {
    autoreleasepool(|_| unsafe {
        let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
        let mut value = None;
        url.getResourceValue_forKey_error(&mut value, NSURLAddedToDirectoryDateKey).ok()?;
        let date = value?.downcast::<NSDate>().ok()?;
        Some((date.timeIntervalSince1970() * 1000.0) as i64)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_screenshot_mark_and_the_date() {
        let path = std::env::temp_dir().join(format!("notchboard-shot-{}.png", std::process::id()));
        std::fs::write(&path, "x").unwrap();
        assert!(!is_screenshot(&path));
        let ok = std::process::Command::new("xattr").args(["-w", "com.apple.metadata:kMDItemIsScreenCapture", "1"]).arg(&path).status().unwrap();
        assert!(ok.success() && is_screenshot(&path));
        assert!(added_at(&path).is_some_and(|at| (notchboard_core::now_ms() - at).abs() < 60_000));
        std::fs::remove_file(&path).unwrap();
        assert!(!is_screenshot(&path));
    }
}
