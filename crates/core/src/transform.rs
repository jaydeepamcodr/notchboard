//! One-click text fixes.
use serde::de::IgnoredAny;

pub fn apply(fix: &str, text: &str) -> Result<String, String> {
    match fix {
        "upper" => Ok(text.to_uppercase()),
        "lower" => Ok(text.to_lowercase()),
        "title" => Ok(title(text)),
        "json" => pretty_json(text),
        "blankLines" => Ok(text.lines().filter(|l| !l.trim().is_empty()).collect::<Vec<_>>().join("\n")),
        "oneLine" => Ok(text.split_whitespace().collect::<Vec<_>>().join(" ")),
        _ => Err("Unknown text fix".into()),
    }
}

/// Capital first letters. Keeps "iOS"-style words, unless everything is in capitals.
fn title(text: &str) -> String {
    let shouting = text.chars().any(char::is_alphabetic) && !text.chars().any(char::is_lowercase);
    let source = if shouting { text.to_lowercase() } else { text.to_string() };
    let mut out = String::with_capacity(source.len());
    for part in source.split_inclusive(char::is_whitespace) {
        let mixed = part.chars().skip(1).any(char::is_uppercase);
        let mut chars = part.chars();
        match chars.next() {
            Some(c) if !mixed => out.extend(c.to_uppercase().chain(chars)),
            _ => out.push_str(part),
        }
    }
    out
}

/// Re-indents the text itself, so key order and long numbers stay exactly as they were.
fn pretty_json(text: &str) -> Result<String, String> {
    serde_json::from_str::<IgnoredAny>(text).map_err(|e| format!("Not valid JSON (line {}, column {})", e.line(), e.column()))?;
    let mut out = String::with_capacity(text.len() * 2);
    let mut depth = 0usize;
    let newline = |out: &mut String, depth: usize| {
        out.push('\n');
        out.push_str(&"  ".repeat(depth));
    };
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' => {
                out.push(c);
                while let Some(s) = chars.next() {
                    out.push(s);
                    match s {
                        '\\' => out.extend(chars.next()),
                        '"' => break,
                        _ => {}
                    }
                }
            }
            '{' | '[' => {
                out.push(c);
                while chars.peek().is_some_and(|c| c.is_whitespace()) {
                    chars.next();
                }
                if let Some(end) = chars.next_if(|c| matches!(c, '}' | ']')) {
                    out.push(end);
                } else {
                    depth += 1;
                    newline(&mut out, depth);
                }
            }
            '}' | ']' => {
                depth = depth.saturating_sub(1);
                newline(&mut out, depth);
                out.push(c);
            }
            ',' => {
                out.push(c);
                newline(&mut out, depth);
            }
            ':' => out.push_str(": "),
            c if c.is_whitespace() => {}
            c => out.push(c),
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn case() {
        assert_eq!(apply("upper", "Straße a").unwrap(), "STRASSE A");
        assert_eq!(apply("lower", "HeLLo").unwrap(), "hello");
        assert_eq!(apply("title", "the new iOS app\nfor bill").unwrap(), "The New iOS App\nFor Bill");
        assert_eq!(apply("title", "PLEASE READ").unwrap(), "Please Read");
    }

    #[test]
    fn lines() {
        assert_eq!(apply("blankLines", "a\n\n  \nb\n").unwrap(), "a\nb");
        assert_eq!(apply("oneLine", "a\n  b\t c ").unwrap(), "a b c");
    }

    #[test]
    fn json_keeps_order_and_numbers() {
        let s = apply("json", r#"{"z":1,"a":[1,{"b":"x, {y}: \"q\""}],"n":12345678901234567890.10,"e":{ },"l":[]}"#).unwrap();
        let want = "{\n  \"z\": 1,\n  \"a\": [\n    1,\n    {\n      \"b\": \"x, {y}: \\\"q\\\"\"\n    }\n  ],\n  \"n\": 12345678901234567890.10,\n  \"e\": {},\n  \"l\": []\n}";
        assert_eq!(s, want);
        assert_eq!(apply("json", &s).unwrap(), want);
        assert!(apply("json", "{a:1}").unwrap_err().starts_with("Not valid JSON"));
    }
}
