/** In-memory backend for the browser preview (no Tauri). Mirrors the Rust commands closely enough to test the UI. */
import * as bus from "./bus";
import { DEFAULT_SETTINGS } from "./defaults";
import type { Collection, ConfirmKind, ConfirmPayload, Item, LicenseStatus, ListQuery, QueueState, Settings } from "./types";

const now = Date.now();
const PAGE =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='453' height='640'><rect width='453' height='640' fill='#fff'/><text x='40' y='80' font-size='40' font-family='sans-serif'>Invoice</text><g fill='#ccc'><rect x='40' y='130' width='370' height='14'/><rect x='40' y='165' width='330' height='14'/><rect x='40' y='200' width='350' height='14'/></g></svg>`,
  );
const SWATCH =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='240' height='160'><defs><linearGradient id='g' x1='0' x2='1'><stop offset='0' stop-color='#ff7a59'/><stop offset='1' stop-color='#7a5cff'/></linearGradient></defs><rect width='240' height='160' fill='url(#g)'/><circle cx='70' cy='60' r='26' fill='#fff8'/></svg>`,
  );

let seq = 0;
function mk(p: Partial<Item> & Pick<Item, "kind" | "preview">, minutesAgo: number): Item {
  const t = now - minutesAgo * 60_000;
  return {
    id: `m${++seq}`, snippet: p.preview, meta: {}, files: [], createdAt: t, lastUsedAt: t, useCount: 0,
    pinned: false, sensitive: false, done: false, tags: [], ...p,
  };
}

let items: Item[] = [
  mk({ kind: "text", preview: "Dear Bill, the build is ready for testing on dev.", snippet: "Dear Bill,\nthe build is ready for testing on dev.\nRegards", sourceName: "Mail", meta: { chars: 58, lines: 3 } }, 1),
  mk({ kind: "link", preview: "github.com/tauri-apps/tauri", snippet: "https://github.com/tauri-apps/tauri", sourceName: "Safari", meta: { domain: "github.com" } }, 3),
  mk({ kind: "image", preview: "1200×800", thumb: SWATCH, sourceName: "Preview", meta: { width: 1200, height: 800 } }, 8),
  mk({ kind: "code", preview: "fn main() { println!(\"hi\"); }", snippet: "fn main() {\n    println!(\"hi\");\n}", sourceName: "Code", meta: { lines: 3 } }, 15),
  mk({ kind: "color", preview: "#FF5733", snippet: "#FF5733", sourceName: "Figma", meta: { hex: "#FF5733" } }, 30),
  mk({ kind: "file", preview: "holiday-photo.jpeg", files: [{ path: "/Users/me/holiday-photo.jpeg", name: "holiday-photo.jpeg", exists: true }], sourceName: "Finder" }, 41),
  mk({ kind: "file", preview: "website.zip", files: [{ path: "/Users/me/website.zip", name: "website.zip", exists: true }], sourceName: "Finder" }, 43),
  mk({ kind: "file", preview: "Invoice-December.pdf", files: [{ path: "/Users/me/Invoice-December.pdf", name: "Invoice-December.pdf", exists: true }], sourceName: "Finder" }, 45),
  mk({ kind: "task", preview: "call bank", snippet: "call bank", pinned: true, tags: ["home"] }, 60),
  mk({ kind: "note", preview: "idea: notch timer", snippet: "idea: notch timer" }, 90),
  mk({ kind: "link", preview: "tauri.app/start", snippet: "https://tauri.app/start", sourceName: "Safari", meta: { domain: "tauri.app" } }, 1440),
  mk({ kind: "text", preview: "Meeting moved to Thursday, same room.", sourceName: "Slack" }, 1450),
  mk({ kind: "text", preview: "Order 1042", sourceName: "Mail" }, 1460),
  mk({ kind: "text", preview: "Thanks, looks good to me!", sourceName: "Slack" }, 5 * 1440),
  mk({ kind: "text", preview: "Old address: 5 Lake View", sourceName: "Notes" }, 12 * 1440),
  mk({ kind: "reply", preview: "42 Hill Road, Pune 411001", snippet: "42 Hill Road\nPune 411001", meta: { title: "My address" } }, 200),
  mk({ kind: "text", preview: "482913", snippet: "482913", sensitive: true, expiresAt: now + 120_000, sourceName: "Messages" }, 0),
];
let collections: Collection[] = [{ id: "c1", name: "Client", emoji: "💼", sort: 0 }];
let settings: Settings = structuredClone(DEFAULT_SETTINGS);
let deleted: Item[] = [];
let cleared: Item[] = [];
let kept = false;
let mayPaste = false;
let unlocked = false;
let queue: QueueState = { collecting: false, left: 0, total: 0 };
let license: LicenseStatus = { valid: false, plan: "free", needsReconnect: false, devOverride: false };

function lockNow() {
  const all = settings.privacy.lock === "all" || settings.state.hidden;
  return { all: all && !unlocked, private: !unlocked, password: true };
}

function lockChanged() {
  bus.emit("lock:changed", lockNow());
  bus.emit("items:changed");
}
bus.on("shelf:close", () => {
  if (!unlocked || settings.privacy.lockAfterMin) return;
  unlocked = false;
  lockChanged();
});

function setQueue(q: QueueState) {
  queue = q;
  bus.emit("queue:changed", q);
}

/** Small stand-in for the Rust parser: "… 5pm" and "… in 10 min". */
function findTime(text: string): { at: number; text: string } | null {
  const rel = /\s+in (\d+) min$/i.exec(text);
  if (rel) return { at: Date.now() + Number(rel[1]) * 60_000, text: text.slice(0, rel.index) };
  const m = /\s+(?:at )?(\d{1,2})\s*(am|pm)$/i.exec(text);
  if (!m) return null;
  const d = new Date();
  d.setHours((Number(m[1]) % 12) + (m[2].toLowerCase() === "pm" ? 12 : 0), 0, 0, 0);
  if (d.getTime() < Date.now()) d.setDate(d.getDate() + 1);
  return { at: d.getTime(), text: text.slice(0, m.index) };
}

function changed() {
  bus.emit("items:changed");
}

function confirm(p: ConfirmPayload) {
  bus.emit("clip:confirm", p);
}

function list(q: ListQuery): Item[] {
  let out = items.filter((i) => !i.expiresAt || i.expiresAt > Date.now());
  if (q.filter === "notes") out = out.filter((i) => i.kind === "note" || i.kind === "task");
  else if (q.filter === "pinned") out = out.filter((i) => i.pinned);
  else if (q.filter === "replies") out = out.filter((i) => i.kind === "reply");
  else if (q.filter === "all") out = out.filter((i) => i.kind !== "reply");
  else if (q.filter === "image") out = out.filter((i) => i.kind === "image" || /\.(png|jpe?g)$/.test(i.files[0]?.name ?? ""));
  else if (q.filter !== "any") out = out.filter((i) => i.kind === q.filter);
  if (q.collectionId) out = out.filter((i) => i.collectionId === q.collectionId);
  if (q.source) out = out.filter((i) => i.sourceName === q.source);
  if (q.query) {
    let n = q.query.toLowerCase();
    const kind = /\b(image|link|file)s\b/.exec(n);
    if (kind) {
      out = out.filter((i) => i.kind === kind[1]);
      n = n.replace(kind[0], "").trim();
    }
    out = out.filter((i) => [i.snippet, i.preview, i.sourceName ?? "", i.meta.title ?? "", i.tags.join(" ")].join(" ").toLowerCase().includes(n));
  }
  out.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.lastUsedAt - a.lastUsedAt);
  return out.slice(q.offset, q.offset + (q.limit || 200));
}

export async function mockInvoke<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  const a = args as Record<string, any>;
  const r = (v: unknown) => v as T;
  const item = () => items.find((i) => i.id === a.id);
  const hides = (i?: Item) => !unlocked && (lockNow().all || (!!i?.sensitive && (settings.privacy.lock !== "off" || !i.expiresAt)));
  if (["get_item_full", "get_item_text", "copy_item", "paste_item", "delete_item", "pin_item", "set_private", "toggle_task", "open_link", "open_item"].includes(cmd) && hides(item())) throw "locked";
  if (cmd === "clear_history" && (lockNow().all || (!unlocked && items.some((i) => i.sensitive && !i.expiresAt)))) throw "locked";
  switch (cmd) {
    case "lock_state":
      return r(lockNow());
    case "unlock":
      await new Promise((ok) => window.setTimeout(ok, 500));
      unlocked = true;
      settings = { ...settings, state: { ...settings.state, hidden: false } };
      bus.emit("settings:changed", settings);
      lockChanged();
      return r(null);
    case "hide_everything":
      confirm({ kind: "cleared", label: "Everything is hidden", preview: "Clipboard cleared" });
      settings = { ...settings, state: { ...settings.state, hidden: true } };
      unlocked = false;
      bus.emit("shelf:close");
      bus.emit("settings:changed", settings);
      lockChanged();
      return r(null);
    case "privacy_report":
      return r({
        items: items.length, private: items.filter((i) => i.sensitive).length, bytes: 4_300_000, saved: true,
        tallies: [
          { what: "since", n: 0, lastAt: now - 9 * 86_400_000 }, { what: "private", n: 14, lastAt: now - 3_600_000 },
          { what: "password", n: 6, lastAt: now - 7_200_000 }, { what: "ignored", n: 3, lastAt: now - 7_200_000 },
          { what: "cleared", n: 11, lastAt: now - 3_600_000 }, { what: "refused", n: 1, lastAt: now - 5 * 3_600_000 }, { what: "licence", n: 2, lastAt: now - 2 * 86_400_000 },
        ],
      });
    case "get_settings":
      return r(settings);
    case "set_settings": {
      if (settings.privacy.lock !== "off" && !unlocked && JSON.stringify(a.settings.privacy) !== JSON.stringify(settings.privacy)) throw "locked";
      const lock = settings.privacy.lock;
      settings = a.settings;
      bus.emit("settings:changed", settings);
      if (lock !== settings.privacy.lock) lockChanged();
      return r(settings);
    }
    case "set_paused":
      settings = { ...settings, state: { ...settings.state, paused: a.paused } };
      bus.emit("settings:changed", settings);
      return r(settings);
    case "get_geometry":
      return r(null);
    case "app_info":
      return r({ version: "0.1.0 (browser preview)", pro: license.valid, dataDir: "~/Library/Application Support/com.notchboard.app" });
    case "get_items":
      if (lockNow().all) return r([]);
      return r(list(a.query).map((i) => (hides(i) ? { ...i, preview: "", snippet: "", meta: {}, thumb: undefined, tags: [], files: i.files.map((f) => ({ ...f, path: "", name: "" })) } : i)));
    case "get_counts": {
      const n = (f: ListQuery["filter"]) => list({ filter: f, limit: 999, offset: 0 }).length;
      return r({ link: n("link"), image: n("image"), file: n("file"), code: n("code"), color: n("color"), pinned: n("pinned"), todo: items.filter((i) => i.kind === "task" && !i.done).length });
    }
    case "get_item_full": {
      const it = items.find((i) => i.id === a.id);
      return r(it ? { text: it.files.length || it.thumb ? null : it.snippet, image: it.thumb ?? null, files: it.files } : null);
    }
    case "latest_files":
      return r({
        screenshot: { path: "/Users/you/Desktop/Screenshot 2026-12-26 at 10.02.11.png", name: "Screenshot 2026-12-26 at 10.02.11.png", at: Date.now() - 120_000, thumb: SWATCH },
        download: { path: "/Users/you/Downloads/invoice-1042.pdf", name: "invoice-1042.pdf", at: Date.now() - 3 * 3600_000, thumb: PAGE },
        blocked: false,
      });
    case "keep_latest": {
      const path = String(a.path);
      const name = path.split("/").pop()!;
      const it = mk({ kind: "file", preview: name, files: [{ path, name, exists: true }], sourceName: path.includes("Downloads") ? "Downloads" : "Screenshots" }, 0);
      items = [...items.filter((i) => i.pinned), it, ...items.filter((i) => !i.pinned && i.files[0]?.path !== path)];
      changed();
      return r(it);
    }
    case "file_thumb": {
      const name = items.find((i) => i.id === a.id)?.files[0]?.name ?? "";
      return r(name.endsWith(".zip") ? { src: SWATCH, icon: true } : name.endsWith(".pdf") ? { src: PAGE, icon: false } : { src: SWATCH, icon: false });
    }
    case "copy_item":
    case "paste_item": {
      const it = items.find((i) => i.id === a.id);
      if (it) {
        it.lastUsedAt = Date.now();
        changed();
      }
      if (cmd === "paste_item" && !mayPaste) throw "no_accessibility";
      if (settings.confirm.confirmOwnCopies && it) confirm({ kind: it.kind as ConfirmKind, label: "Copied", preview: it.preview });
      if (settings.history.closeShelfOnCopy && !kept) bus.emit("shelf:close");
      return r(null);
    }
    case "get_item_text":
      return r(items.find((i) => i.id === a.id)?.snippet ?? "");
    case "paste_text":
      items = [mk({ kind: "text", preview: a.text, snippet: a.text }, 0), ...items];
      changed();
      if (!mayPaste) throw "no_accessibility";
      if (!kept) bus.emit("shelf:close");
      return r(null);
    case "tip_shown":
      settings = { ...settings, state: { ...settings.state, tipsSeen: { ...settings.state.tipsSeen, [a.id]: a.count } } };
      bus.emit("settings:changed", settings);
      return r(null);
    case "shelf_set_kept":
      kept = a.kept;
      return r(null);
    case "paste_index":
      throw license.valid ? "no_accessibility" : "pro_required";
    case "restore_item":
      items = [...items, ...deleted.filter((i) => i.id === a.id)].sort((x, y) => Number(y.pinned) - Number(x.pinned) || y.lastUsedAt - x.lastUsedAt);
      deleted = deleted.filter((i) => i.id !== a.id);
      changed();
      return r(null);
    case "delete_item":
      deleted = [...deleted, ...items.filter((i) => i.id === a.id)];
      items = items.filter((i) => i.id !== a.id);
      changed();
      return r(null);
    case "pin_item": {
      const pins = items.filter((i) => i.pinned).length;
      if (a.pinned && !license.valid && pins >= 3) throw "pin_limit";
      items = items.map((i) => (i.id === a.id ? { ...i, pinned: a.pinned } : i));
      changed();
      return r(null);
    }
    case "set_private":
      items = items.map((i) => (i.id === a.id ? { ...i, sensitive: a.private } : i));
      changed();
      return r(null);
    case "toggle_task":
      items = items.map((i) => (i.id === a.id ? { ...i, done: !i.done } : i));
      changed();
      return r(null);
    case "set_collection":
      if (!license.valid) throw "pro_required";
      items = items.map((i) => (i.id === a.id ? { ...i, collectionId: a.collectionId ?? undefined } : i));
      changed();
      return r(null);
    case "capture": {
      const text = String(a.text).trim();
      if (!text) return r(null);
      const task = /^t /i.test(text);
      const plain = text.replace(/^[tn] /i, "");
      const found = task ? findTime(plain) : null;
      const body = found?.text ?? plain;
      const it = mk({ kind: task ? "task" : "note", preview: body, snippet: body, remindAt: found?.at }, 0);
      items = [it, ...items];
      changed();
      confirm({ kind: it.kind as ConfirmKind, label: found ? "Reminder set" : task ? "Task saved" : "Note saved", preview: it.preview });
      return r(it);
    }
    case "parse_reminder":
      return r(findTime(String(a.text)));
    case "reminder_action":
      items = items.map((i) =>
        i.id !== a.id ? i : { ...i, done: a.action === "done" || i.done, remindAt: a.action === "snooze" ? Date.now() + a.minutes * 60_000 : undefined },
      );
      changed();
      bus.emit("reminder:changed", null);
      return r(null);
    case "save_reply": {
      const old = items.find((i) => i.id === a.reply.id);
      if (!old && !license.valid && items.filter((i) => i.kind === "reply").length >= 3) throw "reply_limit";
      const fields = { kind: "reply", preview: a.reply.text, snippet: a.reply.text, meta: { title: a.reply.name || undefined } } as const;
      items = old ? items.map((i) => (i === old ? { ...i, ...fields } : i)) : [mk(fields, 0), ...items];
      changed();
      return r(null);
    }
    case "copy_image_text":
      if (!license.valid) throw "pro_required";
      confirm({ kind: "text", label: "Text copied (12 chars)", preview: "Invoice 2041" });
      return r(null);
    case "fix_text": {
      if (!license.valid) throw "pro_required";
      const t = items.find((i) => i.id === a.id)?.snippet ?? "";
      const out = a.fix === "upper" ? t.toUpperCase() : a.fix === "oneLine" ? t.split(/\s+/).join(" ") : t;
      items = [mk({ kind: "text", preview: out, snippet: out }, 0), ...items];
      changed();
      return r(null);
    }
    case "queue_get":
      return r(queue);
    case "queue_start":
      if (!license.valid) throw "pro_required";
      setQueue({ collecting: true, left: 0, total: 0 });
      return r(null);
    case "queue_set":
      if (!license.valid) throw "pro_required";
      setQueue({ collecting: false, left: a.ids.length, total: a.ids.length });
      return r(null);
    case "queue_clear":
      setQueue({ collecting: false, left: 0, total: 0 });
      return r(null);
    case "save_note": {
      const n = a.note;
      const kind = n.task ? "task" : "note";
      const fields = { kind, preview: n.text, snippet: n.text, tags: n.tags, pinned: n.pinned, remindAt: n.remindAt, lastUsedAt: Date.now() } as const;
      const old = items.find((i) => i.id === n.id);
      const it: Item = old ? { ...old, ...fields, done: n.task && old.done } : { ...mk(fields, 0), done: !!n.done };
      items = old ? items.map((i) => (i.id === it.id ? it : i)) : [it, ...items];
      changed();
      if (!n.restore) confirm({ kind, label: old ? "Changes saved" : n.remindAt ? "Reminder set" : n.task ? "Task saved" : "Note saved", preview: it.preview });
      return r(it);
    }
    case "clear_history":
      cleared = items.filter((i) => i.kind !== "reply" && !(a.keepPinned && i.pinned));
      items = items.filter((i) => !cleared.includes(i));
      changed();
      return r(cleared.length);
    case "undo_clear": {
      const n = cleared.length;
      items = [...items, ...cleared];
      cleared = [];
      changed();
      return r(n);
    }
    case "get_collections":
      return r(collections);
    case "save_collection": {
      if (!license.valid) throw "pro_required";
      const c = { ...a.collection, id: a.collection.id || `c${Date.now()}` };
      collections = [...collections.filter((x) => x.id !== c.id), c];
      bus.emit("collections:changed");
      return r(c);
    }
    case "delete_collection":
      collections = collections.filter((c) => c.id !== a.id);
      bus.emit("collections:changed");
      return r(null);
    case "prepare_drag":
      throw "Drag-out works only in the Mac app";
    case "license_status":
      return r(license);
    case "license_activate":
      if (String(a.key).trim().length < 8) throw "This licence key could not be activated.";
      license = { valid: true, plan: "pro", email: "you@example.com", keyHint: "••••-DEMO", needsReconnect: false, devOverride: false };
      bus.emit("license:changed", license);
      return r(license);
    case "license_deactivate":
      license = { valid: false, plan: "free", needsReconnect: false, devOverride: false };
      bus.emit("license:changed", license);
      return r(license);
    case "request_accessibility":
      window.setTimeout(() => (mayPaste = true), 2000);
      return r(false);
    case "check_permissions":
      return r({ accessibility: mayPaste, clipboard: "granted" });
    case "running_apps":
      return r([{ bundle: "com.apple.Safari", name: "Safari" }, { bundle: "com.tinyspeck.slackmacgap", name: "Slack" }]);
    case "copy_text":
      confirm({ kind: "text", label: `Text copied (${String(a.text).length} chars)`, preview: String(a.text).slice(0, 40), sourceName: "Notchboard" });
      return r(null);
    case "shortcut_errors":
      return r([]);
    case "shelf_close":
      bus.emit("shelf:close");
      return r(null);
    case "finish_onboarding":
      settings = { ...settings, state: { ...settings.state, onboardingDone: true, onboardedAt: Date.now() } };
      return r(null);
    default:
      return r(null);
  }
}
