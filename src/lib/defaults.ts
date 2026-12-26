import type { Settings } from "./types";

/** Mirrors the defaults in crates/core/src/settings.rs. */
export const DEFAULT_SETTINGS: Settings = {
  version: 4,
  general: { launchAtLogin: true, showMenuBarIcon: true, sounds: false, haptics: true, appearance: "system", tips: true },
  notch: {
    enabled: true, openOnHover: true, hoverDelayMs: 250, closeDelayMs: 400, showBadge: false, dropIn: true, hideInFullscreen: true,
    externalDisplays: false, display: "builtin", theme: "dark", accentColor: "#FFB224", animation: "spring", layout: "grid", keepOpen: true, pockets: true,
    pocketList: ["all", "link", "image", "notes", "replies"], smartPocket: true,
  },
  confirm: { enabled: true, showPreview: true, durationMs: 1500, showSourceIcon: true, confirmOwnCopies: false, sound: "none" },
  history: {
    enabled: true, maxItems: 50, retentionDays: 7, saveImages: true, keepOriginalImages: false, saveFiles: true,
    saveRichText: false, dedupe: true, pinsEnabled: true, collections: true, search: true, numberPaste: false,
    plainTextDefault: false, cleanUrls: false, trimWhitespace: false, fetchLinkTitles: false, closeShelfOnCopy: true,
    replies: true, imageText: true, queue: true, textFixes: true, restoreClipboard: false,
    clickPastes: true, latestFiles: true, editBeforePaste: true, dayLabels: true,
  },
  capture: {
    enabled: true, inShelf: true, hotkeyEnabled: true, prefixes: true, export: "none",
    markdownPath: "~/Documents/Notchboard.md", remindersList: "", copyAfterCapture: false,
    reminders: true, reminderSound: true,
  },
  privacy: {
    detectSensitive: true, ignorePasswordManagers: true, sensitiveMode: "dont_store", maskedExpirySec: 120,
    autoClear: true, autoClearSec: 30,
    ignoreApps: ["com.1password.1password", "com.bitwarden.desktop", "com.apple.keychainaccess", "com.apple.Passwords"],
    patterns: { otp: true, card: true, pan: true, aadhaar: true, apiKeys: true, jwt: true, privateKey: true, entropy: false },
    hideFromCapture: true, lock: "off", lockAfterMin: 0,
  },
  shortcuts: { toggleShelf: "Alt+Space", capture: "Alt+Shift+Space", pause: "Alt+Shift+KeyP", pasteLast: "", pasteNext: "Alt+Shift+KeyV", hide: "Alt+Shift+KeyX" },
  state: { paused: false, onboardingDone: false, lastSeenAt: 0, tipsSeen: {}, onboardedAt: 0, hidden: false },
};
