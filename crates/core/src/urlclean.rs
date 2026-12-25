use url::Url;

const TRACKING: &[&str] = &[
    "fbclid", "gclid", "dclid", "msclkid", "mc_eid", "mc_cid", "igshid", "si", "ref", "ref_src",
    "_hsenc", "_hsmi",
];

fn is_tracking(key: &str) -> bool {
    key.starts_with("utm_") || TRACKING.contains(&key)
}

/// Remove tracking query parameters. Returns the input unchanged if it isn't a URL.
pub fn clean_url(input: &str) -> String {
    let Ok(mut url) = Url::parse(input.trim()) else {
        return input.to_string();
    };
    if url.query().is_none() {
        return input.to_string();
    }
    let kept: Vec<(String, String)> = url
        .query_pairs()
        .filter(|(k, _)| !is_tracking(k))
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    if kept.is_empty() {
        url.set_query(None);
    } else {
        url.query_pairs_mut().clear().extend_pairs(kept);
    }
    url.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_tracking() {
        assert_eq!(
            clean_url("https://example.com/a?utm_source=x&id=5&fbclid=abc"),
            "https://example.com/a?id=5"
        );
        assert_eq!(clean_url("https://example.com/a?utm_medium=y"), "https://example.com/a");
    }

    #[test]
    fn leaves_other_text() {
        assert_eq!(clean_url("not a url"), "not a url");
        assert_eq!(clean_url("https://example.com/"), "https://example.com/");
    }
}
