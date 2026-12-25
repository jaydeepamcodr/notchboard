//! Finds a time at the start or end of a task: "call bank 5pm", "in 20 min check oven", "pay rent tomorrow at 9".
use chrono::{DateTime, Datelike, Duration, Local, NaiveDate, NaiveDateTime, NaiveTime, TimeZone, Weekday};
use regex::{Captures, Regex};
use std::sync::LazyLock;

const TIME: &str = r"(?:at\s+)?(?P<h>\d{1,2})(?::(?P<m>\d{2}))?\s*(?P<ap>am|pm)\b|at\s+(?P<h2>\d{1,2})(?::(?P<m2>\d{2}))?|(?P<h3>\d{1,2}):(?P<m3>\d{2})|(?:at\s+)?(?P<noon>noon)";
const LONG_DAY: &str = r"today|tonight|tomorrow|(?:on\s+|next\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)";
const SHORT_DAY: &str = r"(?:on\s+|next\s+)?(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)";
const RELATIVE: &str = r"in\s+(?P<n>\d{1,3}|an?|half\s+an)\s*(?P<unit>minutes?|mins?|m|hours?|hrs?|h|days?|weeks?)";

fn pattern(before: &str, after: &str) -> Regex {
    // Named groups must be unique, so the two orders (day-time, time-day) are separate alternatives with renamed groups.
    let second = ["h2", "m2", "h3", "m3", "noon", "ap", "h", "m"]
        .iter()
        .fold(TIME.to_string(), |t, g| t.replace(&format!("?P<{g}>"), &format!("?P<{g}_b>")));
    Regex::new(&format!(
        r"(?i){before}(?:{RELATIVE}|(?P<day>{LONG_DAY}|{SHORT_DAY})\s+(?:{TIME})|(?:{second})\s+(?P<day_b>{LONG_DAY}|{SHORT_DAY})|(?P<only>{LONG_DAY})|(?P<bare>{TIMES})){after}",
        TIMES = TIME.replace("?P<", "?P<x")
    ))
    .unwrap()
}

static AT_END: LazyLock<Regex> = LazyLock::new(|| pattern(r"(?:^|\s)", r"\s*[.!]?\s*$"));
static AT_START: LazyLock<Regex> = LazyLock::new(|| pattern("^", r"(?:\s*[,:]\s+|\s+)"));
static REMIND_ME: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)^remind me\s+(?:to\s+)?").unwrap());

#[derive(Debug, Clone, PartialEq)]
pub struct Found {
    pub at: NaiveDateTime,
    pub text: String,
}

enum Clock {
    Exact(NaiveTime),
    /// "at 5": morning or evening isn't said.
    Vague(u32, u32),
}

impl Clock {
    /// Best guess when the day is known: 7–11 in the morning, 12–6 in the afternoon.
    fn on(&self, d: NaiveDate) -> NaiveDateTime {
        match self {
            Clock::Exact(t) => d.and_time(*t),
            Clock::Vague(h, m) => d.and_hms_opt(if *h < 7 { h + 12 } else { *h }, *m, 0).unwrap(),
        }
    }
}

fn clock(c: &Captures, prefix: &str, suffix: &str) -> Option<Clock> {
    let get = |n: &str| c.name(&format!("{prefix}{n}{suffix}")).map(|m| m.as_str().to_lowercase());
    if get("noon").is_some() {
        return NaiveTime::from_hms_opt(12, 0, 0).map(Clock::Exact);
    }
    let num = |s: Option<String>| s.and_then(|v| v.parse::<u32>().ok());
    if let Some(ap) = get("ap") {
        let h = num(get("h"))?;
        if !(1..=12).contains(&h) {
            return None;
        }
        let h = h % 12 + if ap == "pm" { 12 } else { 0 };
        return NaiveTime::from_hms_opt(h, num(get("m")).unwrap_or(0), 0).map(Clock::Exact);
    }
    let raw = get("h2").or_else(|| get("h3"))?;
    let h = raw.parse::<u32>().ok()?;
    let m = num(get("m2").or_else(|| get("m3"))).unwrap_or(0);
    let t = NaiveTime::from_hms_opt(h, m, 0)?;
    if h == 0 || h > 12 || raw.starts_with('0') {
        Some(Clock::Exact(t))
    } else {
        Some(Clock::Vague(h, m))
    }
}

fn next_time(c: &Clock, now: NaiveDateTime) -> Option<NaiveDateTime> {
    let today = now.date();
    match c {
        Clock::Exact(t) => Some(today.and_time(*t)).filter(|a| *a > now).or_else(|| Some(today.succ_opt()?.and_time(*t))),
        Clock::Vague(h, m) => [*h, h + 12]
            .into_iter()
            .filter(|h| (7..23).contains(h))
            .filter_map(|h| today.and_hms_opt(h, *m, 0))
            .find(|a| *a > now)
            .or_else(|| Some(c.on(today.succ_opt()?))),
    }
}

fn weekday(s: &str) -> Option<Weekday> {
    let word = s.split_whitespace().last()?;
    word.get(..3)?.parse().ok()
}

fn on_day(day: &str, time: Option<Clock>, now: NaiveDateTime) -> Option<NaiveDateTime> {
    let day = day.to_lowercase();
    let today = now.date();
    let nine = Clock::Exact(NaiveTime::from_hms_opt(9, 0, 0)?);
    match day.as_str() {
        "tomorrow" => Some(time.unwrap_or(nine).on(today.succ_opt()?)),
        "today" => match time? {
            Clock::Exact(t) => Some(today.and_time(t)).filter(|a| *a > now),
            vague => next_time(&vague, now).filter(|a| a.date() == today),
        },
        "tonight" => {
            let at = match time {
                None => today.and_hms_opt(20, 0, 0)?.max(now + Duration::hours(1)),
                Some(Clock::Vague(h, m)) => today.and_hms_opt(if h < 12 { h + 12 } else { h }, m, 0)?,
                Some(Clock::Exact(t)) => today.and_time(t),
            };
            Some(at).filter(|a| *a > now)
        }
        _ => {
            let want = weekday(&day)?;
            let ahead = (want.num_days_from_monday() + 7 - today.weekday().num_days_from_monday()) % 7;
            let at = time.unwrap_or(nine).on(today + Duration::days(ahead as i64));
            Some(if at > now { at } else { at + Duration::days(7) })
        }
    }
}

fn resolve(c: &Captures, now: NaiveDateTime) -> Option<NaiveDateTime> {
    if let Some(unit) = c.name("unit") {
        let n = c["n"].to_lowercase();
        let (n, half) = match n.as_str() {
            "a" | "an" => (1, false),
            s if s.starts_with("half") => (1, true),
            s => (s.parse::<i64>().ok()?, false),
        };
        let unit = unit.as_str().to_lowercase();
        let step = match unit.as_bytes()[0] {
            b'm' => Duration::minutes(n),
            b'h' if half => Duration::minutes(30),
            b'h' => Duration::hours(n),
            b'd' => Duration::days(n),
            _ => Duration::weeks(n),
        };
        return (n > 0 && (!half || unit.starts_with('h'))).then(|| now + step);
    }
    if let Some(d) = c.name("day") {
        return on_day(d.as_str(), Some(clock(c, "", "")?), now);
    }
    if let Some(d) = c.name("day_b") {
        return on_day(d.as_str(), Some(clock(c, "", "_b")?), now);
    }
    if let Some(d) = c.name("only") {
        return on_day(d.as_str(), None, now);
    }
    next_time(&clock(c, "x", "")?, now)
}

/// Look for a time in the first line. Returns the time and the task without it.
pub fn find(text: &str, now: NaiveDateTime) -> Option<Found> {
    let text = text.trim();
    let (first, rest) = text.split_once('\n').map_or((text, None), |(a, b)| (a.trim_end(), Some(b)));
    for re in [&AT_END, &AT_START] {
        let Some(c) = re.captures(first) else { continue };
        let Some(at) = resolve(&c, now) else { continue };
        let m = c.get(0)?;
        let left = format!("{} {}", &first[..m.start()], &first[m.end()..]);
        let left = REMIND_ME.replace(left.trim(), "").trim().trim_end_matches([',', '-']).trim_end().to_string();
        if left.is_empty() {
            return None;
        }
        let text = match rest {
            Some(r) => format!("{left}\n{r}"),
            None => left,
        };
        return Some(Found { at, text });
    }
    None
}

/// Same as [`find`], with the Mac's clock and time zone. Times are milliseconds since 1970.
pub fn find_ms(text: &str, now_ms: i64) -> Option<(i64, String)> {
    let now: DateTime<Local> = Local.timestamp_millis_opt(now_ms).single()?;
    let f = find(text, now.naive_local())?;
    let at = Local
        .from_local_datetime(&f.at)
        .earliest()
        .or_else(|| Local.from_local_datetime(&(f.at + Duration::hours(1))).earliest())?;
    Some((at.timestamp_millis(), f.text))
}

/// Fill in {date} and {time} in a saved reply.
pub fn expand(text: &str, now_ms: i64) -> String {
    let Some(now) = Local.timestamp_millis_opt(now_ms).single() else { return text.to_string() };
    text.replace("{date}", &now.format("%-d %B %Y").to_string()).replace("{time}", &now.format("%H:%M").to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    // A Wednesday, 2:30 in the afternoon.
    fn now() -> NaiveDateTime {
        dt(2026, 12, 30, 14, 30)
    }
    fn dt(y: i32, mo: u32, d: u32, h: u32, m: u32) -> NaiveDateTime {
        NaiveDate::from_ymd_opt(y, mo, d).unwrap().and_hms_opt(h, m, 0).unwrap()
    }
    fn check(text: &str, at: NaiveDateTime, left: &str) {
        let f = find(text, now()).unwrap_or_else(|| panic!("no time in {text:?}"));
        assert_eq!((f.at, f.text.as_str()), (at, left), "{text:?}");
    }

    #[test]
    fn times() {
        check("call bank 5pm", dt(2026, 12, 30, 17, 0), "call bank");
        check("call bank at 5:45 PM", dt(2026, 12, 30, 17, 45), "call bank");
        check("standup 9am", dt(2026, 12, 31, 9, 0), "standup");
        check("call bank at 5", dt(2026, 12, 30, 17, 0), "call bank");
        check("call bank at 9", dt(2026, 12, 30, 21, 0), "call bank");
        check("call bank at 2", dt(2026, 12, 31, 14, 0), "call bank");
        check("send file 17:30", dt(2026, 12, 30, 17, 30), "send file");
        check("send file 09:30", dt(2026, 12, 31, 9, 30), "send file");
        check("lunch at noon", dt(2026, 12, 31, 12, 0), "lunch");
        check("12am backup", dt(2026, 12, 31, 0, 0), "backup");
    }

    #[test]
    fn days() {
        check("pay rent tomorrow", dt(2026, 12, 31, 9, 0), "pay rent");
        check("pay rent tomorrow at 5", dt(2026, 12, 31, 17, 0), "pay rent");
        check("pay rent 8am tomorrow", dt(2026, 12, 31, 8, 0), "pay rent");
        check("pay rent on friday", dt(2027, 1, 1, 9, 0), "pay rent");
        check("pay rent fri 4pm", dt(2027, 1, 1, 16, 0), "pay rent");
        check("report wednesday 10am", dt(2027, 1, 6, 10, 0), "report");
        check("report wednesday 6pm", dt(2026, 12, 30, 18, 0), "report");
        check("film tonight", dt(2026, 12, 30, 20, 0), "film");
        check("film tonight at 9", dt(2026, 12, 30, 21, 0), "film");
    }

    #[test]
    fn relative() {
        check("check oven in 20 min", dt(2026, 12, 30, 14, 50), "check oven");
        check("in 2 hours call Bill", dt(2026, 12, 30, 16, 30), "call Bill");
        check("tea in half an hour", dt(2026, 12, 30, 15, 0), "tea");
        check("renew in a week", dt(2027, 1, 6, 14, 30), "renew");
    }

    #[test]
    fn position_and_wording() {
        check("5pm: call bank", dt(2026, 12, 30, 17, 0), "call bank");
        check("Remind me to call bank at 5pm", dt(2026, 12, 30, 17, 0), "call bank");
        check("call bank 5pm\nask about the card", dt(2026, 12, 30, 17, 0), "call bank\nask about the card");
    }

    #[test]
    fn leaves_other_text_alone() {
        for t in [
            "buy milk", "5pm", "fix 5pm bug in calendar", "enjoy the sun", "buy 12 eggs", "room 25:99", "at 45", "call 482913",
            "today", "report today 9am", "version 3.10", "in the office", "meeting at 5 Main Street",
        ] {
            assert_eq!(find(t, now()), None, "{t:?}");
        }
    }

    #[test]
    fn expands_placeholders() {
        let s = expand("On {date} at {time}, {name}", 0);
        assert!(!s.contains("{date}") && !s.contains("{time}") && s.contains("{name}"));
    }
}
