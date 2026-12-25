use serde::{Deserialize, Serialize};

pub const DAY_MS: i64 = 24 * 60 * 60 * 1000;
pub const OFFLINE_GRACE_MS: i64 = 30 * DAY_MS;
pub const REVALIDATE_AFTER_MS: i64 = 7 * DAY_MS;

/// Stored in the Keychain as JSON.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LicenseRecord {
    pub key: String,
    pub instance_id: String,
    pub email: Option<String>,
    pub product: Option<String>,
    pub status: String,
    pub last_ok_at: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LicenseStatus {
    pub valid: bool,
    pub plan: String,
    pub email: Option<String>,
    pub key_hint: Option<String>,
    pub needs_reconnect: bool,
    pub dev_override: bool,
}

impl LicenseRecord {
    pub fn is_active(&self, now: i64) -> bool {
        self.status == "active" && now - self.last_ok_at <= OFFLINE_GRACE_MS
    }

    pub fn needs_revalidation(&self, now: i64) -> bool {
        now - self.last_ok_at >= REVALIDATE_AFTER_MS
    }

    pub fn key_hint(&self) -> String {
        let tail: String = self.key.chars().rev().take(4).collect::<Vec<_>>().into_iter().rev().collect();
        format!("••••-{tail}")
    }
}

pub fn status(rec: Option<&LicenseRecord>, now: i64, dev_override: bool) -> LicenseStatus {
    let valid = dev_override || rec.is_some_and(|r| r.is_active(now));
    LicenseStatus {
        valid,
        plan: if valid { "pro".into() } else { "free".into() },
        email: rec.and_then(|r| r.email.clone()),
        key_hint: rec.map(|r| r.key_hint()),
        needs_reconnect: rec.is_some_and(|r| r.status == "active" && !r.is_active(now)),
        dev_override,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rec(last_ok_at: i64) -> LicenseRecord {
        LicenseRecord {
            key: "ABCD-EFGH-1234".into(),
            instance_id: "i".into(),
            email: Some("a@b.c".into()),
            product: None,
            status: "active".into(),
            last_ok_at,
        }
    }

    #[test]
    fn grace_period() {
        let now = 100 * DAY_MS;
        assert!(rec(now - 29 * DAY_MS).is_active(now));
        assert!(!rec(now - 31 * DAY_MS).is_active(now));
        assert!(rec(now - 8 * DAY_MS).needs_revalidation(now));
        assert!(!rec(now - DAY_MS).needs_revalidation(now));
    }

    #[test]
    fn status_values() {
        let now = 100 * DAY_MS;
        let s = status(Some(&rec(now)), now, false);
        assert!(s.valid);
        assert_eq!(s.key_hint.as_deref(), Some("••••-1234"));
        let s = status(Some(&rec(now - 40 * DAY_MS)), now, false);
        assert!(!s.valid && s.needs_reconnect);
        assert!(!status(None, now, false).valid);
        assert!(status(None, now, true).valid);
    }
}
