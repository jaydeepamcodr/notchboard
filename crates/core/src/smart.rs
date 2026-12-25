//! Smart search: "images today" or "safari links" narrow down by type and day; the other words are searched for.
use chrono::{DateTime, Datelike, Days, Local, NaiveDate, TimeZone};

use crate::types::Kind;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Smart {
    pub kinds: Vec<Kind>,
    pub pinned: bool,
    pub from: Option<i64>,
    pub until: Option<i64>,
    pub words: Vec<String>,
}

fn kinds_for(word: &str) -> Option<&'static [Kind]> {
    Some(match word {
        "image" | "images" | "photo" | "photos" | "picture" | "pictures" | "screenshot" | "screenshots" => &[Kind::Image],
        "link" | "links" | "url" | "urls" => &[Kind::Link],
        "file" | "files" => &[Kind::File],
        "code" => &[Kind::Code],
        "color" | "colors" | "colour" | "colours" => &[Kind::Color],
        "note" | "notes" => &[Kind::Note],
        "task" | "tasks" | "todo" | "todos" => &[Kind::Task],
        "text" => &[Kind::Text],
        "reply" | "replies" => &[Kind::Reply],
        _ => return None,
    })
}

fn day_start(d: NaiveDate) -> Option<i64> {
    Local.from_local_datetime(&d.and_hms_opt(0, 0, 0)?).earliest().map(|t| t.timestamp_millis())
}

pub fn parse(query: &str, now_ms: i64) -> Smart {
    let mut out = Smart::default();
    let now: Option<DateTime<Local>> = Local.timestamp_millis_opt(now_ms).single();
    let today = now.map(|n| n.date_naive());
    let mut days = |from: Option<NaiveDate>, until: Option<NaiveDate>| {
        out.from = from.and_then(day_start);
        out.until = until.and_then(day_start);
    };
    let q = query.to_lowercase();
    let all: Vec<&str> = q.split_whitespace().collect();
    let monday = today.and_then(|t| t.checked_sub_days(Days::new(t.weekday().num_days_from_monday() as u64)));
    let mut rest = Vec::new();
    let mut i = 0;
    while i < all.len() {
        let pair = (all[i], all.get(i + 1).copied().unwrap_or_default());
        match pair {
            ("this", "week") => days(monday, None),
            ("last", "week") => days(monday.and_then(|m| m.checked_sub_days(Days::new(7))), monday),
            ("today", _) => days(today, None),
            ("yesterday", _) => days(today.and_then(|t| t.pred_opt()), today),
            _ => rest.push(all[i]),
        }
        i += if pair.1 == "week" && matches!(pair.0, "this" | "last") { 2 } else { 1 };
    }
    for w in rest {
        match kinds_for(w) {
            Some(k) => out.kinds.extend_from_slice(k),
            None if w == "pinned" => out.pinned = true,
            None if matches!(w, "from" | "in" | "my") && all.len() > 1 => {}
            None => out.words.push(w.to_string()),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(d: u32, h: u32) -> i64 {
        Local.with_ymd_and_hms(2026, 12, d, h, 0, 0).unwrap().timestamp_millis()
    }

    #[test]
    fn types_and_days() {
        // 26 December 2026 is a Saturday.
        let now = at(26, 15);
        let s = parse("Images today", now);
        assert_eq!((s.kinds.as_slice(), s.from, s.until), (&[Kind::Image][..], Some(at(26, 0)), None));
        let s = parse("yesterday links", now);
        assert_eq!((s.kinds.as_slice(), s.from, s.until), (&[Kind::Link][..], Some(at(25, 0)), Some(at(26, 0))));
        assert_eq!(parse("this week", now).from, Some(at(21, 0)));
        let s = parse("last week", now);
        assert_eq!((s.from, s.until), (Some(at(14, 0)), Some(at(21, 0))));
    }

    #[test]
    fn other_words_are_kept() {
        let s = parse("safari links", at(26, 15));
        assert_eq!((s.words, s.kinds), (vec!["safari".to_string()], vec![Kind::Link]));
        assert_eq!(parse("files from Finder", at(26, 15)).words, ["finder"]);
        assert_eq!(parse("invoice bill", at(26, 15)).words, ["invoice", "bill"]);
        assert_eq!(parse("from", at(26, 15)).words, ["from"]);
        assert!(parse("pinned", at(26, 15)).pinned);
    }
}
