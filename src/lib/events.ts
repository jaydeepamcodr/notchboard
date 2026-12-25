import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import * as bus from "./bus";
import { isTauri } from "./tauri";
import type { ConfirmPayload, DropAt, LockState, Geometry, LicenseStatus, OpenVia, QueueState, Reminder, Settings } from "./types";

function sub<T>(name: string, cb: (p: T) => void): Promise<UnlistenFn> {
  if (!isTauri) return Promise.resolve(bus.on(name, (p) => cb(p as T)));
  return listen<T>(name, (e) => cb(e.payload));
}

export const onConfirm = (cb: (p: ConfirmPayload) => void) => sub("clip:confirm", cb);
export const onGeometry = (cb: (g: Geometry) => void) => sub("geometry:changed", cb);
export const onSettings = (cb: (s: Settings) => void) => sub("settings:changed", cb);
export const onItemsChanged = (cb: () => void) => sub("items:changed", cb);
export const onCollectionsChanged = (cb: () => void) => sub("collections:changed", cb);
export const onShelfOpen = (cb: (p: { via: OpenVia; pocket?: string | null; app?: string | null }) => void) => sub("shelf:open", cb);
export const onShelfClose = (cb: () => void) => sub("shelf:close", cb);
export const onLock = (cb: (l: LockState) => void) => sub("lock:changed", cb);
export const onReminder = (cb: (r: Reminder | null) => void) => sub("reminder:changed", cb);
export const onQueue = (cb: (q: QueueState) => void) => sub("queue:changed", cb);
export const onDropOver = (cb: (at: DropAt | null) => void) => sub("drop:over", cb);
export const onDropLand = (cb: (at: DropAt) => void) => sub("drop:land", cb);
/** One of our own cards is being dragged over the shelf (null = it left). */
export const onCardOver = (cb: (at: { x: number; y: number } | null) => void) => sub("card:over", cb);
export const onCardDrop = (cb: (at: { x: number; y: number }) => void) => sub("card:drop", cb);
export const onFullscreen = (cb: (hidden: boolean) => void) => sub("fullscreen:changed", cb);
export const onLicense = (cb: (s: LicenseStatus) => void) => sub("license:changed", cb);
export const onSettingsTab = (cb: (tab: string) => void) => sub("settings:tab", cb);
export const onShortcutErrors = (cb: (e: string[]) => void) => sub("shortcuts:errors", cb);

/** Subscribe to several events and return one cleanup function (for useEffect). */
export function subscribeAll(subs: Promise<UnlistenFn>[]): () => void {
  return () => subs.forEach((p) => p.then((off) => off()));
}
