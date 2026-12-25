import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { colorFormats } from "../../lib/format";
import type { Collection, Item, TextFix } from "../../lib/types";

export type MenuAction =
  | "copy"
  | "copyPlain"
  | "paste"
  | "pastePlain"
  | "pin"
  | "private"
  | "preview"
  | "open"
  | "reveal"
  | "copyPath"
  | "delete"
  | "copyRgb"
  | "copyHsl"
  | "pick"
  | "edit"
  | "toNote"
  | "toTask"
  | "toReply"
  | "imageText"
  | { fix: TextFix }
  | { collection: string | null };

const FIXES: [TextFix, string][] = [
  ["upper", "UPPERCASE"],
  ["lower", "lowercase"],
  ["title", "Title Case"],
  ["oneLine", "Join into One Line"],
  ["blankLines", "Remove Empty Lines"],
  ["json", "Tidy JSON"],
];

interface Props {
  item: Item;
  x: number;
  y: number;
  pro: boolean;
  pinsEnabled: boolean;
  collections: Collection[] | null;
  notes: boolean;
  replies: boolean;
  fixes: boolean;
  imageText: boolean;
  clickPastes: boolean;
  editing: boolean;
  onAction: (a: MenuAction) => void;
  onClose: () => void;
}

/** Hidden by the user, so it can be used like any card once unlocked. Private copies we found ourselves expire. */
export const isKeptPrivate = (i: Item) => i.sensitive && !i.expiresAt;
export const canOpen = (i: Item) => (!i.sensitive || isKeptPrivate(i)) && (i.kind === "link" || i.kind === "image" || (i.kind === "file" && i.files.some((f) => f.exists)));
export const canEdit = (i: Item) => !i.sensitive && ["text", "link", "code", "color"].includes(i.kind);
export const isImageFile = (i: Item) => i.kind === "file" && i.files.length === 1 && /\.(png|jpe?g|heic|tiff?|gif|webp)$/i.test(i.files[0].name);

export default function ContextMenu({ item, x, y, pro, pinsEnabled, collections, notes, replies, fixes, imageText, clickPastes, editing, onAction, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  const [sub, setSub] = useState<string | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const box = el.offsetParent as HTMLElement | null;
    const maxW = box?.clientWidth ?? window.innerWidth;
    const maxH = box?.clientHeight ?? window.innerHeight;
    setPos({
      x: Math.max(4, Math.min(x, maxW - el.offsetWidth - 4)),
      // A long menu may reach over the strip beside the notch.
      y: Math.min(Math.max(4, y), maxH - el.offsetHeight - 4),
    });
  }, [x, y]);

  useEffect(() => {
    const away = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener("mousedown", away, true);
    return () => window.removeEventListener("mousedown", away, true);
  }, [onClose]);

  const files = item.kind === "file" || item.kind === "image";
  const text = !files && item.kind !== "color";
  const reply = item.kind === "reply";
  const formats = item.kind === "color" && !item.sensitive ? colorFormats(item.meta.hex ?? item.preview) : null;

  const entry = (label: string, a: MenuAction, opts: { danger?: boolean; hint?: string; disabled?: boolean; keep?: boolean } = {}) => (
    <button
      key={label}
      disabled={opts.disabled}
      className={`group/entry flex w-full items-center rounded-[5px] px-2 py-[2px] text-left disabled:opacity-40 ${
        opts.danger ? "hover:bg-red-600 hover:text-white" : "hover:bg-[var(--accent)] hover:text-[var(--on-accent)]"
      }`}
      onMouseEnter={() => opts.keep || setSub(null)}
      onClick={() => {
        onAction(a);
        onClose();
      }}
    >
      {label}
      {opts.hint && <span className="ml-auto pl-4 text-ink/55 group-hover/entry:text-inherit">{opts.hint}</span>}
    </button>
  );
  const submenu = (id: string, label: string, enabled: boolean, up: boolean, children: React.ReactNode) => (
    <div className="relative" onMouseEnter={() => setSub(id)}>
      <button
        disabled={!enabled}
        aria-haspopup="menu"
        className={`flex w-full items-center rounded-[5px] px-2 py-[2px] text-left disabled:opacity-40 ${sub === id && enabled ? "bg-[var(--accent)] text-[var(--on-accent)]" : ""}`}
      >
        {label} {enabled ? "" : "(Pro)"}
        <span className="ml-auto pl-4 opacity-60">▸</span>
      </button>
      {sub === id && enabled && (
        <div className={`absolute ${up ? "-bottom-1" : "-top-1"} ${pos.x > 300 ? "right-full" : "left-full"} min-w-[150px] rounded-lg border border-ink/10 bg-(--popover) p-1 whitespace-nowrap shadow-2xl`}>{children}</div>
      )}
    </div>
  );
  const sep = (k: string) => <div key={k} className="my-0.5 h-px bg-ink/10" />;

  return (
    <div
      ref={ref}
      className="absolute z-50 w-max min-w-[180px] rounded-lg border border-ink/10 bg-(--popover) p-1 text-[12px] text-ink shadow-2xl"
      style={{ left: pos.x, top: pos.y }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {(item.kind === "note" || item.kind === "task" || reply) && entry("Edit", "edit", { hint: "⌘E" })}
      {entry("Copy", "copy", { hint: clickPastes ? "⌘↩\u{FE0E}" : "↩\u{FE0E}" })}
      {text && entry("Copy as Plain Text", "copyPlain", { hint: clickPastes ? undefined : "⌥↩\u{FE0E}" })}
      {formats && entry(`Copy ${formats.rgb}`, "copyRgb")}
      {formats && entry(`Copy ${formats.hsl}`, "copyHsl")}
      {entry("Paste", "paste", { hint: clickPastes ? "↩\u{FE0E}" : "⌘↩\u{FE0E}" })}
      {text && entry("Paste as Plain Text", "pastePlain", { hint: clickPastes ? "⌥↩\u{FE0E}" : undefined })}
      {editing && canEdit(item) && entry("Edit and Paste…", "edit", { hint: "⌘E" })}
      {!files && !reply && !item.sensitive && entry("Combine with Other Cards", "pick", { hint: "⇧ click" })}
      {sep("s1")}
      {pinsEnabled && !reply && entry(item.pinned ? "Unpin" : "Pin", "pin", { hint: "⌘P" })}
      {!reply && (!item.sensitive || isKeptPrivate(item)) && entry(item.sensitive ? "Stop Hiding" : "Make Private", "private")}
      {collections && !reply &&
        submenu("collection", "Add to Collection", pro, false, (
          <>
            {item.collectionId && entry("Remove from collection", { collection: null }, { keep: true })}
            {collections.length === 0 && <div className="px-2 py-1 text-ink/55">No collections yet</div>}
            {collections.map((c) => entry(`${c.emoji ?? ""} ${c.name}`.trim(), { collection: c.id }, { disabled: c.id === item.collectionId, keep: true }))}
          </>
        ))}
      {entry("Preview", "preview", { hint: "Space" })}
      {canOpen(item) && entry(item.kind === "link" ? "Open Link" : "Open", "open", { hint: "⌘O" })}
      {files && entry("Show in Finder", "reveal")}
      {item.kind === "file" && entry("Copy File Path", "copyPath")}
      {imageText && (item.kind === "image" || isImageFile(item)) && entry(pro ? "Copy Text from Image" : "Copy Text from Image (Pro)", "imageText")}
      {fixes && text && !reply && item.kind !== "link" && !item.sensitive && submenu("fix", "Fix Text", pro, true, FIXES.map(([fix, label]) => entry(label, { fix }, { keep: true })))}
      {(item.kind === "text" || item.kind === "link") &&
        !item.sensitive &&
        (notes || replies) &&
        submenu("save", "Save as", true, true, (
          <>
            {notes && entry("Note", "toNote", { keep: true })}
            {notes && item.kind === "text" && entry("Task", "toTask", { keep: true })}
            {replies && entry("Reply", "toReply", { keep: true })}
          </>
        ))}
      {sep("s2")}
      {entry("Delete", "delete", { danger: true, hint: "⌫" })}
    </div>
  );
}
