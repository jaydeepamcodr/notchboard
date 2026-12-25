use unicode_segmentation::UnicodeSegmentation;

/// Collapse all whitespace (newlines, tabs, runs of spaces) into single spaces.
pub fn collapse_whitespace(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Truncate to `max` graphemes, keeping start and end: "abcdef…uvwxyz".
pub fn truncate_middle(s: &str, max: usize) -> String {
    let g: Vec<&str> = s.graphemes(true).collect();
    if g.len() <= max || max < 3 {
        return s.to_string();
    }
    let keep = max - 1;
    let head = keep.div_ceil(2);
    let tail = keep - head;
    format!("{}…{}", g[..head].concat(), g[g.len() - tail..].concat())
}

/// Single-line preview for confirmations.
pub fn preview(s: &str, max: usize) -> String {
    truncate_middle(&collapse_whitespace(s), max)
}

pub fn char_count(s: &str) -> usize {
    s.graphemes(true).count()
}

pub fn line_count(s: &str) -> usize {
    s.trim_end_matches('\n').lines().count().max(1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collapses() {
        assert_eq!(collapse_whitespace("  a \n\t b  c "), "a b c");
    }

    #[test]
    fn truncates_in_middle() {
        assert_eq!(truncate_middle("abcdefghij", 7), "abc…hij");
        assert_eq!(truncate_middle("short", 40), "short");
    }

    #[test]
    fn truncates_by_grapheme() {
        let s = "👍🏽👍🏽👍🏽👍🏽👍🏽👍🏽";
        let t = truncate_middle(s, 5);
        assert_eq!(t.graphemes(true).count(), 5);
    }

    #[test]
    fn counts_lines() {
        assert_eq!(line_count("a\nb\nc\n"), 3);
        assert_eq!(line_count(""), 1);
    }
}
