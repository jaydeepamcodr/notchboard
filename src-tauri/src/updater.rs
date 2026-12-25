use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::UpdaterExt;

use crate::state::AppState;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub available: bool,
    pub version: Option<String>,
    pub notes: Option<String>,
}

pub async fn check(app: &AppHandle) -> Result<UpdateInfo, String> {
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    Ok(match update {
        Some(u) => UpdateInfo { available: true, version: Some(u.version.clone()), notes: u.body.clone() },
        None => UpdateInfo { available: false, version: None, notes: None },
    })
}

pub async fn install(app: &AppHandle) -> Result<(), String> {
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    let Some(u) = update else { return Err("No update available.".into()) };
    u.download_and_install(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    app.restart();
}

/// Check once after launch and then daily, when enabled.
pub fn auto_check(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio_sleep(Duration::from_secs(60)).await;
        loop {
            if app.state::<AppState>().settings().general.auto_check_updates {
                if let Ok(info) = check(&app).await {
                    if info.available {
                        let _ = app.emit("update:available", info);
                    }
                }
            }
            tokio_sleep(Duration::from_secs(24 * 60 * 60)).await;
        }
    });
}

async fn tokio_sleep(d: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(d)).await;
}
