use std::net::{IpAddr, SocketAddr, ToSocketAddrs};
use std::sync::LazyLock;
use std::time::Duration;

use notchboard_core::{net, now_ms};
use regex::Regex;
use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use reqwest::{redirect, Client, Url};
use tauri::{AppHandle, Emitter, Manager};

use crate::state::AppState;

static TITLE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?is)<title[^>]*>(.*?)</title>").unwrap());

const MAX_PAGE: usize = 512 * 1024;
const MAX_REDIRECTS: usize = 5;

/// Finds only addresses on the internet, so a link can never reach this Mac or the local network.
struct PublicOnly;

impl Resolve for PublicOnly {
    fn resolve(&self, name: Name) -> Resolving {
        let host = name.as_str().to_string();
        Box::pin(async move {
            let found = tauri::async_runtime::spawn_blocking(move || (host.as_str(), 0).to_socket_addrs().map(|a| a.collect::<Vec<_>>())).await??;
            let public: Vec<SocketAddr> = found.into_iter().filter(|a| net::is_public(a.ip())).collect();
            if public.is_empty() {
                return Err("not on the internet".into());
            }
            Ok(Box::new(public.into_iter()) as Addrs)
        })
    }
}

/// Addresses written as numbers never go through `PublicOnly`.
fn allowed(url: &Url) -> bool {
    let host = url.host_str().unwrap_or_default().trim_matches(['[', ']']);
    matches!(url.scheme(), "http" | "https") && host.parse::<IpAddr>().map_or(!host.is_empty(), net::is_public)
}

fn client() -> reqwest::Result<Client> {
    Client::builder()
        .timeout(Duration::from_secs(6))
        .no_proxy()
        .dns_resolver(PublicOnly)
        .redirect(redirect::Policy::custom(|a| {
            if a.previous().len() > MAX_REDIRECTS || !allowed(a.url()) { a.stop() } else { a.follow() }
        }))
        .build()
}

/// The start of a web page, never more than `MAX_PAGE`.
async fn read_page(url: &str) -> Option<String> {
    let url = Url::parse(url).ok().filter(allowed)?;
    let mut resp = client().ok()?.get(url).header("User-Agent", "Mozilla/5.0 (Macintosh) Notchboard").send().await.ok()?;
    let html = resp.headers().get("content-type").and_then(|t| t.to_str().ok()).is_some_and(|t| t.contains("html"));
    if !resp.status().is_success() || !html {
        return None;
    }
    let mut body = Vec::new();
    while let Some(chunk) = resp.chunk().await.ok()? {
        body.extend_from_slice(&chunk[..chunk.len().min(MAX_PAGE - body.len())]);
        if body.len() >= MAX_PAGE {
            break;
        }
    }
    Some(String::from_utf8_lossy(&body).into_owned())
}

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
        let _ = app.state::<AppState>().store().tally("titles", now_ms());
        let Some(head) = read_page(&url).await else { return };
        if let Some(t) = TITLE.captures(&head).map(|c| unescape(&c[1])).filter(|t| !t.is_empty()) {
            let t: String = t.chars().take(200).collect();
            let state = app.state::<AppState>();
            if state.store().set_title(&id, &t).is_ok() {
                let _ = app.emit("items:changed", ());
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_to_this_mac_are_refused() {
        for url in ["http://127.0.0.1:8080/", "http://192.168.1.1/", "http://[::1]/", "http://2130706433/", "http://0x7f.1/", "file:///etc/passwd", "http://169.254.169.254/latest"] {
            assert!(!allowed(&Url::parse(url).unwrap()), "{url}");
        }
        assert!(allowed(&Url::parse("https://github.com/tauri-apps").unwrap()));
    }

    #[test]
    fn names_that_lead_to_this_mac_are_refused() {
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        server.set_nonblocking(true).unwrap();
        let url = format!("http://localhost:{}/", server.local_addr().unwrap().port());
        assert!(tauri::async_runtime::block_on(read_page(&url)).is_none());
        assert!(server.accept().is_err());
    }
}
