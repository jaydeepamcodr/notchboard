use regex::Regex;
use std::sync::LazyLock;

use crate::types::Kind;

static TAG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(^|\s)#([\p{L}\p{N}_\-]+)").unwrap());

#[derive(Debug, Clone, PartialEq)]
pub struct Parsed {
    pub kind: Kind,
    pub text: String,
    pub tags: Vec<String>,
    pub pinned: bool,
}

/// Parse quick-capture input.
/// `t ` task · `n ` note · `l ` link · `#tag` anywhere · ` !` at the end pins.
pub fn parse(input: &str, prefixes: bool) -> Option<Parsed> {
    let mut text = input.trim().to_string();
    if text.is_empty() {
        return None;
    }
    if !prefixes {
        return Some(Parsed { kind: Kind::Note, text, tags: vec![], pinned: false });
    }

    let mut kind = Kind::Note;
    for (prefix, k) in [("t ", Kind::Task), ("n ", Kind::Note), ("l ", Kind::Link)] {
        if text.len() > prefix.len() && text[..prefix.len()].eq_ignore_ascii_case(prefix) {
            kind = k;
            text = text[prefix.len()..].trim_start().to_string();
            break;
        }
    }

    let mut pinned = false;
    if text == "!" {
        return None;
    }
    if let Some(stripped) = text.strip_suffix(" !") {
        pinned = true;
        text = stripped.trim_end().to_string();
    }

    let mut tags = Vec::new();
    for c in TAG.captures_iter(&text) {
        let t = c[2].to_lowercase();
        if !tags.contains(&t) {
            tags.push(t);
        }
    }
    let text = TAG
        .replace_all(&text, "$1")
        .lines()
        .map(|l| l.split_whitespace().collect::<Vec<_>>().join(" "))
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_string();
    if text.is_empty() {
        return None;
    }
    Some(Parsed { kind, text, tags, pinned })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_note() {
        let p = parse("buy milk", true).unwrap();
        assert_eq!((p.kind, p.text.as_str(), p.pinned), (Kind::Note, "buy milk", false));
    }

    #[test]
    fn prefixes() {
        assert_eq!(parse("t call bank", true).unwrap().kind, Kind::Task);
        assert_eq!(parse("T call bank", true).unwrap().text, "call bank");
        assert_eq!(parse("n idea", true).unwrap().kind, Kind::Note);
        assert_eq!(parse("l https://x.com", true).unwrap().kind, Kind::Link);
        assert_eq!(parse("tomorrow", true).unwrap().kind, Kind::Note);
    }

    #[test]
    fn tags_and_pin() {
        let p = parse("t send invoice #Client #client #q1 !", true).unwrap();
        assert_eq!(p.kind, Kind::Task);
        assert_eq!(p.text, "send invoice");
        assert_eq!(p.tags, vec!["client", "q1"]);
        assert!(p.pinned);
    }

    #[test]
    fn exclamation_inside_sentence_does_not_pin() {
        assert!(!parse("Great work!", true).unwrap().pinned);
    }

    #[test]
    fn prefixes_off() {
        let p = parse("t call #x !", false).unwrap();
        assert_eq!((p.kind, p.text.as_str()), (Kind::Note, "t call #x !"));
    }

    #[test]
    fn empty_is_none() {
        assert!(parse("   ", true).is_none());
        assert!(parse("#only", true).is_none());
    }

    #[test]
    fn multiline_keeps_lines() {
        let p = parse("n shopping #home\nmilk\neggs", true).unwrap();
        assert_eq!(p.text, "shopping\nmilk\neggs");
        assert_eq!(p.tags, vec!["home"]);
    }
}
