//! The last screenshot and the last download. The folders are only read when the user asks.
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use base64::Engine;
use serde::Serialize;

use crate::platform;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LatestFile {
    path: String,
    name: String,
    at: i64,
    thumb: Option<String>,
}

#[derive(Serialize, Default)]
pub struct LatestFiles {
    screenshot: Option<LatestFile>,
    download: Option<LatestFile>,
    /// macOS doesn't let us look in one of the folders.
    blocked: bool,
}

const UNFINISHED: &[&str] = &["crdownload", "download", "part", "partial", "opdownload", "tmp"];

fn home(folder: &str) -> Option<PathBuf> {
    std::env::var_os("HOME").map(|h| PathBuf::from(h).join(folder))
}

fn screenshots_dir() -> Option<PathBuf> {
    platform::screenshot_dir().filter(|d| d.is_dir()).or_else(|| home("Desktop"))
}

fn is_screenshot(path: &Path) -> bool {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    ["Screenshot ", "Screen Shot ", "Screen Recording "].iter().any(|p| name.starts_with(p)) || platform::is_screenshot(path)
}

fn is_finished(path: &Path) -> bool {
    let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase());
    !ext.is_some_and(|e| UNFINISHED.contains(&e.as_str()))
}

fn added_at(path: &Path) -> i64 {
    platform::added_at(path).unwrap_or_else(|| {
        let made = fs::metadata(path).and_then(|m| m.created().or_else(|_| m.modified()));
        made.ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as i64)
    })
}

/// The newest visible file in a folder that passes the test.
fn newest(dir: &Path, wanted: impl Fn(&Path) -> bool) -> std::io::Result<Option<(PathBuf, i64)>> {
    let mut files: Vec<(PathBuf, i64)> = fs::read_dir(dir)?
        .flatten()
        .filter(|e| !e.file_name().to_string_lossy().starts_with('.'))
        .map(|e| (added_at(&e.path()), e.path()))
        .map(|(at, p)| (p, at))
        .collect();
    files.sort_by_key(|(_, at)| std::cmp::Reverse(*at));
    Ok(files.into_iter().find(|(p, _)| wanted(p)))
}

pub fn find() -> LatestFiles {
    let mut out = LatestFiles::default();
    let mut look = |dir: Option<PathBuf>, wanted: fn(&Path) -> bool| {
        let (path, at) = match newest(&dir?, wanted) {
            Ok(found) => found?,
            Err(e) => {
                out.blocked |= e.kind() == ErrorKind::PermissionDenied;
                return None;
            }
        };
        let thumb = platform::file_thumbnail(&path.to_string_lossy(), 128.0);
        Some(LatestFile {
            name: path.file_name()?.to_string_lossy().into_owned(),
            path: path.to_string_lossy().into_owned(),
            at,
            thumb: thumb.map(|(png, _)| format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png))),
        })
    };
    let screenshot = look(screenshots_dir(), is_screenshot);
    let download = look(home("Downloads"), is_finished);
    out.screenshot = screenshot;
    out.download = download;
    out
}

/// The name shown on the card. None when the file is gone or isn't in one of the two folders.
pub fn source_of(path: &str) -> Option<&'static str> {
    let path = Path::new(path);
    if !path.exists() {
        return None;
    }
    if path.parent() == screenshots_dir().as_deref() && is_screenshot(path) {
        Some("Screenshots")
    } else {
        (path.parent() == home("Downloads").as_deref()).then_some("Downloads")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn newest_skips_hidden_and_unfinished_files() {
        let dir = std::env::temp_dir().join(format!("notchboard-latest-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        for name in ["old.pdf", "new.pdf", "half.zip.crdownload", ".DS_Store"] {
            fs::write(dir.join(name), "x").unwrap();
            std::thread::sleep(std::time::Duration::from_millis(1100));
        }
        let found = newest(&dir, is_finished).unwrap().unwrap();
        assert_eq!(found.0.file_name().unwrap(), "new.pdf");
        assert!(found.1 > 1_600_000_000_000);
        assert!(newest(&dir, |_| false).unwrap().is_none());
        fs::remove_dir_all(&dir).unwrap();
        assert!(newest(&dir, is_finished).is_err());
    }

    #[test]
    fn screenshots_are_known_by_name() {
        assert!(is_screenshot(Path::new("/x/Screenshot 2026-12-26 at 10.02.11.png")));
        assert!(!is_screenshot(Path::new("/x/invoice.png")));
    }

    #[test]
    fn only_files_from_the_two_folders() {
        assert!(source_of("/etc/hosts").is_none());
        assert!(source_of("/nope/missing.png").is_none());
    }
}
