import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "./tauri";
import type {
  Counts,
  FileThumb,
  AppInfo, Collection, DragPayload, FullView, Geometry, Item, LicenseStatus, NoteInput, ListQuery, Permissions, QueueState,
  LatestFiles, LockState, PrivacyReport, Reminder, RunningApp, Settings, TextFix,
} from "./types";

function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  // The sample data is only for the browser preview; release builds leave it out.
  if (import.meta.env.DEV && !isTauri) return import("./mock").then((m) => m.mockInvoke<T>(cmd, args));
  return invoke<T>(cmd, args);
}

/** Ask for Touch ID when something is locked, then try again. */
async function open<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await call<T>(cmd, args);
  } catch (e) {
    if (e !== "locked") throw e;
    await unlock();
    return call<T>(cmd, args);
  }
}

/** Commands reject with a plain string; normalise to a message. */
export function errorText(e: unknown): string {
  return typeof e === "string" ? e : e instanceof Error ? e.message : String(e);
}

export const getSettings = () => call<Settings>("get_settings");
export const setSettings = (settings: Settings) => open<Settings>("set_settings", { settings });
export const setPaused = (paused: boolean, minutes?: number) => call<Settings>("set_paused", { paused, minutes });
export const getGeometry = () => call<Geometry | null>("get_geometry");
export const appInfo = () => call<AppInfo>("app_info");
export const tipShown = (count: number) => call<void>("tip_shown", { count });
export const markSeen = () => call<void>("mark_seen");
export const finishOnboarding = (choices: { confirm: boolean; history: boolean; capture: boolean; sensitive: boolean; hover: boolean }) =>
  open<void>("finish_onboarding", { choices });

export const getItems = (query: ListQuery) => call<Item[]>("get_items", { query });
export const getItemFull = (id: string) => open<FullView | null>("get_item_full", { id });
/** All of the text; getItemFull only has enough to show. */
export const getItemText = (id: string) => open<string>("get_item_text", { id });
export const copyItem = (id: string, plain = false) => open<void>("copy_item", { id, plain });
export const pasteItem = (id: string, plain = false) => open<void>("paste_item", { id, plain });
export const pasteText = (text: string) => call<void>("paste_text", { text });
export const pasteIndex = (index: number) => open<void>("paste_index", { index });
export const deleteItem = (id: string) => open<void>("delete_item", { id });
export const restoreItem = (id: string) => call<void>("restore_item", { id });
export const pinItem = (id: string, pinned: boolean) => open<void>("pin_item", { id, pinned });
export const reorderPins = (ids: string[]) => open<void>("reorder_pins", { ids });
export const setCollection = (id: string, collectionId: string | null) => open<void>("set_collection", { id, collectionId });
/** Hide a card until it is unlocked, or stop hiding it. */
export const setPrivate = (id: string, on: boolean) => open<void>("set_private", { id, private: on });
export const toggleTask = (id: string) => open<void>("toggle_task", { id });
export const clearHistory = (keepPinned: boolean) => open<number>("clear_history", { keepPinned });
export const undoClear = () => call<number>("undo_clear");
export const capture = (text: string) => call<Item | null>("capture", { text });
export const saveNote = (note: NoteInput) => open<Item | null>("save_note", { note });

export const getCounts = () => call<Counts>("get_counts");
export const fileThumb = (id: string, large = false) => call<FileThumb | null>("file_thumb", { id, large });
export const parseReminder = (text: string) => call<{ at: number; text: string } | null>("parse_reminder", { text });
export const getReminder = () => call<Reminder | null>("get_reminder");
export const reminderAction = (id: string, action: "done" | "snooze" | "dismiss", minutes?: number) => call<void>("reminder_action", { id, action, minutes });
export const saveReply = (reply: { id?: string; name: string; text: string }) => open<void>("save_reply", { reply });
export const copyImageText = (id: string) => open<void>("copy_image_text", { id });
export const fixText = (id: string, fix: TextFix) => open<void>("fix_text", { id, fix });
export const queueGet = () => call<QueueState>("queue_get");
export const queueStart = () => call<void>("queue_start");
export const queueSet = (ids: string[]) => call<void>("queue_set", { ids });
export const queueClear = () => call<void>("queue_clear");

export const getCollections = () => call<Collection[]>("get_collections");
export const saveCollection = (collection: Collection) => call<Collection>("save_collection", { collection });
export const deleteCollection = (id: string) => open<void>("delete_collection", { id });

export const latestFiles = () => call<LatestFiles>("latest_files");
export const keepLatest = (path: string) => call<Item>("keep_latest", { path });

export const prepareDrag = (id: string) => call<DragPayload>("prepare_drag", { id });
export const openLink = (id: string) => open<void>("open_link", { id });
export const copyFilePath = (id: string) => open<void>("copy_file_path", { id });
export const copyText = (text: string) => call<void>("copy_text", { text });
export const openItem = (id: string) => open<void>("open_item", { id });
export const revealItem = (id: string) => open<void>("reveal_item", { id });

export const shelfSetInteractive = (interactive: boolean) => call<void>("shelf_set_interactive", { interactive });
export const shelfSetKept = (kept: boolean) => call<void>("shelf_set_kept", { kept });
export const shelfClose = (restoreFocus = true) => call<void>("shelf_close", { restoreFocus });
export const shelfOpen = () => call<void>("shelf_open");
export const shortcutErrors = () => call<string[]>("shortcut_errors");

export const checkPermissions = () => call<Permissions>("check_permissions");
export const requestAccessibility = () => call<boolean>("request_accessibility");
export const openSystemSettings = (pane: "accessibility" | "automation" | "clipboard" | "files") => call<void>("open_system_settings", { pane });
export const runningApps = () => call<RunningApp[]>("running_apps");

export const licenseStatus = () => call<LicenseStatus>("license_status");
export const licenseActivate = (key: string) => call<LicenseStatus>("license_activate", { key });
export const licenseDeactivate = () => call<LicenseStatus>("license_deactivate");
export const openBuyPage = () => call<void>("open_buy_page");

export const testExport = () => call<void>("test_export");
export const exportHistory = (path: string, password?: string) => open<void>("export_history", { path, password });
export const importHistory = (path: string, password?: string) => open<number>("import_history", { path, password });

export const lockState = () => call<LockState>("lock_state");
/** Shows the Touch ID window. Rejects with "cancelled" when it is closed. */
export const unlock = () => call<void>("unlock");
export const hideEverything = () => call<void>("hide_everything");
export const privacyReport = () => call<PrivacyReport>("privacy_report");

export const dropInto = (pocket?: string) => call<void>("drop_into", { pocket });
export const openWelcome = () => call<void>("open_welcome");
export const openSettings = (tab?: string) => call<void>("open_settings", { tab });
