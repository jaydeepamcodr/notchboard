import { invoke } from "@tauri-apps/api/core";
import { mockInvoke } from "./mock";
import { isTauri } from "./tauri";
import type {
  Counts,
  FileThumb,
  AppInfo, Collection, DragPayload, FullView, Geometry, Item, LicenseStatus, NoteInput, ListQuery, Permissions, QueueState,
  Reminder, RunningApp, Settings, TextFix, UpdateInfo,
} from "./types";

function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  return isTauri ? invoke<T>(cmd, args) : mockInvoke<T>(cmd, args);
}

/** Commands reject with a plain string; normalise to a message. */
export function errorText(e: unknown): string {
  return typeof e === "string" ? e : e instanceof Error ? e.message : String(e);
}

export const getSettings = () => call<Settings>("get_settings");
export const setSettings = (settings: Settings) => call<Settings>("set_settings", { settings });
export const setPaused = (paused: boolean, minutes?: number) => call<Settings>("set_paused", { paused, minutes });
export const getGeometry = () => call<Geometry | null>("get_geometry");
export const appInfo = () => call<AppInfo>("app_info");
export const markSeen = () => call<void>("mark_seen");
export const finishOnboarding = (choices: { confirm: boolean; history: boolean; capture: boolean; sensitive: boolean; hover: boolean }) =>
  call<void>("finish_onboarding", { choices });

export const getItems = (query: ListQuery) => call<Item[]>("get_items", { query });
export const getItemFull = (id: string) => call<FullView | null>("get_item_full", { id });
export const copyItem = (id: string, plain = false) => call<void>("copy_item", { id, plain });
export const pasteItem = (id: string, plain = false) => call<void>("paste_item", { id, plain });
export const pasteIndex = (index: number) => call<void>("paste_index", { index });
export const deleteItem = (id: string) => call<void>("delete_item", { id });
export const restoreItem = (id: string) => call<void>("restore_item", { id });
export const pinItem = (id: string, pinned: boolean) => call<void>("pin_item", { id, pinned });
export const reorderPins = (ids: string[]) => call<void>("reorder_pins", { ids });
export const setCollection = (id: string, collectionId: string | null) => call<void>("set_collection", { id, collectionId });
export const toggleTask = (id: string) => call<void>("toggle_task", { id });
export const clearHistory = (keepPinned: boolean) => call<number>("clear_history", { keepPinned });
export const capture = (text: string) => call<Item | null>("capture", { text });
export const saveNote = (note: NoteInput) => call<Item | null>("save_note", { note });

export const getCounts = () => call<Counts>("get_counts");
export const fileThumb = (id: string, large = false) => call<FileThumb | null>("file_thumb", { id, large });
export const parseReminder = (text: string) => call<{ at: number; text: string } | null>("parse_reminder", { text });
export const getReminder = () => call<Reminder | null>("get_reminder");
export const reminderAction = (id: string, action: "done" | "snooze" | "dismiss", minutes?: number) => call<void>("reminder_action", { id, action, minutes });
export const saveReply = (reply: { id?: string; name: string; text: string }) => call<void>("save_reply", { reply });
export const copyImageText = (id: string) => call<void>("copy_image_text", { id });
export const fixText = (id: string, fix: TextFix) => call<void>("fix_text", { id, fix });
export const queueGet = () => call<QueueState>("queue_get");
export const queueStart = () => call<void>("queue_start");
export const queueSet = (ids: string[]) => call<void>("queue_set", { ids });
export const queueClear = () => call<void>("queue_clear");

export const getCollections = () => call<Collection[]>("get_collections");
export const saveCollection = (collection: Collection) => call<Collection>("save_collection", { collection });
export const deleteCollection = (id: string) => call<void>("delete_collection", { id });

export const prepareDrag = (id: string) => call<DragPayload>("prepare_drag", { id });
export const openLink = (id: string) => call<void>("open_link", { id });
export const copyFilePath = (id: string) => call<void>("copy_file_path", { id });
export const copyText = (text: string) => call<void>("copy_text", { text });
export const openItem = (id: string) => call<void>("open_item", { id });
export const revealItem = (id: string) => call<void>("reveal_item", { id });

export const shelfSetInteractive = (interactive: boolean) => call<void>("shelf_set_interactive", { interactive });
export const shelfClose = (restoreFocus = true) => call<void>("shelf_close", { restoreFocus });
export const shelfOpen = () => call<void>("shelf_open");
export const shortcutErrors = () => call<string[]>("shortcut_errors");

export const checkPermissions = () => call<Permissions>("check_permissions");
export const requestAccessibility = () => call<boolean>("request_accessibility");
export const openSystemSettings = (pane: "accessibility" | "automation" | "clipboard") => call<void>("open_system_settings", { pane });
export const runningApps = () => call<RunningApp[]>("running_apps");

export const licenseStatus = () => call<LicenseStatus>("license_status");
export const licenseActivate = (key: string) => call<LicenseStatus>("license_activate", { key });
export const licenseDeactivate = () => call<LicenseStatus>("license_deactivate");
export const openBuyPage = () => call<void>("open_buy_page");

export const setNotionToken = (token: string) => call<void>("set_notion_token", { token });
export const hasNotionToken = () => call<boolean>("has_notion_token");
export const testExport = () => call<void>("test_export");
export const exportHistory = (path: string) => call<void>("export_history", { path });
export const importHistory = (path: string) => call<number>("import_history", { path });

export const openSettings = (tab?: string) => call<void>("open_settings", { tab });
export const checkUpdate = () => call<UpdateInfo>("check_update");
export const installUpdate = () => call<void>("install_update");
