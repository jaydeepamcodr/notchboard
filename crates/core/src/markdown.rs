use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};

use crate::types::Kind;

pub fn expand_home(p: &str) -> PathBuf {
    if let Some(rest) = p.strip_prefix("~/") {
        if let Some(home) = std::env::var_os("HOME") {
            return Path::new(&home).join(rest);
        }
    }
    PathBuf::from(p)
}

/// One Markdown list entry, e.g. `- [ ] call bank  (2026-12-25 14:30) #work`.
pub fn line(kind: Kind, text: &str, tags: &[String], stamp: &str) -> String {
    let mut lines = text.lines();
    let first = lines.next().unwrap_or_default();
    let head = match kind {
        Kind::Task => format!("- [ ] {first}"),
        Kind::Link => format!("- <{first}>"),
        _ => format!("- {first}"),
    };
    let tags: String = tags.iter().map(|t| format!(" #{t}")).collect();
    let mut out = format!("{head}  ({stamp}){tags}\n");
    for l in lines {
        out.push_str("  ");
        out.push_str(l);
        out.push('\n');
    }
    out
}

pub fn append(path: &Path, entry: &str) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let mut f = OpenOptions::new().create(true).append(true).open(path)?;
    f.write_all(entry.as_bytes())
}

pub fn stamp_now() -> String {
    chrono::Local::now().format("%Y-%m-%d %H:%M").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats() {
        assert_eq!(line(Kind::Task, "call bank", &[], "2026-12-25 14:30"), "- [ ] call bank  (2026-12-25 14:30)\n");
        assert_eq!(line(Kind::Note, "idea", &["app".into()], "S"), "- idea  (S) #app\n");
        assert_eq!(line(Kind::Link, "https://x.com", &[], "S"), "- <https://x.com>  (S)\n");
        assert_eq!(line(Kind::Note, "list\nmilk", &[], "S"), "- list  (S)\n  milk\n");
    }

    #[test]
    fn appends_and_creates() {
        let dir = std::env::temp_dir().join(format!("nb-md-{}", uuid::Uuid::new_v4()));
        let f = dir.join("sub/notes.md");
        append(&f, "- a\n").unwrap();
        append(&f, "- b\n").unwrap();
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "- a\n- b\n");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn expands_home() {
        std::env::set_var("HOME", "/Users/me");
        assert_eq!(expand_home("~/Documents/x.md"), PathBuf::from("/Users/me/Documents/x.md"));
        assert_eq!(expand_home("/abs.md"), PathBuf::from("/abs.md"));
    }
}
