use objc2::MainThreadMarker;
use objc2_app_kit::{NSHapticFeedbackManager, NSHapticFeedbackPattern, NSHapticFeedbackPerformanceTime, NSHapticFeedbackPerformer, NSSound};
use objc2_foundation::NSString;
use tauri::AppHandle;

/// Trackpad tick and/or a system sound ("Pop", "Tink").
pub fn feedback(app: &AppHandle, haptic: bool, sound: Option<&'static str>) {
    let _ = app.run_on_main_thread(move || {
        if MainThreadMarker::new().is_none() {
            return;
        }
        unsafe {
            if haptic {
                NSHapticFeedbackManager::defaultPerformer().performFeedbackPattern_performanceTime(
                    NSHapticFeedbackPattern::Alignment,
                    NSHapticFeedbackPerformanceTime::Now,
                );
            }
            if let Some(name) = sound {
                if let Some(s) = NSSound::soundNamed(&NSString::from_str(name)) {
                    s.play();
                }
            }
        }
    });
}
