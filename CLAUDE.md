# Notchboard — full project handoff

This file is everything a new session needs to continue work on Notchboard on the Mac.
It was written on 2026-12-25 at the end of the first build session (done on a Linux/WSL machine).
Read it fully before changing code.

---

## 1. The person and how to work with him

- Owner: **Jaydeep**, freelance developer (mainly PHP/Laravel, some JS). This is his **own product**, not client work.
- He reviews every change himself. **Never commit, push or stage on your own.** Ask "Commit now?" and wait for a yes.
  Show a short diff summary before a commit. Never force-push.
- Keep diffs minimal: don't refactor or reformat code the task doesn't need. Match the existing code style.
- Don't add comments or docblocks unless asked (the code has a few short `///` doc lines; keep that level).
- Never print or commit secrets (licence keys, signing keys, `.env` values).
- Write to him in plain, short English. He often writes in quick, typo-heavy messages: read for intent.
- Current state of git: `git init -b main` was run, **nothing is committed yet**. The first commit is his decision.

---

## 2. What the product is

**Notchboard: "Your notch becomes a pocket."** A macOS menu-bar app (no Dock icon) that lives in the MacBook notch.
Three features merged into one panel:

1. **Copy confirmation** — every time you copy, the notch briefly drops down: `✓ Link copied · github.com`.
   Sensitive copies show `🔒 Sensitive copied · clears in 30s` with a live countdown.
2. **Clipboard shelf** — hover over the notch (or press a shortcut) and it expands to a 600×280 shelf with your
   recent copies as cards (text, link, image, file, colour, code, note, task). Click to paste
   into the previous app, ⌘-click to only copy (switchable), drag a card out into any app, right-click for more.
3. **Quick capture** — a note field at the top of the shelf (and a global shortcut). `t buy milk` makes a task,
   `#tag` tags it, `!` at the end pins it. Pro users can also send captures to Apple Notes, Reminders or a Markdown file.

Every feature has its own on/off switch in Settings.

Business model: free tier + one-time **Pro** licence (LemonSqueezy), sold directly (not the App Store — the sandbox
would block pasting into other apps and reading other apps' clipboard metadata). Target price around $9–19 one-time.
Launch idea: 15-second demo video ("Your notch finally does something") on X, r/macapps, Product Hunt.

Competitors to keep in mind: NotchNook, Boring Notch, Alcove (notch shelves); Paste, Maccy, Raycast (clipboard).
Our difference: automatic copy confirmation + privacy (sensitive detection, auto-clear) + capture, all in the notch.

The long original spec (27 sections) is on the Linux machine at `~/personal/.agent/inbox/notchboard-tauri-spec.md`.
Everything important from it is in this file; the code is the source of truth where they differ.

---

## 3. Decisions already made (don't re-open unless Jaydeep asks)

- **Tauri v2** (Rust backend + React/TypeScript UI). Not Swift, not Electron.
- **macOS only for now.** Windows was discussed and deliberately skipped; the `platform/` layer
  (`macos/` + `fallback.rs`) keeps a later port possible.
- Built "all at once", not milestone by milestone (his request).
- **No `tauri-nspanel`.** The notch window is a normal Tauri window raised above the menu bar with objc2
  (`setLevel(25)` = NSMainMenuWindowLevel + 1, collection behaviour canJoinAllSpaces + stationary + fullScreenAuxiliary).
  Focus is handled by activating our app when the shelf needs keys, and re-activating the previous app (saved pid) on close.
- **Hover is detected in Rust** by polling the mouse position (50 ms near the top, 200 ms otherwise), not by web
  mouse events, because the window is click-through (`set_ignore_cursor_events(true)`) whenever the shelf is closed.
- **Clipboard is polled** (`NSPasteboard.changeCount` every 300 ms); macOS has no change notification.
- **Keychain via `security-framework`** (keyring v4 changed its design and was dropped).
- **Licensing: LemonSqueezy licence API** (activate / validate / deactivate), 30-day offline grace,
  revalidate every 7 days. Licence record stored in the Keychain (account `license`).
- **Brand: denim + topstitching** ("your notch becomes a pocket"). Marigold `#FFB224` leads on dark, indigo `#33418F` on light,
  denim `#262F66` for panels and code cards; tokens in `globals.css`. Logo = patch pocket with a notch cut out. The stitched line
  is the one signature detail (copy confirmation, picked cards, Pro panel): don't add it everywhere.
- **History is always encrypted, for everyone**: the database with SQLCipher (rusqlite `bundled-sqlcipher`; Apple's crypto on macOS), images and long texts as
  AES-256-GCM files. One key in the Keychain (account `history-key`), read by `vault.rs`. Development builds keep it in `dev.key` in the data folder, because
  the Keychain asks again after every rebuild; the first release build moves it to the Keychain. A plain history from an older version is converted once, on start.
  When the Keychain refuses, the saved history stays closed and copies only last until quit. A history whose key is gone is moved to `unreadable-<time>/`, never deleted.
- **Lock** (`privacy.lock`: off, private cards, everything) with Touch ID or the Mac password (`lock.rs`). It is checked in Rust: commands answer `locked`, and `api.ts` then asks and tries again.
  While locked, cards can't be changed or deleted, protected settings can't be changed, and copy messages and reminders don't show their text. An open shelf locks after 3 minutes without use.
  The privacy settings live in the encrypted history too (`prefs`, "guarded"), and that copy wins over `settings.json`, so editing the file doesn't switch the lock off.
  **Private cards** (right-click → Make Private): `sensitive` without `expires_at`. They always need unlocking, whatever the lock setting is, and are never removed automatically. Saved replies can't be private.
  It keeps people at the Mac out; the key itself does not need Touch ID. **Hide everything** (⌥⇧X) clears the clipboard, closes and locks, whatever the lock setting is.
- Link titles are only fetched from addresses on the internet (`net.rs`, `links.rs`), never the local network, and at most 512 KB.
- Drag-out uses `tauri-plugin-drag` (native drag session) for **all** kinds, including text and links.
  The same drag can end on a pocket: `shelf::on_drag` reports where our own card is (`card:over`, `card:drop`) and the UI finds the pocket at that point.
- **Pockets along the bottom** replace the side list (`notch.pockets`, on by default; off brings back the side list and the quick note field).
  A blank note (`BlankNote.tsx`, `capture.inShelf`) always stands left of the cards; ↩ drops it into the Notes pocket, unsaved text survives closing the shelf.
  The user picks up to 6 pockets and their order (`notch.pocketList`, "c:<id>" = collection; All always stays). Every place has its own cut. The rest is in the ⋯ menu and gets a pocket while open.
- **Smart pocket** (`notch.smartPocket`): the shelf opens on the pocket used most in the app in front (`places.rs`: habits after 4 uses, a guess by app before that). Within 20 s of a copy it always shows All, and ⌥Space never opens Notes or Replies this way. Habits are counted per app in the `habits` table, and are deleted with the history or when it is switched off.

---

## 4. Status (honest)

| Check | Result on Linux |
|---|---|
| `cargo test -p notchboard-core` | 113 tests pass |
| `cargo check -p notchboard` (Linux, uses `platform/fallback.rs`) | clean, no warnings |
| `cargo check -p notchboard --target aarch64-apple-darwin` | clean, no warnings (type-checks all objc2 code) |
| `npm run build` (tsc + vite) | clean |
| Browser preview (mock backend) | shelf, cards, menu, pin, capture, settings, Pro activation, onboarding all worked |
| **Running on a real Mac** | **NEVER DONE YET** |

So: everything is written, but the first `npm run tauri dev` on the Mac is the real first test.
Expect runtime issues in the macOS layer (window level, notch geometry, focus, drag, paste). Fix them one by one.

---

## 5. Running it on the Mac

```bash
xcode-select --install                       # once
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh   # once
# Node 24 via nvm or nodejs.org
npm install
npm run tauri dev                            # debug app; onboarding opens on first launch
NOTCHBOARD_DEV_PRO=1 npm run tauri dev       # unlock all Pro features (debug builds only)
npm run test:core                            # Rust core tests
npm run dev                                  # browser-only preview at http://localhost:1420/#/notch (mock data)
```

- Data folder: `~/Library/Application Support/com.notchboard.app/` → `settings.json`, `notchboard.db`, `images/`, `thumbs/`, `rich/`, `text/`.
  To reset to first launch: quit the app and delete that folder (ask Jaydeep first — it deletes his history).
- Caches: `~/Library/Caches/com.notchboard.app/` (`drag/` temp files, cleared on launch).
- Keychain items: service is the app, accounts `license`, `history-key`.
- Logs: Rust `log::` macros; run from the terminal to see them.

### First-run test plan (do this with Jaydeep)
1. App starts with no Dock icon; tray icon appears; onboarding window opens.
2. Black shape exactly covers the notch (invisible). If it's offset, fix `platform/macos/geometry.rs`.
3. Menu bar items beside the notch are still clickable (click-through works).
4. Copy text, a link, an image (⌘⇧⌃4), files in Finder, `#FF5733`, code, `Your OTP is 482913` → correct confirmation each time.
5. Copy a password from 1Password/Passwords app → never stored, no preview.
6. Hover the notch → shelf opens after ~250 ms, closes ~400 ms after the pointer leaves.
7. ⌥Space opens/closes the shelf with keyboard focus; ←/→, ↩, ⌘↩ (needs Accessibility), Space, ⌘P, ⌫, Esc.
8. Drag an image card into Finder/Slack, a text card into Notes.
9. Type `t test task #home !` in the note field → green pinned task card with tag.
10. Settings window: each switch takes effect immediately (e.g. turn off confirmation, change layout to two rows).
11. Full-screen app → notch panel hides; leave full screen → it returns.
12. ⌘⇧4 screenshot while the shelf is open → shelf is not in the image (content protection).

---

## 6. Architecture

```
React UI (WKWebView)  ──invoke()──►  Tauri commands (src-tauri/src/commands.rs)
        ▲                                   │
        └──────── events (emit) ◄───────────┤
                                            ▼
                         app layer (state, ingest, shelf, notch, settings, tray, shortcuts,
                                    license, export, latest, links, windows)
                                            │
                     ┌──────────────────────┴───────────────────────┐
                     ▼                                              ▼
        crates/core (pure Rust, unit-tested)          src-tauri/src/platform/macos (objc2 / AppKit / CG)
        classify, sensitive, settings, store,         window, geometry, clipboard, input (paste),
        crypto, capture, license, images, …           apps, feedback, secrets (Keychain)
```

Cargo workspace at the root: members `src-tauri` (crate `notchboard`, lib `notchboard_lib`) and `crates/core` (`notchboard-core`).

### Windows (Tauri labels)
| Label | What | Created |
|---|---|---|
| `notch` | 640×320 transparent, undecorated, always-on-top, all workspaces, skipTaskbar, focus false, acceptFirstMouse, contentProtected, starts hidden. URL `index.html#/notch` | `tauri.conf.json` |
| `settings` | 800×580 normal window, `#/settings/<tab>` | `windows.rs::open_settings` |
| `onboarding` | 600×500, not resizable, `#/onboarding` | `windows.rs::open_onboarding` (if `state.onboardingDone` is false) |

Activation policy is `Accessory` (no Dock icon). `Info.plist` has `LSUIElement`. `macOSPrivateApi: true` (transparent window).
Single-instance plugin: launching the app again opens Settings (needed when the menu bar icon is hidden).

### Startup sequence (`lib.rs::run` → `setup`)
1. Plugins: single-instance, autostart (LaunchAgent), global-shortcut (handler → `shortcuts::handle`), dialog, opener, drag.
2. Activation policy Accessory; resolve config/data/cache dirs; clear `cache/drag`.
3. Load licence record from Keychain → compute `pro` (or dev override) → load + clamp settings → open the history (`vault::open`).
4. `app.manage(AppState { … })`.
5. `tray::create`.
6. Notch window: `platform::setup_notch_window` (level, collection behaviour), click-through on.
7. `notch::place` + `notch::watch` (geometry every 1 s, fullscreen check), `shelf::watch_hover`, `platform::start_clipboard_monitor`.
8. `shortcuts::register_all`, `settings::apply`, cleanup thread (every 5 minutes), `license::revalidate_if_needed`.
9. Onboarding window if not done.
`on_window_event`: notch window loses focus → `shelf::on_blur` (closes unless the UI is "interactive").

---

## 7. Every file and what it does

### Root
- `Cargo.toml` workspace + release profile. `package.json` (scripts: dev, build, tauri, test:core). `vite.config.ts` (port 1420 strict).
- `index.html`, `public/app-icon.png` (used by About tab + favicon), `design/icon-source.png` (placeholder icon source).
- `README.md` short readme. This `CLAUDE.md`.

### `crates/core/src` (no macOS calls; all unit-tested)
- `lib.rs` — modules + `now_ms()`.
- `types.rs` — `Kind` (text, link, image, file, color, code, note, task), `RawClip` (what the monitor read),
  `ConfirmKind` (+ sensitive, cleared, warning), `ConfirmPayload` (camelCase to UI), `Geometry`
  (+ `for_screen`, `hover_zone`, `confirm_rect`, `shelf_rect`), constants WINDOW 640×320, PILL_W 180, SHELF 600×280, CONFIRM_W 360, CONFIRM_ROW_H 36.
- `text.rs` — whitespace collapse, middle-truncate by grapheme, preview, counts.
- `urlclean.rs` — strip `utm_*`, fbclid, gclid… (Pro "clean links").
- `settings.rs` — the full `Settings` struct (serde camelCase, every field defaulted), `clamp(pro)` (ranges + resets Pro-only
  values when not Pro), `FREE_MAX_ITEMS = 50`, `FREE_MAX_PINS = 3`, `FREE_MAX_REPLIES = 3`, `FREE_MAX_REMINDERS = 3`, password-manager bundle list, `is_ignored_app`.
- `sensitive.rs` — concealed pasteboard types (password managers), `detect()`: private keys, API keys (Stripe `sk_/rk_live|test`,
  AWS `AKIA…`, GitHub `ghp_/github_pat_`, Slack `xox?-`, Google `AIza…`, OpenAI/Anthropic `sk-proj-` / `sk-ant-…`), JWT,
  OTP (bare 4–8 digits only from Messages/Mail/Outlook, or text that says it is a code; never dates), cards (Luhn + known prefixes and lengths), Aadhaar (Verhoeff, first digit 2–9), PAN, optional entropy.
- `classify.rs` — order: files → image → single http(s) URL → colour → code heuristic → text.
- `confirm.rs` — builds confirmation labels (`for_item`, `sensitive`, `simple`, `cleared`), preview 40 chars.
- `pipeline.rs` — `process(raw, settings) → Ignore | Sensitive(kind) | Item(Classified)`.
- `images.rs` — PNG + 240 px thumbnail, downscale > 4000 px or > 10 MB unless "keep originals"; 64 px app icons.
- `crypto.rs` — AES-256-GCM `Cipher` (nonce ‖ ciphertext).
- `backup.rs` — backups with a password (Argon2id + AES-256-GCM). `net.rs` — `is_public(ip)`.
- `capture.rs` — capture parser (`t `, `n `, `l ` prefixes, `#tags`, trailing ` !` pins, multi-line kept).
- `markdown.rs` — Markdown export line format + append, `~` expansion.
- `license.rs` — `LicenseRecord` (key, instance_id, email, product, status, last_ok_at), `is_active` (30-day grace),
  `needs_revalidation` (7 days), `key_hint`, `status() → LicenseStatus` sent to the UI.
- `remind.rs` — finds a time in a task ("call bank 5pm", "in 20 min", "tomorrow 9am"), fills `{date}` / `{time}` in replies.
- `smart.rs` — smart search: type words ("images", "links"), days ("today", "last week"), "pinned"; other words must all match.
- `transform.rs` — text fixes: `upper lower title json blankLines oneLine`.
- `places.rs` — the places of the shelf, and which one to open for an app (`pick`).
- `store.rs` — SQLite store: tables `items`, `collections`, `app_icons`, `habits`, `tallies` (numbers for the privacy page); `prefs`; `user_version` 5 (2 = `remind_at`, 3 = `habits`, 4 = `tallies`, 5 = `prefs`).
  Saved replies are items of kind `reply` (name in `meta.title`): only in the `replies` filter, never cleaned up or cleared.
  Insert with dedupe (content hash), list with filters/search (search done in Rust over ≤5000 rows), pins with limit + order,
  collections, tasks done, link titles, cleanup (retention + max items; pinned/notes/tasks never auto-removed; expired hidden),
  clear (keep pinned), converting a plain history, JSON export/import. Text > 1 MB goes to a file.

### `src-tauri/src` (app layer)
- `main.rs` → `notchboard_lib::run()`. `lib.rs` — plugins, setup, handlers list, cleanup.
- `vault.rs` — opens the history with its key. `lock.rs` — lock, unlock, hide everything. `files.rs` — private files, removing temporary copies (drag/open) after 30 minutes and on quit.
- `state.rs` — `AppState`: settings (RwLock), paths, geometry, own-write change counts (so our own clipboard writes are
  not re-ingested), store (Mutex), licence, dev_pro, `ShelfState`, fullscreen-hidden flag, shortcut map + errors.
  `is_pro()`, `dev_pro_override()` (debug + `NOTCHBOARD_DEV_PRO=1`).
- `ingest.rs` — what happens on a copy: pipeline → sensitive handling (store masked/with expiry unless "don't store" or a
  password-manager copy; confirm; schedule auto-clear) or normal item (images processed, source icon cached, insert,
  cleanup, `items:changed`, tray refresh, optional link-title fetch). `emit_confirm` (+ sound/haptics), `write_item`
  (puts an item back on the clipboard honouring plain-text/trim settings), `warn`, `ClipWrite`.
- `shelf.rs` — open/close/toggle, `Via` (hover, hotkey, capture, tray, click), focus hand-back, `on_blur`, hover watcher thread.
- `reminders.rs` — 1 s loop; the due reminder drops from the notch (also over full screen) and stays until handled.
- `queue.rs` — "Paste in order": collects copies or takes picked cards; the paste-next shortcut is only registered while it is active.
- `notch.rs` — `place` (size/position from geometry, display mode), `watch` (re-place every second, fullscreen hide/show).
- `settings.rs` — load/save (atomic write), `update()` (clamp, save, side effects: shortcuts, cleanup,
  placement, `apply()`), `reclamp` (after licence change), `apply` (content protection, show/hide, tray visibility, autostart —
  release builds only).
- `shortcuts.rs` — `Action` (ToggleShelf, Capture, Pause, PasteLast), register from settings, report errors.
- `tray.rs` — menu: Open Shelf, Quick Capture, Pause/Resume, Recent ▸ (last 5, click copies), Clear History… (dialog),
  Settings…, Unlock Pro… (hidden when Pro), Quit. `refresh()` rebuilds it.
- `windows.rs` — open Settings (tab) / Onboarding windows.
- `commands.rs` — all `#[tauri::command]`s (list in §8).
- `license.rs` — LemonSqueezy calls, Keychain record, `turn_on_pro_defaults` (collections, 500 items on activation).
- `export.rs` — capture export: Markdown, Notes and Reminders via `osascript`.
- `latest.rs` — last screenshot (Desktop or the folder set in macOS) and last download; folders are read only when the shelf button is pressed (macOS asks once).
- `links.rs` — fetch `<title>` for links (only if enabled).
- `platform/mod.rs` picks `macos/` or `fallback.rs` (stubs so Linux compiles).
- `platform/macos/window.rs` — window level + collection behaviour. `geometry.rs` — NSScreen `safeAreaInsets` +
  `auxiliaryTopLeftArea/RightArea` → notch rect; display mode; mouse location (caches primary screen height for coordinate flip).
  `clipboard.rs` — monitor thread, reads types/text/URL/files/PNG-TIFF/RTF/HTML, concealed check, `accessBehavior` (macOS 15.4+,
  guarded by `respondsToSelector`), write, schedule clear (only if changeCount unchanged). `input.rs` — Accessibility check/request
  (`CGPreflightPostEventAccess`/`CGRequestPostEventAccess`), post ⌘V (keycode 9). `apps.rs` — frontmost pid, activate pid/self,
  app icons, running apps, fullscreen detection (`CGWindowListCopyWindowInfo` bounds vs screen). `feedback.rs` — haptics + NSSound.
  `ocr.rs` — on-device text recognition (Vision). `thumbs.rs` — file previews (QuickLook), made on demand, never stored. `clipboard.rs` also reads drops (drag pasteboard) and snapshots/restores the clipboard.
  `secrets.rs` — Keychain get/set/delete. `lock.rs` — Touch ID (LocalAuthentication), whether the screen is locked.
- `capabilities/default.json` (notch window: core + `drag:default`), `capabilities/settings.json` (settings + onboarding:
  core + `dialog:allow-open/save/message`). `tauri.conf.json` — windows, CSP, bundle.

### `src` (React UI)
- `main.tsx` — routes by hash: `#/notch` (default), `#/settings/<tab>`, `#/onboarding`; adds `window-<route>` body class.
- `lib/types.ts` (TS mirror of Rust types/settings), `lib/api.ts` (one function per command; uses mock in browser),
  `lib/events.ts` (typed listeners), `lib/bus.ts` (in-page event bus for the mock + settings tab jumps),
  `lib/defaults.ts` (`DEFAULT_SETTINGS`, used by Shortcuts "Reset" and the mock), `lib/mock.ts` (in-memory backend for the browser preview; only loaded in development, never in release builds),
  `lib/hooks.ts` (`useSettings`, `useLicense`, `useTick`), `lib/format.ts` (ages, bytes, shortcut labels, accelerator from key event),
  `lib/tauri.ts` (`isTauri`), `lib/appearance.ts` (light/dark: sets the `dark` class on `<html>`; shelf colours are the variables in `globals.css`). `components/icons.tsx`, `components/brand.tsx` (Logo, Stitch, accent helpers). `styles/globals.css` (Tailwind 4, dark-mode variant = system).
- `windows/notch/NotchApp.tsx` — state: settings, licence, geometry, confirmation, shelf (via/count), fullscreen, badge.
  `NotchShape.tsx` — the animated black shape (idle = notch size, confirm = 360×(notch+36), shelf = 600×(notch+280)), themes,
  pause marker, badge. `ConfirmView.tsx` — confirmation row + countdown. `Pockets.tsx` — the row of pockets: resting on one fans out its 3 newest cards (click pastes), new copies fall into it while the shelf is open, and while a card is dragged the pockets become Pin / Note / Task / Reply / collections. `Shelf.tsx` — with pockets off a side list with everything you can show (types only when there are any, collections at the end), search/app bar,
  virtualised horizontal list (2 rows by default, or 1 row of large cards; card height fills the area), quick note field below, empty states,
  keyboard handling, sets `shelf_set_interactive` while typing/menu open. `Card.tsx` — card per kind, native drag-out,
  masked sensitive reveal (5 s). `NotesView.tsx` — the notepad (Notes tab): paper pad on top that grows while writing, with buttons for task/pin/tags, saved list below with edit, tick, copy, delete + undo; a time in a task becomes a reminder; drafts survive closing the shelf. `RepliesView.tsx` — saved replies tab. `ReminderView.tsx` — the reminder that drops from the notch. `PastePermission.tsx` — explains Accessibility on the first paste. `ContextMenu.tsx`, `MoreMenu.tsx` (the ⋯ menu: keep open, paste in order, pause, settings; what is on also shows as an icon), `EditCard.tsx` (⌘E, edit before pasting), `Preview.tsx` (Space), `PreviewControls.tsx` (browser-only buttons).
- `windows/settings/` — `SettingsApp.tsx` (sidebar, polls permissions every 5 s), `controls.tsx` (Section, Row, SwitchRow,
  Toggle, Select, Slider, Button, TextInput, ShortcutRecorder, ProTag), rarely used rows sit in a closed `Advanced` block at the end of a tab; tabs: `GeneralTab`, `NotchTab` (incl. confirmation and `PocketPicker`),
  `ClipboardTab` (incl. collections manager, clear, backup), `CaptureTab`, `PrivacyTab` (lock, `PrivacyReport`), `ShortcutsTab`, `ProTab`, `AboutTab`.
- `windows/onboarding/OnboardingApp.tsx` — 3 steps, shown again from Settings → About: Copy (`copy_text`) → Open → Paste (with the Accessibility permission). Each step is done by doing it, then the next one comes by itself. Everything else is taught by the tips in `Shelf.tsx`: one at a time, gone after 3 times, when closed, or when the thing was done; the two about privacy wait 3 days.

---

## 8. Commands and events (UI ↔ Rust contract)

Commands (all registered in `lib.rs`, wrappers in `src/lib/api.ts`). Errors are plain strings; special codes the UI handles:
`no_accessibility`, `locked`, `pin_limit`, `reply_limit`, `pro_required`.

```
settings:     get_settings, set_settings, set_paused(paused, minutes?), get_geometry, app_info, mark_seen, tip_shown(id, count), finish_onboarding
items:        latest_files, keep_latest(path) → Item, get_items(query{filter,query,collectionId,source,limit,offset}), get_counts, get_item_full (first 5000 characters, to show), get_item_text (everything; use it when text is edited or joined), file_thumb(id, large) → {src, icon}|null, copy_item(id, plain?), paste_item(id, plain?),
              paste_text(text), paste_index(index), delete_item, restore_item(id; within 20 s), pin_item(id, pinned), reorder_pins(ids), set_collection(id, collectionId),
              toggle_task, clear_history(keepPinned), undo_clear (within 60 s), capture(text), save_note(note{id?,task,text,tags,pinned,restore?,done?,remindAt?}), copy_text(text), copy_file_path(id)
reminders:    parse_reminder(text), get_reminder, reminder_action(id, done|snooze|dismiss, minutes?)
tools:        save_reply(reply{id?,name,text}), copy_image_text(id), fix_text(id, fix)
queue:        queue_get, queue_start, queue_set(ids), queue_clear
collections:  get_collections, save_collection(collection; empty id = new), delete_collection
drag/open:    prepare_drag(id) → {paths, icon, text?}, open_link, open_item(id), reveal_item
shelf:        shelf_set_interactive(bool), shelf_set_kept(bool), shelf_close(restoreFocus?), shelf_open, shortcut_errors
permissions:  check_permissions → {accessibility, clipboard: granted|ask|denied|default}, request_accessibility,
              open_system_settings(accessibility|automation|clipboard|files), running_apps
licence:      license_status, license_activate(key), license_deactivate, open_buy_page
export:       test_export, export_history(path, password?), import_history(path, password?) (errors `password_needed`, `wrong_password`)
privacy:      lock_state → {all, private, password}, unlock (errors: `cancelled`), hide_everything, privacy_report, set_private(id, private)
app:          open_settings(tab?), open_welcome
              drop_into(pocket?) (answers `drop:land`; without an answer the drop is kept as a card after 1 s)
```
Filters: `any` (= all + replies, for search) `all text link image file code notes replies pinned` (`notes` = notes + tasks; `image` also lists single image files).

Events Rust → UI: `clip:confirm`, `items:changed`, `collections:changed`, `settings:changed`, `pause:changed`,
`geometry:changed`, `fullscreen:changed`, `shelf:open {via}`, `shelf:close`, `license:changed`, `shortcuts:errors`,
`reminder:changed {id,text,at}|null`, `lock:changed {all,private,password}`, `queue:changed {collecting,left,total,next}`, `drop:over {x,y,files}|null`, `drop:land {x,y,files}`, `card:over {x,y}|null`, `card:drop {x,y}` (window points), and `settings:tab` (to the settings window only).

---

## 9. Settings (all switches) — defaults, Free vs Pro

Stored in `settings.json`, camelCase. Rust `crates/core/src/settings.rs` is the source of truth; `src/lib/defaults.ts`
`DEFAULT_SETTINGS` mirrors it — keep both in sync when adding a setting (and `src/lib/types.ts`).

| Section | Settings (default) |
|---|---|
| general | launchAtLogin (true), showMenuBarIcon (true), sounds (false), haptics (true), appearance ("system" \| "light" \| "dark"), tips (true) |
| notch | enabled (true), dropIn (true), openOnHover (true), hoverDelayMs (250, 100–1000), closeDelayMs (400, 100–2000), showBadge (false), hideInFullscreen (true), externalDisplays (false, Pro), display ("builtin" \| "main" \| "all"=display with pointer, Pro), theme ("dark" \| "glass" \| "color", Pro), accentColor ("#FFB224" = brand, Pro), animation ("spring" \| "fade" \| "minimal", Pro), layout ("grid" = two rows \| "row" = large cards), keepOpen (true; shows it in the ⋯ menu), pockets (true), pocketList (["all","link","image","notes","replies"], max 6), smartPocket (true) |
| confirm | enabled (true), showPreview (true), durationMs (1500, 800–3000), showSourceIcon (true), confirmOwnCopies (false), sound ("none" \| "pop" \| "tick") |
| history | enabled (true), maxItems (Free fixed 50; Pro 50…5000 or 0 = unlimited), retentionDays (7; 0 = never), saveImages (true), keepOriginalImages (Pro), saveFiles (true), saveRichText (Pro), dedupe (true), pinsEnabled (true; Free max 3 pins), collections (Pro), search (true), numberPaste ⌘1–9 (Pro), plainTextDefault (Pro), cleanUrls (Pro), trimWhitespace (Pro), fetchLinkTitles (false), closeShelfOnCopy (true), replies (true; Free max 3), imageText (Pro), textFixes (Pro), queue (Pro), restoreClipboard (false), clickPastes (true), latestFiles (true), editBeforePaste (true), dayLabels (true) |
| capture | enabled (true), inShelf (true; the blank note, or the note field with pockets off), hotkeyEnabled (true), prefixes (true), export ("none" \| "notes" \| "reminders" \| "markdown", Pro), markdownPath ("~/Documents/Notchboard.md"), remindersList, copyAfterCapture (false), reminders (true; Free max 3 at a time), reminderSound (true) |
| privacy | detectSensitive (true), ignorePasswordManagers (true), sensitiveMode ("dont_store" \| "masked" \| "expiry"), maskedExpirySec (120, 10–3600), autoClear (true), autoClearSec (30; one of 10/30/60/120), ignoreApps (1Password, Bitwarden, Keychain Access, Passwords), patterns {otp, card, pan, aadhaar, apiKeys, jwt, privateKey: true; entropy: false}, hideFromCapture (true), lock ("off" \| "private" \| "all"), lockAfterMin (0; one of 0/1/5/15/60) |
| shortcuts | toggleShelf "Alt+Space", capture "Alt+Shift+Space", pause "Alt+Shift+KeyP", pasteLast "" (off), pasteNext "Alt+Shift+V" (only while a paste queue is active), hide "Alt+Shift+X" |
| state | paused, onboardingDone, lastSeenAt (badge), tipsSeen (per tip, 3 = done), onboardedAt, hidden (everything was hidden, until unlocked) |

Without Pro, `clamp()` silently resets Pro-only values; the UI shows them disabled with a PRO tag that opens the Pro tab.
On activation, collections are switched on and history goes to 500 items.

---

## 10. Keyboard

Global (configurable, Settings → Shortcuts): ⌥Space shelf, ⌥⇧Space capture, ⌥⇧P pause, optional paste-last.
In the shelf: ←→ (↑↓ in two-row layout) move · ↩ paste into previous app · ⌘↩ copy only (swapped when "Clicking a card" is set to copy) · ⌥↩ plain text · ⌘1–9 paste (Pro +
setting; numbers show while ⌘ is held) · ⌘[ / ⌘] previous or next place (pocket or side list) · Space preview · ⌘E edit, then paste · ⌘O open · ⌘P pin · ⌘←/⌘→ reorder a pinned card · ⌫ delete · ⌘Z undo delete · ⌘F search ·
Tab cards ↔ pockets (←→ along the pockets, ↑ into the raised cards, ↩ opens or pastes); with pockets off, Tab note field ↔ cards · ⌘, settings · Esc: close menu → close preview → clear search → close shelf.
Start typing to search; ↩ saves the text as a note when nothing matches, ⌘↩ always does (with search off, typing goes on the blank note) · ⇧Tab or ← from the first card: blank note · ⌘N new note · in the notepad ⌘↩ saves, ↩ is a new line. Hovering a card shows Copy / Open / Pin / Delete.
Mouse: click paste, ⌘-click copy only, ⌥-click plain, ⇧-click (or ⇧↩) combine several cards into one copy, app badge on a card = only that app, right-click menu, drag out.

---

## 11. Deliberate differences from the original spec

- No hover-1-second preview popover on cards (no room in the 320 px window) → Space / right-click → Preview instead.
- Pins are reordered with ⌘←/⌘→, not drag-and-drop (mouse drag is used for native drag-out).
- Display "all" = the shelf follows the screen with the pointer; not one window per screen.
- Text and links are dragged with the native drag plugin too (spec said HTML5 drag).
- Language setting has only System/English for now (no translations exist).

---

## 12. Known risks to check first on the Mac

1. **Window above the menu bar**: level 25 + transparent window. If macOS pushes it below the menu bar, look at
   `platform/macos/window.rs` (try NSStatusWindowLevel 25 vs higher, `setHidesOnDeactivate(false)`).
2. **Notch geometry/coordinates**: AppKit uses bottom-left origin; Tauri logical positions use top-left. Mouse location is
   flipped with the cached primary screen height in `geometry.rs`. External monitors and scaled resolutions need testing.
3. **Focus**: the shelf activates our app for keyboard input and hands focus back to `prev_pid` on close. Watch for the
   previous app not regaining focus, or the shelf closing immediately on open (`on_blur` race).
4. **Clipboard privacy prompt** (newer macOS): `accessBehavior` handled if available; onboarding links to System Settings.
   The `Privacy_Pasteboard` System Settings URL is a guess — verify it opens the right pane.
5. **Paste**: needs Accessibility; in dev, the permission is granted to the terminal/binary that runs it, and must be
   re-granted after rebuilding a signed app.
6. **Drag plugin**: `startDrag` with text items (`types: public.utf8-plain-text`, `public.url`) — verify it works; fall back to
   file drag (write a .txt) if not.
7. **Content protection**: `set_content_protected` hides from ⌘⇧4 and most recorders, but not all (test Zoom/Meet/QuickTime).
8. **Global shortcut ⌥Space** may clash with other apps (Raycast/Alfred). Errors are shown in Settings → Shortcuts.
9. `osascript` exports trigger Automation permission prompts the first time (Notes/Reminders).
10. The updater was removed on 2026-12-26 at Jaydeep's request. Add `tauri-plugin-updater` back (see git history of `updater.rs`) when there is a release server.

---

## 13. Before release (placeholders)

- `src-tauri/src/license.rs`: `EXPECTED_PRODUCT_ID` (None = accept any LemonSqueezy key — must be set!) and `BUY_URL`.
- `src-tauri/tauri.conf.json`: Developer ID signing identity + notarization (Apple ID / team / app-specific password via env vars, never committed).
- About tab support email (`support@notchboard.app` is a placeholder), real icon (`design/icon-source.png` → `npx tauri icon design/icon-source.png -o src-tauri/icons`; keep `src-tauri/icons/tray.png` as a 44 px template image).
- Name/domain availability check for "Notchboard".
- Pre-sell validation idea: landing page + LemonSqueezy pre-order before heavy polish.

---

## 14. Ideas / next steps (not started)

- Windows version later via the `platform` layer ("Notchboard Island" naming idea, ~$9–12).
- Restore previous clipboard after paste (optional setting in the spec, not built).
- Per-screen windows for "all displays".
- Translations (add a language setting then).
- Tests for the app layer are only manual; core logic is covered.

---

## 15. Notes from the Linux build session (useful gotchas)

- Cross-check macOS code from Linux: `cargo check -p notchboard --target aarch64-apple-darwin` with a stub C compiler
  (`CC_aarch64_apple_darwin` → script that writes an empty output file), needed only for objc2-exception-helper. On the Mac, just build normally.
- Tauri plugin-dialog 2.9: `ask`/`confirm`/`message` all need the `dialog:allow-message` permission.
- `window.confirm` may not work in the Tauri macOS webview → use the dialog plugin (`ask`).
- Vite 8: `build.minify` is a boolean (no esbuild).
- reqwest 0.13 features: `json`, `rustls`, `form` (default features off).
- Tray icon: use `icon_templated(...)` (old `icon_as_template` is deprecated).
- The browser preview reads the route once: change `?x` in the URL to switch between `#/notch`, `#/settings`, `#/onboarding`.
