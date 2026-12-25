# Notchboard

Your notch becomes a pocket: every copy is confirmed in the notch, recent copies live on a shelf,
and quick notes are captured in the same place. macOS only. Tauri v2 (Rust) + React.

Full spec: `~/personal/.agent/inbox/notchboard-tauri-spec.md`

## Status
All features in the spec are written. Rust compiles for macOS (checked from Linux) and the UI was tested
in the browser preview, but the app has **not yet run on a real Mac**. Expect a first round of fixes there.

| Area | What's in |
|---|---|
| Notch | Panel above the menu bar on every Space, notch measurement, pill on Macs without a notch, click-through when idle, hide in full screen, display choice, badge, pause marker, themes |
| Confirmation | Every content type, source app, sensitive 🔒 with live countdown, warnings, sound + haptics |
| Shelf | Hover/hotkey/tray open, capture field, filters, search (Pro), collections (Pro), virtualised cards in one or two rows, pins with divider, right-click menu, Space preview, keyboard control, drag out (files, images, text, links), empty states |
| Clipboard | Monitor, history in SQLite, dedupe, size/retention cleanup, images + thumbnails, files, rich text, clean URLs, link titles, paste into the previous app (Accessibility) |
| Privacy | Password-manager copies never read, 8 sensitive patterns, three handling modes, auto-clear, ignored apps, hide from screenshots, AES-256 history encryption with Keychain key |
| Capture | Prefixes (`t`, `n`, `l`, `#tag`, `!`), export to Notes, Reminders, Markdown or Notion (Pro) |
| App | Tray menu, 4 global shortcuts, 8-tab Settings window, 4-step onboarding, LemonSqueezy licences, updater, launch at login, backup export/import |

## Run on a Mac
1. Install Xcode Command Line Tools: `xcode-select --install`
2. Install Rust: `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh`
3. Install Node 24 (nvm or nodejs.org)
4. In this folder: `npm install`, then `npm run tauri dev`

The app appears only in the menu bar and in the notch; onboarding opens on first launch.
Test Pro features without a key: `NOTCHBOARD_DEV_PRO=1 npm run tauri dev` (debug builds only).

Data: `~/Library/Application Support/com.notchboard.app/` (settings.json, notchboard.db, images/).

## Before release
- `src-tauri/src/license.rs`: set `EXPECTED_PRODUCT_ID` and `BUY_URL` to your LemonSqueezy product.
- `src-tauri/tauri.conf.json`: replace the updater `pubkey` and `endpoints` (`npx tauri signer generate`),
  set `bundle.createUpdaterArtifacts` to `true`, and add signing/notarization settings.
- About tab: real support email. Replace the placeholder icon (`design/icon-source.png`, then `npx tauri icon`).

## Develop without a Mac
- `npm run dev`, then open http://localhost:1420/#/notch. Sample items and buttons simulate copies,
  open the shelf, and open the Settings and onboarding pages. Everything runs on an in-memory mock (`src/lib/mock.ts`).
- `npm run test:core` — tests for content types, sensitive rules, settings, store, capture, crypto, licence.

## Layout
- `crates/core` — pure Rust logic (no macOS calls), unit-tested: classify, sensitive, settings, store, crypto, capture, licence
- `src-tauri/src/platform/macos` — AppKit/CoreGraphics: window level, notch geometry, clipboard, paste, apps, Keychain
- `src-tauri/src` — Tauri app: state, ingest, shelf (hover), notch placement, settings, tray, shortcuts, commands, licence, export, updater
- `src/windows/notch` — notch UI: shape, confirmation, shelf, cards, menu, preview
- `src/windows/settings`, `src/windows/onboarding` — the other two windows
