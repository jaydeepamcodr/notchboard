use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::platform;

pub fn open_settings(app: &AppHandle, tab: Option<&str>) {
    let tab = tab.unwrap_or("general");
    if let Some(w) = app.get_webview_window("settings") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        let _ = app.emit_to("settings", "settings:tab", tab);
    } else {
        let url = WebviewUrl::App(format!("index.html#/settings/{tab}").into());
        let built = WebviewWindowBuilder::new(app, "settings", url)
            .title("Notchboard Settings")
            .inner_size(800.0, 580.0)
            .min_inner_size(720.0, 500.0)
            .center()
            .focused(true)
            .build();
        if let Err(e) = built {
            log::error!("could not open settings: {e}");
        }
    }
    platform::activate_self(app);
}

pub fn open_onboarding(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("onboarding") {
        let _ = w.set_focus();
        return;
    }
    let built = WebviewWindowBuilder::new(app, "onboarding", WebviewUrl::App("index.html#/onboarding".into()))
        .title("Welcome to Notchboard")
        .inner_size(600.0, 500.0)
        .resizable(false)
        .center()
        .focused(true)
        .build();
    if let Err(e) = built {
        log::error!("could not open onboarding: {e}");
    }
    platform::activate_self(app);
}
