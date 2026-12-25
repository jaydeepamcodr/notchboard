use regex::Regex;
use std::sync::LazyLock;
use url::Url;

use crate::text;
use crate::types::{ImageInfo, Kind, RawClip};

const CODE_APPS: &[&str] = &[
    "com.apple.dt.Xcode",
    "com.microsoft.VSCode",
    "com.apple.Terminal",
    "com.googlecode.iterm2",
    "dev.warp.Warp-Stable",
    "dev.zed.Zed",
    "com.todesktop.230313mzl4w4u92",
    "com.sublimetext.4",
];
const CODE_MARKERS: &[&str] = &["{", "}", ";", "=>", "::", "()", "</", "/>", "==", "->", "$"];

static HEX6: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^#?[0-9A-Fa-f]{6}$").unwrap());
static HEX3: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^#[0-9A-Fa-f]{3}$").unwrap());
static FUNC_COLOR: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(?i)(rgb|rgba|hsl|hsla)\(\s*[\d.%\s,/]+\)$").unwrap());

#[derive(Debug, Clone, PartialEq)]
pub struct Classified {
    pub kind: Kind,
    pub text: Option<String>,
    pub domain: Option<String>,
    pub hex: Option<String>,
    pub files: Vec<String>,
    pub image: Option<ImageInfo>,
}

impl Classified {
    fn new(kind: Kind) -> Self {
        Self { kind, text: None, domain: None, hex: None, files: vec![], image: None }
    }
}

pub fn classify(raw: &RawClip) -> Option<Classified> {
    if !raw.files.is_empty() {
        let mut c = Classified::new(Kind::File);
        c.files = raw.files.clone();
        return Some(c);
    }
    if let Some(img) = raw.image {
        let mut c = Classified::new(Kind::Image);
        c.image = Some(img);
        return Some(c);
    }
    let url = raw.url.as_deref().or(raw.text.as_deref()).and_then(single_url);
    if let Some((u, domain)) = url {
        let mut c = Classified::new(Kind::Link);
        c.text = Some(u);
        c.domain = Some(domain);
        return Some(c);
    }
    let t = raw.text.as_deref()?;
    if t.trim().is_empty() {
        return None;
    }
    if let Some(hex) = color(t.trim()) {
        let mut c = Classified::new(Kind::Color);
        c.text = Some(t.trim().to_string());
        c.hex = Some(hex);
        return Some(c);
    }
    let kind = if looks_like_code(t, raw.source_bundle.as_deref()) { Kind::Code } else { Kind::Text };
    let mut c = Classified::new(kind);
    c.text = Some(t.to_string());
    Some(c)
}

/// Returns (url, domain) when the text is exactly one http(s) URL.
fn single_url(s: &str) -> Option<(String, String)> {
    let t = s.trim();
    if t.is_empty() || t.chars().any(char::is_whitespace) {
        return None;
    }
    let u = Url::parse(t).ok()?;
    if !matches!(u.scheme(), "http" | "https") {
        return None;
    }
    let host = u.host_str()?.trim_start_matches("www.").to_string();
    Some((t.to_string(), host))
}

/// Returns a CSS colour string for the swatch.
fn color(t: &str) -> Option<String> {
    if HEX6.is_match(t) {
        let digits = t.trim_start_matches('#');
        if !t.starts_with('#') && !digits.chars().any(|c| c.is_ascii_alphabetic()) {
            return None;
        }
        return Some(format!("#{}", digits.to_ascii_uppercase()));
    }
    if HEX3.is_match(t) {
        return Some(t.to_ascii_uppercase());
    }
    if FUNC_COLOR.is_match(t) {
        return Some(t.to_string());
    }
    None
}

fn looks_like_code(t: &str, source: Option<&str>) -> bool {
    let markers = CODE_MARKERS.iter().filter(|m| t.contains(*m)).count();
    let multiline = t.trim().contains('\n');
    let indented = t
        .lines()
        .filter(|l| l.starts_with("  ") || l.starts_with('\t'))
        .count();
    let from_code_app = source.is_some_and(|s| CODE_APPS.contains(&s) || s.starts_with("com.jetbrains."));

    if from_code_app && (multiline || markers >= 1) {
        return true;
    }
    if multiline {
        markers >= 2 || indented >= 2
    } else {
        markers >= 3
    }
}

pub fn line_count(c: &Classified) -> usize {
    c.text.as_deref().map(text::line_count).unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text_clip(t: &str) -> RawClip {
        RawClip { text: Some(t.into()), ..Default::default() }
    }

    #[test]
    fn files_first() {
        let raw = RawClip {
            files: vec!["/tmp/a.pdf".into()],
            text: Some("a.pdf".into()),
            ..Default::default()
        };
        assert_eq!(classify(&raw).unwrap().kind, Kind::File);
    }

    #[test]
    fn image() {
        let raw = RawClip { image: Some(ImageInfo { width: 10, height: 20, bytes: 100 }), ..Default::default() };
        assert_eq!(classify(&raw).unwrap().kind, Kind::Image);
    }

    #[test]
    fn links() {
        let c = classify(&text_clip(" https://www.github.com/x/y?z=1 ")).unwrap();
        assert_eq!(c.kind, Kind::Link);
        assert_eq!(c.domain.as_deref(), Some("github.com"));
        assert_eq!(classify(&text_clip("see https://github.com")).unwrap().kind, Kind::Text);
        assert_eq!(classify(&text_clip("mailto:a@b.c")).unwrap().kind, Kind::Text);
    }

    #[test]
    fn colors() {
        assert_eq!(classify(&text_clip("#ff5733")).unwrap().hex.as_deref(), Some("#FF5733"));
        assert_eq!(classify(&text_clip("ff5733")).unwrap().kind, Kind::Color);
        assert_eq!(classify(&text_clip("#abc")).unwrap().kind, Kind::Color);
        assert_eq!(classify(&text_clip("rgb(10, 20, 30)")).unwrap().kind, Kind::Color);
        assert_eq!(classify(&text_clip("123456")).unwrap().kind, Kind::Text);
    }

    #[test]
    fn code() {
        assert_eq!(classify(&text_clip("fn main() {\n    println!(\"hi\");\n}")).unwrap().kind, Kind::Code);
        assert_eq!(classify(&text_clip("$a = foo(); if ($a) { }")).unwrap().kind, Kind::Code);
        let raw = RawClip { text: Some("ls -la\ncd src".into()), source_bundle: Some("com.apple.Terminal".into()), ..Default::default() };
        assert_eq!(classify(&raw).unwrap().kind, Kind::Code);
    }

    #[test]
    fn plain_text() {
        assert_eq!(classify(&text_clip("Hello there, see you at 5.")).unwrap().kind, Kind::Text);
        assert_eq!(classify(&text_clip("Dear Bill,\nThanks for the update.\nRegards")).unwrap().kind, Kind::Text);
        assert!(classify(&text_clip("   ")).is_none());
        assert!(classify(&RawClip::default()).is_none());
    }
}
