use notchboard_core::types::Geometry;
use objc2::rc::autoreleasepool;
use objc2::runtime::AnyObject;
use objc2::MainThreadMarker;
use objc2_app_kit::{NSApplication, NSApplicationActivationOptions, NSApplicationActivationPolicy, NSRunningApplication, NSWorkspace};
use objc2_core_graphics::{CGWindowListCopyWindowInfo, CGWindowListOption};
use objc2_foundation::{NSArray, NSDictionary, NSNumber, NSString};
use tauri::AppHandle;

pub fn frontmost_pid() -> Option<i32> {
    autoreleasepool(|_| unsafe {
        NSWorkspace::sharedWorkspace().frontmostApplication().map(|a| a.processIdentifier())
    })
}

/// Bundle id and name of a running app.
pub fn app_of(pid: i32) -> Option<(String, String)> {
    autoreleasepool(|_| unsafe {
        let a = NSRunningApplication::runningApplicationWithProcessIdentifier(pid)?;
        let b = a.bundleIdentifier()?.to_string();
        let n = a.localizedName().map(|n| n.to_string()).unwrap_or_else(|| b.clone());
        Some((b, n))
    })
}

pub fn is_self_active() -> bool {
    unsafe { NSRunningApplication::currentApplication().isActive() }
}

#[allow(deprecated)]
pub fn activate_self(app: &AppHandle) {
    let _ = app.run_on_main_thread(|| {
        if let Some(mtm) = MainThreadMarker::new() {
            unsafe { NSApplication::sharedApplication(mtm).activateIgnoringOtherApps(true) };
        }
    });
}

#[allow(deprecated)]
pub fn activate_pid(pid: i32) -> bool {
    autoreleasepool(|_| unsafe {
        NSRunningApplication::runningApplicationWithProcessIdentifier(pid)
            .map(|a| a.activateWithOptions(NSApplicationActivationOptions::ActivateIgnoringOtherApps))
            .unwrap_or(false)
    })
}

/// TIFF data of a running app's icon.
pub fn app_icon(bundle: &str) -> Option<Vec<u8>> {
    autoreleasepool(|_| unsafe {
        let apps = NSRunningApplication::runningApplicationsWithBundleIdentifier(&NSString::from_str(bundle));
        let app = apps.iter().next()?;
        let icon = app.icon()?;
        icon.TIFFRepresentation().map(|d| d.to_vec())
    })
}

/// Regular (Dock) apps currently running: (bundle id, name).
pub fn running_apps() -> Vec<(String, String)> {
    autoreleasepool(|_| unsafe {
        NSWorkspace::sharedWorkspace()
            .runningApplications()
            .iter()
            .filter(|a| a.activationPolicy() == NSApplicationActivationPolicy::Regular)
            .filter_map(|a| {
                let b = a.bundleIdentifier()?.to_string();
                let n = a.localizedName().map(|n| n.to_string()).unwrap_or_else(|| b.clone());
                Some((b, n))
            })
            .collect()
    })
}

/// True when the frontmost app has a normal-layer window covering the whole screen (fullscreen video, game, app).
pub fn frontmost_is_fullscreen(g: &Geometry) -> bool {
    let Some(pid) = frontmost_pid() else { return false };
    if pid as u32 == std::process::id() {
        return false;
    }
    autoreleasepool(|_| unsafe {
        let Some(list) = CGWindowListCopyWindowInfo(
            CGWindowListOption::OptionOnScreenOnly | CGWindowListOption::ExcludeDesktopElements,
            0,
        ) else {
            return false;
        };
        // CFArray of CFDictionary is toll-free bridged to NSArray of NSDictionary.
        let windows: &NSArray<NSDictionary<NSString, AnyObject>> = &*((&*list) as *const _ as *const NSArray<NSDictionary<NSString, AnyObject>>);
        let key = |k: &str| NSString::from_str(k);
        let num = |d: &NSDictionary<NSString, AnyObject>, k: &str| -> Option<f64> {
            let o = d.objectForKey(&key(k))?;
            let n: &NSNumber = &*((&*o) as *const AnyObject as *const NSNumber);
            Some(n.as_f64())
        };
        for w in windows.iter() {
            if num(&w, "kCGWindowOwnerPID") != Some(pid as f64) || num(&w, "kCGWindowLayer") != Some(0.0) {
                continue;
            }
            let Some(b) = w.objectForKey(&key("kCGWindowBounds")) else { continue };
            let b: &NSDictionary<NSString, AnyObject> = &*((&*b) as *const AnyObject as *const NSDictionary<NSString, AnyObject>);
            let (Some(x), Some(y), Some(wd), Some(ht)) = (num(b, "X"), num(b, "Y"), num(b, "Width"), num(b, "Height")) else {
                continue;
            };
            let covers = (x - g.screen_x).abs() < 1.0
                && (y - g.screen_y).abs() < 1.0
                && wd >= g.screen_w - 1.0
                && ht >= g.screen_h - 1.0;
            if covers {
                return true;
            }
        }
        false
    })
}
