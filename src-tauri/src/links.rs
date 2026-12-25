use std::sync::LazyLock;
use std::time::Duration;

use regex::Regex;
use tauri::{AppHandle, Emitter, Manager};

use crate::state::AppState;

static TITLE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?is)<title[^>]*>(.*?)</title>").unwrap());

fn unescape(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&#x27;", "'")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Fetch a link's page title in the background (only when the user enabled it).
pub fn fetch_title(app: AppHandle, id: String) {
    tauri::async_runtime::spawn(async move {
        let url = {
            let state = app.state::<AppState>();
            let store = state.store();
            match store.get_full(&id) {
                Ok(Some(f)) => f.text,
                _ => None,
            }
        };
        let Some(url) = url else { return };
        let Ok(client) = reqwest::Client::builder().timeout(Duration::from_secs(6)).build() else { return };
        let Ok(resp) = client.get(&url).header("User-Agent", "Mozilla/5.0 (Macintosh) Notchboard").send().await else {
            return;
        };
        let Ok(body) = resp.text().await else { return };
        let head: String = body.chars().take(200_000).collect();
        if let Some(t) = TITLE.captures(&head).map(|c| unescape(&c[1])).filter(|t| !t.is_empty()) {
            let t: String = t.chars().take(200).collect();
            let state = app.state::<AppState>();
            if state.store().set_title(&id, &t).is_ok() {
                let _ = app.emit("items:changed", ());
            }
        }
    });
}
