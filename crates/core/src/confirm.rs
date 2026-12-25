use std::path::Path;

use crate::classify::{line_count, Classified};
use crate::settings::Settings;
use crate::text;
use crate::types::{ConfirmKind, ConfirmPayload, Kind};

pub const PREVIEW_LEN: usize = 40;

fn file_name(p: &str) -> String {
    Path::new(p)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| p.to_string())
}

pub fn for_item(c: &Classified, s: &Settings, source_name: Option<&str>, source_bundle: Option<&str>) -> ConfirmPayload {
    let (label, preview) = match c.kind {
        Kind::Text => {
            let t = c.text.as_deref().unwrap_or_default();
            (format!("Text copied ({} chars)", text::char_count(t)), Some(text::preview(t, PREVIEW_LEN)))
        }
        Kind::Link => {
            let url = c.text.as_deref().unwrap_or_default();
            let rest = url.split_once("://").map(|(_, r)| r).unwrap_or(url);
            let rest = rest.trim_start_matches("www.").trim_end_matches('/');
            ("Link copied".to_string(), Some(text::truncate_middle(rest, PREVIEW_LEN)))
        }
        Kind::Image => {
            let p = c.image.map(|i| format!("{}×{}", i.width, i.height));
            ("Image copied".to_string(), p)
        }
        Kind::File => {
            if c.files.len() == 1 {
                ("File copied".to_string(), Some(text::truncate_middle(&file_name(&c.files[0]), PREVIEW_LEN)))
            } else {
                (format!("{} files copied", c.files.len()), None)
            }
        }
        Kind::Color => ("Color copied".to_string(), c.text.clone()),
        Kind::Code => {
            let n = line_count(c);
            let first = c.text.as_deref().unwrap_or_default().lines().find(|l| !l.trim().is_empty()).unwrap_or_default();
            let label = if n > 1 { format!("Code copied · {n} lines") } else { "Code copied".to_string() };
            (label, Some(text::preview(first, PREVIEW_LEN)))
        }
        Kind::Reply => ("Reply saved".to_string(), None),
        Kind::Note => ("Note saved".to_string(), c.text.as_deref().map(|t| text::preview(t, PREVIEW_LEN))),
        Kind::Task => ("Task saved".to_string(), c.text.as_deref().map(|t| text::preview(t, PREVIEW_LEN))),
    };
    ConfirmPayload {
        kind: c.kind.into(),
        label,
        preview: if s.confirm.show_preview { preview } else { None },
        hex: c.hex.clone(),
        source_name: s.confirm.show_source_icon.then(|| source_name.map(str::to_string)).flatten(),
        source_bundle: s.confirm.show_source_icon.then(|| source_bundle.map(str::to_string)).flatten(),
        clears_in: None,
    }
}

pub fn sensitive(s: &Settings) -> ConfirmPayload {
    let clears_in = s.privacy.auto_clear.then_some(s.privacy.auto_clear_sec);
    ConfirmPayload {
        kind: ConfirmKind::Sensitive,
        label: "Sensitive copied".to_string(),
        preview: Some(match clears_in {
            Some(n) => format!("clears in {n}s"),
            None => "not saved".to_string(),
        }),
        hex: None,
        source_name: None,
        source_bundle: None,
        clears_in,
    }
}

pub fn simple(kind: ConfirmKind, label: &str, preview: Option<String>) -> ConfirmPayload {
    ConfirmPayload { kind, label: label.to_string(), preview, hex: None, source_name: None, source_bundle: None, clears_in: None }
}

pub fn cleared() -> ConfirmPayload {
    ConfirmPayload {
        kind: ConfirmKind::Cleared,
        label: "Clipboard cleared".to_string(),
        preview: None,
        hex: None,
        source_name: None,
        source_bundle: None,
        clears_in: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::classify::classify;
    use crate::types::{ImageInfo, RawClip};

    fn confirm_for(raw: RawClip) -> ConfirmPayload {
        for_item(&classify(&raw).unwrap(), &Settings::default(), Some("Safari"), Some("com.apple.Safari"))
    }

    #[test]
    fn labels() {
        let p = confirm_for(RawClip { text: Some("hello  world".into()), ..Default::default() });
        assert_eq!(p.label, "Text copied (12 chars)");
        assert_eq!(p.preview.as_deref(), Some("hello world"));
        assert_eq!(p.source_name.as_deref(), Some("Safari"));

        let p = confirm_for(RawClip { text: Some("https://www.github.com/abc/".into()), ..Default::default() });
        assert_eq!(p.label, "Link copied");
        assert_eq!(p.preview.as_deref(), Some("github.com/abc"));

        let p = confirm_for(RawClip { image: Some(ImageInfo { width: 1200, height: 800, bytes: 1 }), ..Default::default() });
        assert_eq!(p.preview.as_deref(), Some("1200×800"));

        let p = confirm_for(RawClip { files: vec!["/a/b.pdf".into(), "/a/c.pdf".into(), "/a/d.pdf".into()], ..Default::default() });
        assert_eq!(p.label, "3 files copied");

        let p = confirm_for(RawClip { files: vec!["/Users/me/Report final.pdf".into()], ..Default::default() });
        assert_eq!(p.preview.as_deref(), Some("Report final.pdf"));
    }

    #[test]
    fn preview_and_source_can_be_hidden() {
        let mut s = Settings::default();
        s.confirm.show_preview = false;
        s.confirm.show_source_icon = false;
        let c = classify(&RawClip { text: Some("abc".into()), ..Default::default() }).unwrap();
        let p = for_item(&c, &s, Some("Safari"), Some("com.apple.Safari"));
        assert!(p.preview.is_none());
        assert!(p.source_name.is_none());
    }

    #[test]
    fn sensitive_countdown() {
        let s = Settings::default();
        let p = sensitive(&s);
        assert_eq!(p.clears_in, Some(30));
        assert_eq!(p.preview.as_deref(), Some("clears in 30s"));
        let mut s2 = Settings::default();
        s2.privacy.auto_clear = false;
        assert_eq!(sensitive(&s2).preview.as_deref(), Some("not saved"));
    }

    #[test]
    fn serializes_camel_case() {
        let json = serde_json::to_string(&sensitive(&Settings::default())).unwrap();
        assert!(json.contains("\"clearsIn\":30"));
        assert!(json.contains("\"kind\":\"sensitive\""));
    }
}
