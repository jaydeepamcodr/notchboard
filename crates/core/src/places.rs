//! The places of the shelf ("link", "notes", …) and which one to open for the app in front.
use crate::types::Kind;

pub const PLACES: &[&str] = &["all", "pinned", "link", "image", "file", "color", "code", "notes", "replies"];
pub const MAX_POCKETS: usize = 6;

const LEARNED_AFTER: u32 = 4;

/// Where a card of this kind is found. Plain text has no place of its own.
pub fn place_of(kind: Kind) -> &'static str {
    match kind {
        Kind::Text => "all",
        Kind::Link => "link",
        Kind::Image => "image",
        Kind::File => "file",
        Kind::Color => "color",
        Kind::Code => "code",
        Kind::Note | Kind::Task => "notes",
        Kind::Reply => "replies",
    }
}

/// A sensible first guess, until Notchboard has seen what is used in this app.
fn guess(bundle: &str) -> Option<&'static str> {
    const CODE: &[&str] = &[
        "com.microsoft.vscode", "com.apple.dt.xcode", "com.apple.terminal", "com.googlecode.iterm2", "com.jetbrains.", "com.sublimetext.",
        "dev.zed.", "com.todesktop.230313mzl4w4u92", "dev.warp.", "com.mitchellh.ghostty", "com.panic.nova",
    ];
    const REPLIES: &[&str] = &[
        "com.apple.mail", "com.microsoft.outlook", "com.readdle.smartemail", "com.tinyspeck.slackmacgap", "com.apple.mobilesms", "net.whatsapp.whatsapp",
        "ru.keepcoder.telegram", "org.telegram.desktop", "com.hnc.discord", "com.microsoft.teams",
    ];
    const IMAGES: &[&str] = &["com.figma.desktop", "com.adobe.photoshop", "com.adobe.illustrator", "com.bohemiancoding.sketch3", "com.canva."];
    let b = bundle.to_lowercase();
    let any = |list: &[&str]| list.iter().any(|p| b.starts_with(p));
    if any(CODE) {
        Some("code")
    } else if any(REPLIES) {
        Some("replies")
    } else if any(IMAGES) {
        Some("image")
    } else if b == "com.apple.finder" {
        Some("file")
    } else {
        None
    }
}

/// The place to open for an app. `used`: what was taken out of the shelf in that app, per place.
/// Habits win over the guess; a guess only opens a pocket the user has.
pub fn pick(bundle: &str, used: &[(String, u32)], pockets: &[String]) -> Option<String> {
    let total: u32 = used.iter().map(|(_, n)| n).sum();
    let found = if total >= LEARNED_AFTER {
        used.iter().max_by_key(|(_, n)| *n).filter(|(_, n)| n * 10 >= total * 6).map(|(p, _)| p.clone())
    } else {
        guess(bundle).filter(|g| pockets.iter().any(|p| p == g)).map(str::to_string)
    };
    found.filter(|p| p != "all")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn used(v: &[(&str, u32)]) -> Vec<(String, u32)> {
        v.iter().map(|(p, n)| (p.to_string(), *n)).collect()
    }

    fn all() -> Vec<String> {
        PLACES.iter().map(|p| p.to_string()).collect()
    }

    #[test]
    fn guesses_by_app() {
        assert_eq!(pick("com.apple.mail", &[], &all()).as_deref(), Some("replies"));
        assert_eq!(pick("com.jetbrains.PhpStorm", &[], &all()).as_deref(), Some("code"));
        assert_eq!(pick("com.example.Other", &[], &all()), None);
    }

    #[test]
    fn a_guess_needs_its_pocket() {
        assert_eq!(pick("com.microsoft.VSCode", &[], &["all".into(), "link".into()]), None);
    }

    #[test]
    fn habits_win() {
        assert_eq!(pick("com.apple.mail", &used(&[("link", 3), ("all", 1)]), &all()).as_deref(), Some("link"));
        assert_eq!(pick("com.apple.mail", &used(&[("all", 4)]), &all()), None);
        assert_eq!(pick("com.apple.mail", &used(&[("link", 2), ("image", 2)]), &all()), None);
        assert_eq!(pick("com.apple.mail", &used(&[("link", 3)]), &all()).as_deref(), Some("replies"));
    }
}
