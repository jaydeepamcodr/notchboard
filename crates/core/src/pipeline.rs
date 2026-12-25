use crate::classify::{classify, Classified};
use crate::sensitive::{self, SensitiveKind};
use crate::settings::Settings;
use crate::types::RawClip;

#[derive(Debug, Clone, PartialEq)]
pub enum Decision {
    /// Do nothing (paused, ignored app, empty clipboard, features off).
    Ignore,
    /// Sensitive content: show the lock confirmation, maybe auto-clear, never store in clear text.
    Sensitive(SensitiveKind),
    /// Normal content.
    Item(Classified),
}

/// Decide what to do with one clipboard change. Pure function, no I/O.
pub fn process(raw: &RawClip, s: &Settings) -> Decision {
    if s.state.paused || (!s.history.enabled && !s.confirm.enabled) {
        return Decision::Ignore;
    }
    if s.privacy.is_ignored_app(raw.source_bundle.as_deref()) {
        return Decision::Ignore;
    }
    if sensitive::is_concealed(&raw.types) {
        return Decision::Sensitive(SensitiveKind::Concealed);
    }
    if s.privacy.detect_sensitive {
        if let Some(t) = raw.text.as_deref() {
            if let Some(k) = sensitive::detect(t, raw.source_bundle.as_deref(), &s.privacy.patterns) {
                return Decision::Sensitive(k);
            }
        }
    }
    match classify(raw) {
        Some(c) => Decision::Item(c),
        None => Decision::Ignore,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::Kind;

    fn raw(t: &str) -> RawClip {
        RawClip { text: Some(t.into()), ..Default::default() }
    }

    #[test]
    fn normal_item() {
        match process(&raw("hello"), &Settings::default()) {
            Decision::Item(c) => assert_eq!(c.kind, Kind::Text),
            d => panic!("{d:?}"),
        }
    }

    #[test]
    fn paused_ignores() {
        let mut s = Settings::default();
        s.state.paused = true;
        assert_eq!(process(&raw("hello"), &s), Decision::Ignore);
    }

    #[test]
    fn both_features_off_ignores() {
        let mut s = Settings::default();
        s.history.enabled = false;
        s.confirm.enabled = false;
        assert_eq!(process(&raw("hello"), &s), Decision::Ignore);
    }

    #[test]
    fn ignored_app_beats_everything() {
        let r = RawClip { source_bundle: Some("com.1password.1password".into()), ..raw("hunter2") };
        assert_eq!(process(&r, &Settings::default()), Decision::Ignore);
    }

    #[test]
    fn concealed_type_is_sensitive_even_when_detection_off() {
        let mut s = Settings::default();
        s.privacy.detect_sensitive = false;
        let r = RawClip { types: vec!["org.nspasteboard.ConcealedType".into()], ..raw("pw") };
        assert_eq!(process(&r, &s), Decision::Sensitive(SensitiveKind::Concealed));
    }

    #[test]
    fn otp_is_sensitive_unless_detection_off() {
        let code = RawClip { source_bundle: Some("com.apple.MobileSMS".into()), ..raw("482913") };
        assert_eq!(process(&code, &Settings::default()), Decision::Sensitive(SensitiveKind::Otp));
        let mut s = Settings::default();
        s.privacy.detect_sensitive = false;
        assert!(matches!(process(&code, &s), Decision::Item(_)));
    }
}
