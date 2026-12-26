use crate::places::{MAX_POCKETS, PLACES};
use serde::{Deserialize, Serialize};

pub const FREE_MAX_ITEMS: u32 = 50;
pub const FREE_MAX_PINS: u32 = 3;
pub const FREE_MAX_REPLIES: u32 = 3;
pub const FREE_MAX_REMINDERS: u32 = 3;

pub const PASSWORD_MANAGERS: &[&str] = &[
    "com.1password.1password",
    "com.agilebits.onepassword7",
    "com.bitwarden.desktop",
    "com.apple.keychainaccess",
    "com.apple.Passwords",
    "org.keepassxc.keepassxc",
    "com.dashlane.dashlanephonefinal",
];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub version: u32,
    pub general: General,
    pub notch: Notch,
    pub confirm: Confirm,
    pub history: History,
    pub capture: Capture,
    pub privacy: Privacy,
    pub shortcuts: Shortcuts,
    pub state: AppStateFlags,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            version: 4,
            general: General::default(),
            notch: Notch::default(),
            confirm: Confirm::default(),
            history: History::default(),
            capture: Capture::default(),
            privacy: Privacy::default(),
            shortcuts: Shortcuts::default(),
            state: AppStateFlags::default(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct General {
    pub launch_at_login: bool,
    pub show_menu_bar_icon: bool,
    pub sounds: bool,
    pub haptics: bool,
    pub appearance: String,
    pub tips: bool,
}

impl Default for General {
    fn default() -> Self {
        Self {
            launch_at_login: true,
            show_menu_bar_icon: true,
            sounds: false,
            haptics: true,
            appearance: "system".into(),
            tips: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Notch {
    pub enabled: bool,
    pub open_on_hover: bool,
    pub hover_delay_ms: u32,
    pub close_delay_ms: u32,
    pub show_badge: bool,
    pub drop_in: bool,
    pub hide_in_fullscreen: bool,
    pub external_displays: bool,
    pub display: String,
    pub theme: String,
    pub accent_color: String,
    pub animation: String,
    pub layout: String,
    pub keep_open: bool,
    pub pockets: bool,
    /// The pockets shown, in order: places, or "c:" and the id of a collection.
    pub pocket_list: Vec<String>,
    /// Open on the pocket that is most likely wanted in the app in front.
    pub smart_pocket: bool,
}

impl Default for Notch {
    fn default() -> Self {
        Self {
            enabled: true,
            open_on_hover: true,
            hover_delay_ms: 250,
            close_delay_ms: 400,
            show_badge: false,
            drop_in: true,
            hide_in_fullscreen: true,
            external_displays: false,
            display: "builtin".into(),
            theme: "dark".into(),
            accent_color: "#FFB224".into(),
            animation: "spring".into(),
            layout: "grid".into(),
            keep_open: true,
            pockets: true,
            pocket_list: ["all", "link", "image", "notes", "replies"].map(String::from).to_vec(),
            smart_pocket: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Confirm {
    pub enabled: bool,
    pub show_preview: bool,
    pub duration_ms: u32,
    pub show_source_icon: bool,
    pub confirm_own_copies: bool,
    pub sound: String,
}

impl Default for Confirm {
    fn default() -> Self {
        Self {
            enabled: true,
            show_preview: true,
            duration_ms: 1500,
            show_source_icon: true,
            confirm_own_copies: false,
            sound: "none".into(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct History {
    pub enabled: bool,
    pub max_items: u32,
    pub retention_days: u32,
    pub save_images: bool,
    pub keep_original_images: bool,
    pub save_files: bool,
    pub save_rich_text: bool,
    pub dedupe: bool,
    pub pins_enabled: bool,
    pub collections: bool,
    pub search: bool,
    pub number_paste: bool,
    pub plain_text_default: bool,
    pub clean_urls: bool,
    pub trim_whitespace: bool,
    pub fetch_link_titles: bool,
    pub close_shelf_on_copy: bool,
    pub replies: bool,
    pub image_text: bool,
    pub queue: bool,
    pub text_fixes: bool,
    pub restore_clipboard: bool,
    pub click_pastes: bool,
    pub latest_files: bool,
    pub edit_before_paste: bool,
    pub day_labels: bool,
}

impl Default for History {
    fn default() -> Self {
        Self {
            enabled: true,
            max_items: FREE_MAX_ITEMS,
            retention_days: 7,
            save_images: true,
            keep_original_images: false,
            save_files: true,
            save_rich_text: false,
            dedupe: true,
            pins_enabled: true,
            collections: true,
            search: true,
            number_paste: false,
            plain_text_default: false,
            clean_urls: false,
            trim_whitespace: false,
            fetch_link_titles: false,
            close_shelf_on_copy: true,
            replies: true,
            image_text: true,
            queue: true,
            text_fixes: true,
            restore_clipboard: false,
            click_pastes: true,
            latest_files: true,
            edit_before_paste: true,
            day_labels: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Capture {
    pub enabled: bool,
    pub in_shelf: bool,
    pub hotkey_enabled: bool,
    pub prefixes: bool,
    pub export: String,
    pub markdown_path: String,
    pub reminders_list: String,
    pub copy_after_capture: bool,
    pub reminders: bool,
    pub reminder_sound: bool,
}

impl Default for Capture {
    fn default() -> Self {
        Self {
            enabled: true,
            in_shelf: true,
            hotkey_enabled: true,
            prefixes: true,
            export: "none".into(),
            markdown_path: "~/Documents/Notchboard.md".into(),
            reminders_list: String::new(),
            copy_after_capture: false,
            reminders: true,
            reminder_sound: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Patterns {
    pub otp: bool,
    pub card: bool,
    pub pan: bool,
    pub aadhaar: bool,
    pub api_keys: bool,
    pub jwt: bool,
    pub private_key: bool,
    pub entropy: bool,
}

impl Default for Patterns {
    fn default() -> Self {
        Self {
            otp: true,
            card: true,
            pan: true,
            aadhaar: true,
            api_keys: true,
            jwt: true,
            private_key: true,
            entropy: false,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SensitiveMode {
    DontStore,
    Masked,
    Expiry,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Privacy {
    pub detect_sensitive: bool,
    pub ignore_password_managers: bool,
    pub sensitive_mode: SensitiveMode,
    pub masked_expiry_sec: u32,
    pub auto_clear: bool,
    pub auto_clear_sec: u32,
    pub ignore_apps: Vec<String>,
    pub patterns: Patterns,
    pub hide_from_capture: bool,
    /// What needs Touch ID or the Mac password: "off", "private" (private cards) or "all".
    pub lock: String,
    /// Minutes after the shelf closes until it locks again; 0 = at once.
    pub lock_after_min: u32,
}

impl Default for Privacy {
    fn default() -> Self {
        Self {
            detect_sensitive: true,
            ignore_password_managers: true,
            sensitive_mode: SensitiveMode::DontStore,
            masked_expiry_sec: 120,
            auto_clear: true,
            auto_clear_sec: 30,
            ignore_apps: PASSWORD_MANAGERS.iter().map(|s| s.to_string()).collect(),
            patterns: Patterns::default(),
            hide_from_capture: true,
            lock: "off".into(),
            lock_after_min: 0,
        }
    }
}

impl Privacy {
    /// Copies from these apps are never shown or stored.
    pub fn is_ignored_app(&self, bundle: Option<&str>) -> bool {
        let Some(b) = bundle else { return false };
        self.ignore_apps.iter().any(|a| a == b)
            || (self.ignore_password_managers && PASSWORD_MANAGERS.contains(&b))
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Shortcuts {
    pub toggle_shelf: String,
    pub capture: String,
    pub pause: String,
    pub paste_last: String,
    pub paste_next: String,
    /// Clears the clipboard, closes everything and locks.
    pub hide: String,
}

impl Default for Shortcuts {
    fn default() -> Self {
        Self {
            toggle_shelf: "Alt+Space".into(),
            capture: "Alt+Shift+Space".into(),
            pause: "Alt+Shift+P".into(),
            paste_last: String::new(),
            paste_next: "Alt+Shift+V".into(),
            hide: "Alt+Shift+X".into(),
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct AppStateFlags {
    pub paused: bool,
    pub onboarding_done: bool,
    pub last_seen_at: u64,
    /// How many times each tip was shown. One that was used or closed counts as shown enough.
    pub tips_seen: std::collections::BTreeMap<String, u32>,
    /// When the welcome tour was finished (ms); some tips wait a few days.
    pub onboarded_at: u64,
    /// Everything was hidden with the shortcut and waits for Touch ID.
    pub hidden: bool,
}

/// What protects the history. It is kept inside the encrypted history, so that editing the settings file cannot switch it off.
#[derive(Serialize, Deserialize)]
struct Guarded {
    privacy: Privacy,
    hidden: bool,
}

const LOCK_AFTER: &[u32] = &[0, 1, 5, 15, 60];
const DURATIONS_CLEAR: &[u32] = &[10, 30, 60, 120];

impl Settings {
    /// Keep values in range and reset Pro-only values when there is no licence.
    pub fn clamp(&mut self, pro: bool) {
        if !matches!(self.general.appearance.as_str(), "system" | "light" | "dark") {
            self.general.appearance = "system".into();
        }
        let n = &mut self.notch;
        n.hover_delay_ms = n.hover_delay_ms.clamp(100, 1000);
        n.close_delay_ms = n.close_delay_ms.clamp(100, 2000);
        if !matches!(n.display.as_str(), "builtin" | "main" | "all") {
            n.display = "builtin".into();
        }
        if !matches!(n.layout.as_str(), "row" | "grid") {
            n.layout = "grid".into();
        }
        let mut seen = std::collections::HashSet::new();
        n.pocket_list.retain(|p| (PLACES.contains(&p.as_str()) || p.starts_with("c:")) && seen.insert(p.clone()));
        if !seen.contains("all") {
            n.pocket_list.insert(0, "all".into());
        }
        while n.pocket_list.len() > MAX_POCKETS {
            let last = n.pocket_list.iter().rposition(|p| p != "all").unwrap();
            n.pocket_list.remove(last);
        }
        self.confirm.duration_ms = self.confirm.duration_ms.clamp(800, 3000);
        if !DURATIONS_CLEAR.contains(&self.privacy.auto_clear_sec) {
            self.privacy.auto_clear_sec = 30;
        }
        if !matches!(self.capture.export.as_str(), "none" | "notes" | "reminders" | "markdown") {
            self.capture.export = "none".into();
        }
        if !matches!(self.privacy.lock.as_str(), "off" | "private" | "all") {
            self.privacy.lock = "off".into();
        }
        if !LOCK_AFTER.contains(&self.privacy.lock_after_min) {
            self.privacy.lock_after_min = 0;
        }
        self.privacy.masked_expiry_sec = self.privacy.masked_expiry_sec.clamp(10, 3600);

        if !pro {
            let d = Settings::default();
            n.external_displays = false;
            if n.display == "all" {
                n.display = d.notch.display.clone();
            }
            n.theme = d.notch.theme.clone();
            n.accent_color = d.notch.accent_color.clone();
            n.animation = d.notch.animation.clone();

            let h = &mut self.history;
            if h.max_items == 0 || h.max_items > FREE_MAX_ITEMS {
                h.max_items = FREE_MAX_ITEMS;
            }
            h.keep_original_images = false;
            h.save_rich_text = false;
            h.collections = false;
            h.number_paste = false;
            h.plain_text_default = false;
            h.clean_urls = false;
            h.trim_whitespace = false;

            self.capture.export = "none".into();
        }
    }

    pub fn guarded(&self) -> String {
        serde_json::to_string(&Guarded { privacy: self.privacy.clone(), hidden: self.state.hidden }).unwrap_or_default()
    }

    pub fn apply_guarded(&mut self, json: &str) {
        if let Ok(g) = serde_json::from_str::<Guarded>(json) {
            self.privacy = g.privacy;
            self.state.hidden = g.hidden;
        }
    }

    pub fn from_json(s: &str) -> Self {
        let mut out: Self = serde_json::from_str(s).unwrap_or_default();
        if out.version < 2 {
            if out.notch.accent_color == "#0A84FF" {
                out.notch.accent_color = Settings::default().notch.accent_color;
            }
        }
        if out.version < 3 {
            // The free plan used to be 10 items without search.
            if out.history.max_items == 10 {
                out.history.max_items = FREE_MAX_ITEMS;
                out.history.search = true;
            }
            out.version = 3;
        }
        if out.version < 4 {
            // One row was the default before the shelf got its side list.
            out.notch.layout = "grid".into();
            out.version = 4;
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn old_default_accent_becomes_brand() {
        let old = Settings::from_json(r##"{"version":1,"notch":{"accentColor":"#0A84FF"}}"##);
        assert_eq!(old.notch.accent_color, "#FFB224");
        assert_eq!(old.version, 4);
        let custom = Settings::from_json(r##"{"version":1,"notch":{"accentColor":"#30D158"}}"##);
        assert_eq!(custom.notch.accent_color, "#30D158");
        let chosen = Settings::from_json(r##"{"version":2,"notch":{"accentColor":"#0A84FF"}}"##);
        assert_eq!(chosen.notch.accent_color, "#0A84FF");
    }

    #[test]
    fn old_free_plan_gets_the_new_limits() {
        let old = Settings::from_json(r#"{"version":2,"history":{"maxItems":10,"search":false}}"#);
        assert_eq!((old.history.max_items, old.history.search), (FREE_MAX_ITEMS, true));
        let pro = Settings::from_json(r#"{"version":2,"history":{"maxItems":500,"search":false}}"#);
        assert_eq!((pro.history.max_items, pro.history.search), (500, false));
        let chosen = Settings::from_json(r#"{"version":3,"history":{"maxItems":10}}"#);
        assert_eq!(chosen.history.max_items, 10);
    }

    #[test]
    fn two_rows_became_the_default() {
        assert_eq!(Settings::from_json(r#"{"version":3,"notch":{"layout":"row"}}"#).notch.layout, "grid");
        assert_eq!(Settings::from_json(r#"{"version":4,"notch":{"layout":"row"}}"#).notch.layout, "row");
    }

    #[test]
    fn pocket_list_is_tidied() {
        let mut s = Settings::from_json(r#"{"notch":{"pocketList":["code","code","nope","c:1"]}}"#);
        s.clamp(true);
        assert_eq!(s.notch.pocket_list, ["all", "code", "c:1"]);
        s.notch.pocket_list = ["pinned", "link", "image", "file", "color", "code", "all"].map(String::from).to_vec();
        s.clamp(true);
        assert_eq!(s.notch.pocket_list, ["pinned", "link", "image", "file", "color", "all"]);
    }

    #[test]
    fn removed_export_targets_fall_back() {
        let mut s = Settings::from_json(r#"{"capture":{"export":"notion","notionDatabaseId":"x"}}"#);
        s.clamp(true);
        assert_eq!(s.capture.export, "none");
    }

    #[test]
    fn appearance_defaults_and_clamps() {
        let mut s = Settings::from_json(r#"{"general":{"sounds":true}}"#);
        assert_eq!(s.general.appearance, "system");
        s.general.appearance = "light".into();
        s.clamp(false);
        assert_eq!(s.general.appearance, "light");
        s.general.appearance = "pink".into();
        s.clamp(true);
        assert_eq!(s.general.appearance, "system");
    }

    #[test]
    fn empty_json_gives_defaults() {
        assert_eq!(Settings::from_json("{}"), Settings::default());
        assert_eq!(Settings::from_json("not json"), Settings::default());
    }

    #[test]
    fn partial_json_keeps_other_defaults() {
        let s = Settings::from_json(r#"{"confirm":{"durationMs":2000},"state":{"paused":true}}"#);
        assert_eq!(s.confirm.duration_ms, 2000);
        assert!(s.confirm.enabled);
        assert!(s.state.paused);
        assert_eq!(s.history.max_items, FREE_MAX_ITEMS);
    }

    #[test]
    fn round_trip_uses_camel_case() {
        let json = serde_json::to_string(&Settings::default()).unwrap();
        assert!(json.contains("\"launchAtLogin\":true"));
        assert!(json.contains("\"sensitiveMode\":\"dont_store\""));
        assert_eq!(Settings::from_json(&json), Settings::default());
    }

    #[test]
    fn clamp_free_resets_pro_values() {
        let mut s = Settings::default();
        s.history.max_items = 0;
        s.history.search = true;
        s.notch.theme = "glass".into();
        s.capture.export = "markdown".into();
        s.confirm.duration_ms = 10;
        s.privacy.auto_clear_sec = 7;
        s.clamp(false);
        assert_eq!(s.history.max_items, FREE_MAX_ITEMS);
        assert!(s.history.search);
        assert_eq!(s.notch.theme, "dark");
        assert_eq!(s.capture.export, "none");
        assert_eq!(s.confirm.duration_ms, 800);
        assert_eq!(s.privacy.auto_clear_sec, 30);
    }

    #[test]
    fn clamp_pro_keeps_pro_values() {
        let mut s = Settings::default();
        s.history.max_items = 0;
        s.notch.theme = "glass".into();
        s.clamp(true);
        assert_eq!(s.history.max_items, 0);
        assert_eq!(s.notch.theme, "glass");
    }

    #[test]
    fn password_managers_always_ignored() {
        let mut p = Privacy::default();
        p.ignore_apps.clear();
        assert!(p.is_ignored_app(Some("com.bitwarden.desktop")));
        p.ignore_password_managers = false;
        assert!(!p.is_ignored_app(Some("com.bitwarden.desktop")));
        p.ignore_apps.push("com.example.secret".into());
        assert!(p.is_ignored_app(Some("com.example.secret")));
        assert!(!p.is_ignored_app(None));
    }
}
