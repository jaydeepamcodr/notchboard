//! Pro licences via LemonSqueezy's licence API. The record lives in the Keychain.
use std::time::Duration;

use notchboard_core::license::{self, LicenseRecord, LicenseStatus};
use notchboard_core::now_ms;
use serde::Deserialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::platform;
use crate::state::AppState;

const API: &str = "https://api.lemonsqueezy.com/v1/licenses";
const ACCOUNT: &str = "license";
/// Set this to your LemonSqueezy product id before launch so keys for other products are rejected.
const EXPECTED_PRODUCT_ID: Option<u64> = None;
pub const BUY_URL: &str = "https://notchboard.lemonsqueezy.com/";

#[derive(Deserialize, Default)]
struct Resp {
    activated: Option<bool>,
    valid: Option<bool>,
    deactivated: Option<bool>,
    error: Option<String>,
    license_key: Option<LicenseKey>,
    instance: Option<Instance>,
    meta: Option<Meta>,
}

#[derive(Deserialize)]
struct LicenseKey {
    status: String,
}

#[derive(Deserialize)]
struct Instance {
    id: String,
}

#[derive(Deserialize)]
struct Meta {
    customer_email: Option<String>,
    product_name: Option<String>,
    product_id: Option<u64>,
}

async fn post(app: &AppHandle, endpoint: &str, form: &[(&str, &str)]) -> Result<Resp, String> {
    let client = reqwest::Client::builder().timeout(Duration::from_secs(15)).build().map_err(|e| e.to_string())?;
    let _ = app.state::<AppState>().store().tally("licence", now_ms());
    let resp = client
        .post(format!("{API}/{endpoint}"))
        .header("Accept", "application/json")
        .form(form)
        .send()
        .await
        .map_err(|_| "Could not reach the licence server. Check your internet connection.".to_string())?;
    resp.json::<Resp>().await.map_err(|e| format!("Unexpected licence server response: {e}"))
}

pub fn load_record() -> Option<LicenseRecord> {
    let bytes = platform::secret_get(ACCOUNT).ok().flatten()?;
    serde_json::from_slice(&bytes).ok()
}

fn save_record(rec: Option<&LicenseRecord>) -> Result<(), String> {
    match rec {
        Some(r) => platform::secret_set(ACCOUNT, &serde_json::to_vec(r).map_err(|e| e.to_string())?),
        None => {
            platform::secret_delete(ACCOUNT);
            Ok(())
        }
    }
}

pub fn status(app: &AppHandle) -> LicenseStatus {
    let state = app.state::<AppState>();
    let rec = state.license.read().unwrap().clone();
    license::status(rec.as_ref(), now_ms(), state.dev_pro)
}

fn changed(app: &AppHandle) {
    crate::settings::reclamp(app);
    crate::tray::refresh(app);
    let _ = app.emit("license:changed", status(app));
}

pub async fn activate(app: &AppHandle, key: &str) -> Result<LicenseStatus, String> {
    let key = key.trim();
    if key.is_empty() {
        return Err("Enter your licence key.".into());
    }
    let r = post(app, "activate", &[("license_key", key), ("instance_name", "Notchboard (Mac)")]).await?;
    if r.activated != Some(true) {
        return Err(r.error.unwrap_or_else(|| "This licence key could not be activated.".into()));
    }
    if let (Some(expected), Some(meta)) = (EXPECTED_PRODUCT_ID, r.meta.as_ref()) {
        if meta.product_id != Some(expected) {
            return Err("This key is for a different product.".into());
        }
    }
    let rec = LicenseRecord {
        key: key.to_string(),
        instance_id: r.instance.map(|i| i.id).unwrap_or_default(),
        email: r.meta.as_ref().and_then(|m| m.customer_email.clone()),
        product: r.meta.as_ref().and_then(|m| m.product_name.clone()),
        status: r.license_key.map(|k| k.status).unwrap_or_else(|| "active".into()),
        last_ok_at: now_ms(),
    };
    save_record(Some(&rec))?;
    *app.state::<AppState>().license.write().unwrap() = Some(rec);
    turn_on_pro_defaults(app);
    changed(app);
    Ok(status(app))
}

/// Free plans store these as off; switch the main Pro features on the moment a key is activated.
fn turn_on_pro_defaults(app: &AppHandle) {
    let state = app.state::<AppState>();
    let mut s = state.settings();
    s.history.collections = true;
    if s.history.max_items == notchboard_core::settings::FREE_MAX_ITEMS {
        s.history.max_items = 500;
    }
    *state.settings.write().unwrap() = s;
}

pub async fn deactivate(app: &AppHandle) -> Result<LicenseStatus, String> {
    let rec = app.state::<AppState>().license.read().unwrap().clone();
    if let Some(r) = rec {
        let res = post(app, "deactivate", &[("license_key", &r.key), ("instance_id", &r.instance_id)]).await?;
        if res.deactivated != Some(true) {
            log::warn!("deactivate: {:?}", res.error);
        }
    }
    save_record(None)?;
    *app.state::<AppState>().license.write().unwrap() = None;
    changed(app);
    Ok(status(app))
}

/// Re-check the key once a week. Network errors keep the current state (30-day offline grace).
pub fn revalidate_if_needed(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let rec = app.state::<AppState>().license.read().unwrap().clone();
        let Some(mut rec) = rec else { return };
        if !rec.needs_revalidation(now_ms()) {
            return;
        }
        let Ok(r) = post(&app, "validate", &[("license_key", &rec.key), ("instance_id", &rec.instance_id)]).await else {
            return;
        };
        if r.valid == Some(true) {
            rec.last_ok_at = now_ms();
            rec.status = r.license_key.map(|k| k.status).unwrap_or_else(|| "active".into());
        } else {
            rec.status = "invalid".into();
        }
        let _ = save_record(Some(&rec));
        *app.state::<AppState>().license.write().unwrap() = Some(rec);
        changed(&app);
    });
}
