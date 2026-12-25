import { memo, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { motion } from "motion/react";
import { startDrag } from "@crabnebula/tauri-plugin-drag";
import { errorText, getItemFull, prepareDrag, shelfSetInteractive } from "../../lib/api";
import { ago, bytes, whenLabel } from "../../lib/format";
import { useFileThumb } from "../../lib/hooks";
import { isTauri } from "../../lib/tauri";
import type { FileThumb, Item } from "../../lib/types";
import { onColor } from "../../components/brand";
import { Bell, Copy, LockLine, OpenOut, PasteIn, Pin, PinLine, ScanText, Trash } from "../../components/icons";
import { canOpen, isImageFile, isKeptPrivate, type MenuAction } from "./ContextMenu";

export const CARD_W = 190;
export const GRID_W = 136;

interface Props {
  item: Item;
  selected: boolean;
  /** Mark the selected card softly: the keyboard isn't being used. */
  quiet: boolean;
  number?: number;
  compact: boolean;
  width: number;
  height: number;
  animated: boolean;
  /** Seconds to wait before dropping in when the shelf opens; null = no opening animation. */
  dealDelay: number | null;
  picked?: number;
  onSelect: () => void;
  onActivate: (e: ReactMouseEvent) => void;
  onMenu: (e: ReactMouseEvent) => void;
  onToggleTask: () => void;
  pinsEnabled: boolean;
  imageText: boolean;
  clickPastes: boolean;
  onQuick: (a: MenuAction) => void;
  /** Show everything copied from the same app; not passed when that is on already. */
  onSource?: () => void;
  onError: (msg: string) => void;
  /** The card is picked up: the pockets become places to drop it. */
  onLift?: (e: ReactMouseEvent) => void;
  onLand?: () => void;
  /** Come up out of the pocket below, in place of dropping in from the notch. */
  fromPocket?: boolean;
}

const DRAG_THRESHOLD = 5;
const REVEAL_MS = 5000;
/** A card the user made private can be long, and is not a code to read off quickly. */
const REVEAL_KEPT_MS = 20_000;

function Card({ item: stored, selected, quiet, number, compact, width, height, animated, dealDelay, picked, onSelect, onActivate, onMenu, onToggleTask, pinsEnabled, imageText, clickPastes, onQuick, onSource, onError, onLift, onLand, fromPocket }: Props) {
  const [revealed, setRevealed] = useState<string | null>(null);
  const kept = isKeptPrivate(stored);
  const item = kept && revealed !== null ? { ...stored, sensitive: false } : stored;
  const down = useRef<{ x: number; y: number } | null>(null);
  const dragging = useRef(false);
  const [settled, setSettled] = useState(false);
  const missing = item.kind === "file" && item.files.length > 0 && item.files.every((f) => !f.exists);

  useEffect(() => {
    if (revealed === null) return;
    const t = window.setTimeout(() => setRevealed(null), kept ? REVEAL_KEPT_MS : REVEAL_MS);
    return () => window.clearTimeout(t);
  }, [revealed, kept]);

  useEffect(() => {
    const t = window.setTimeout(() => setSettled(true), 700);
    return () => window.clearTimeout(t);
  }, []);

  async function beginDrag() {
    dragging.current = true;
    await shelfSetInteractive(true);
    try {
      const p = await prepareDrag(item.id);
      if (!isTauri) throw "Drag-out works only in the Mac app";
      if (p.paths.length > 0) {
        await startDrag({ item: p.paths, icon: p.icon }, onLand);
      } else if (p.text) {
        const types = item.kind === "link" ? ["public.url", "public.utf8-plain-text"] : ["public.utf8-plain-text"];
        await startDrag({ item: { data: p.text, types }, icon: p.icon }, onLand);
      }
    } catch (e) {
      onError(errorText(e));
      onLand?.();
    } finally {
      dragging.current = false;
      await shelfSetInteractive(false);
    }
  }

  function onMouseDown(e: ReactMouseEvent) {
    if (e.button !== 0) return;
    down.current = { x: e.clientX, y: e.clientY };
    onSelect();
  }

  function onMouseMove(e: ReactMouseEvent) {
    const d = down.current;
    if (!d || dragging.current || missing || (item.sensitive && revealed === null)) return;
    if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > DRAG_THRESHOLD) {
      down.current = null;
      onLift?.(e);
      void beginDrag();
    }
  }

  function onMouseUp(e: ReactMouseEvent) {
    if (!down.current) return;
    down.current = null;
    if (item.sensitive && revealed === null && !e.metaKey && !e.shiftKey) {
      getItemFull(item.id).then((f) => setRevealed(f?.text ?? ""), (e) => onError(errorText(e)));
      return;
    }
    onActivate(e);
  }

  const filePicture = useFileThumb(item);
  const thumb = item.sensitive ? null : filePicture;
  const cover = item.kind === "image" && !item.sensitive ? item.thumb : thumb && !thumb.icon && !missing ? thumb.src : undefined;
  const picture = !!cover;
  const page = picture && item.kind === "file" && !isImageFile(item);
  const swatch = item.kind === "color" && !item.sensitive ? item.meta.hex ?? item.preview : null;
  const paper = item.kind === "note" && !item.sensitive;
  const denim = item.kind === "code" && !item.sensitive;
  const solid = paper || swatch !== null;
  const readable = imageText && !missing && (item.kind === "image" || isImageFile(item));
  const openable = canOpen(item);
  const fresh = Date.now() - item.createdAt < 1500;
  const enter = dealDelay !== null && fromPocket ? { opacity: 0, y: 70, scale: 0.6, rotate: 5 } : dealDelay !== null ? { opacity: 0, y: -26, rotate: -2 } : animated && fresh ? { opacity: 0, y: -30, scale: 0.85 } : false;

  return (
    <motion.div
      role="option"
      aria-selected={selected}
      className={`group relative flex shrink-0 flex-col overflow-hidden rounded-[10px] text-[12px] leading-4 ${compact ? "p-2.5" : "p-3"} ${
        paper ? "text-[#2a1d00]" : "text-ink"
      } ${picture || denim ? "on-dark" : ""}`}
      style={{
        width,
        height,
        background: swatch ?? (paper ? "#ffc54d" : denim ? "var(--color-denim)" : "var(--card)"),
        boxShadow: selected && !quiet ? `0 0 0 2px var(--accent)${solid ? ", inset 0 0 0 2px rgba(18,19,28,0.7)" : ""}` : "var(--card-shadow)",
        outline: picked ? `1.5px dashed ${paper ? "#2a1d00" : swatch ? onColor(swatch) : "var(--accent)"}` : undefined,
        outlineOffset: picked ? -5 : undefined,
      }}
      initial={enter}
      animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }}
      whileHover={animated ? { y: -3 } : undefined}
      whileTap={animated ? { scale: 0.97 } : undefined}
      transition={{ type: "spring", stiffness: 480, damping: 30, delay: settled ? 0 : dealDelay ?? 0 }}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
      onMouseLeave={() => (down.current = null)}
      onContextMenu={(e) => {
        e.preventDefault();
        onSelect();
        onMenu(e);
      }}
      title={missing ? "The file was moved or deleted" : undefined}
    >
      {picture && (
        <>
          <img src={cover} alt="" className={`absolute inset-0 size-full object-cover ${page ? "bg-white object-top" : ""}`} draggable={false} />
          <span className={`absolute inset-x-0 bottom-0 bg-[linear-gradient(transparent,rgba(0,0,0,0.75)_60%)] ${item.kind === "file" ? (compact ? "h-16" : "h-24") : "h-12"}`} />
        </>
      )}
      <Body item={item} thumb={missing ? null : thumb} revealed={revealed} compact={compact} height={height} onToggleTask={onToggleTask} />
      <div
        className={`relative ${picture && item.kind === "file" ? "" : "mt-auto"} flex items-center gap-1.5 pt-1.5 text-[10px] leading-3 ${paper || swatch || picture ? "opacity-85" : "opacity-65"}`}
        style={swatch ? { color: onColor(swatch) } : undefined}
      >
        {item.sourceIcon && <img src={item.sourceIcon} alt="" className="size-3.5 shrink-0" draggable={false} />}
        {missing ? (
          <span className="font-semibold">Missing</span>
        ) : item.kind === "reply" ? (
          <span>Saved reply</span>
        ) : item.tags.length > 0 ? (
          <span className="truncate">#{item.tags[0]}</span>
        ) : (
          item.sourceName && <span className="truncate">{item.sourceName}</span>
        )}
        <span className={`ml-auto shrink-0 tabular-nums flex items-center gap-1 ${picked ? "invisible" : ""} ${item.remindAt && item.remindAt < Date.now() ? "text-alert" : ""}`}>
          {item.remindAt && !item.done ? (
            <>
              <Bell className="size-3" />
              {whenLabel(item.remindAt)}
            </>
          ) : (
            item.kind !== "reply" && ago(item.lastUsedAt)
          )}
        </span>
        {kept && !item.sensitive && <LockLine className="size-2.5 shrink-0" />}
        {item.pinned && <Pin className="size-2.5 shrink-0" />}
      </div>
      {onSource && item.sourceName && (
        <button
          title={`Show everything from ${item.sourceName}`}
          aria-label={`Show everything from ${item.sourceName}`}
          className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-md bg-(--popover) text-[11px] font-semibold text-ink opacity-0 shadow-[0_1px_4px_rgba(0,0,0,0.3)] transition-opacity group-hover:opacity-100 hover:outline-2 hover:outline-[var(--accent)] focus-visible:opacity-100"
          onMouseDown={(e) => e.stopPropagation()}
          onMouseUp={(e) => e.stopPropagation()}
          onClick={onSource}
        >
          {item.sourceIcon ? <img src={item.sourceIcon} alt="" className="size-4" draggable={false} /> : item.sourceName[0]}
        </button>
      )}
      {!picked && number === undefined && (
        <div
          className={`absolute flex items-center gap-1 bg-(--popover) text-ink opacity-0 shadow-[0_2px_8px_rgba(0,0,0,0.3)] transition-opacity group-hover:opacity-100 focus-within:opacity-100 ${compact ? "right-1 bottom-1 rounded-lg p-0.5" : "inset-x-1.5 bottom-1.5 rounded-[9px] p-1"}`}
          onMouseDown={(e) => e.stopPropagation()}
          onMouseUp={(e) => e.stopPropagation()}
        >
          {compact ? (
            <QuickButton label={clickPastes ? "Copy" : "Paste"} onClick={() => onQuick(clickPastes ? "copy" : "paste")}>
              {clickPastes ? <Copy className="size-3.5" /> : <PasteIn className="size-3.5" />}
            </QuickButton>
          ) : (
            <button className="btn btn-sm btn-primary min-w-0 flex-1" title={clickPastes ? "Copy only (a click on the card pastes it)" : "Paste into the app you were using"} onClick={() => onQuick(clickPastes ? "copy" : "paste")}>
              {!openable && (clickPastes ? <Copy className="size-3.5" /> : <PasteIn className="size-3.5" />)}
              {clickPastes ? "Copy" : "Paste"}
            </button>
          )}
          {openable && (
            <QuickButton label={item.kind === "link" ? "Open link" : "Open"} onClick={() => onQuick("open")}>
              <OpenOut className="size-3.5" />
            </QuickButton>
          )}
          {readable && !compact && (
            <QuickButton label="Copy text from image" onClick={() => onQuick("imageText")}>
              <ScanText className="size-3.5" />
            </QuickButton>
          )}
          {pinsEnabled && !readable && item.kind !== "reply" && (
            <QuickButton label={item.pinned ? "Unpin" : "Pin"} on={item.pinned} onClick={() => onQuick("pin")}>
              <PinLine className="size-3.5" />
            </QuickButton>
          )}
          <QuickButton label="Delete" danger onClick={() => onQuick("delete")}>
            <Trash className="size-3.5" />
          </QuickButton>
        </div>
      )}
      {(number !== undefined || picked) && (
        <motion.span
          className={`absolute right-2 bottom-2 flex size-5 items-center justify-center rounded-full text-[11px] font-bold ${solid ? "bg-[#12131c] text-white" : "bg-[var(--accent)] text-[var(--on-accent)]"}`}
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", stiffness: 600, damping: 22 }}
        >
          {number ?? picked}
        </motion.span>
      )}
    </motion.div>
  );
}

function QuickButton({ label, on, danger, onClick, children }: { label: string; on?: boolean; danger?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button title={label} aria-label={label} className={`btn btn-sm btn-icon ${on ? "is-on" : ""} ${danger ? "btn-delete" : ""}`} onClick={onClick}>
      {children}
    </button>
  );
}

function clampLines(n: number) {
  return { display: "-webkit-box", WebkitLineClamp: n, WebkitBoxOrient: "vertical" as const, overflow: "hidden" };
}

/** Short copies are set large, longer ones smaller, so a card reads at a glance. */
function textSize(text: string, compact: boolean): { className: string; lines: number } {
  const rows = text.trim().split("\n").length;
  const n = rows > 4 ? Infinity : rows > 2 ? Math.max(text.trim().length, 15) : text.trim().length;
  if (compact) return n <= 24 ? { className: "text-[14px] leading-[18px] font-semibold", lines: 3 } : { className: "text-[12px] leading-4", lines: 4 };
  if (n <= 14) return { className: "text-[22px] leading-[26px] font-semibold tracking-tight", lines: 4 };
  if (n <= 60) return { className: "text-[15px] leading-5 font-medium", lines: 6 };
  return { className: "text-[12px] leading-4", lines: 8 };
}

function Body({ item, thumb, revealed, compact, height, onToggleTask }: { item: Item; thumb: FileThumb | null; revealed: string | null; compact: boolean; height: number; onToggleTask: () => void }) {
  if (item.sensitive) {
    const left = item.expiresAt ? Math.max(0, Math.ceil((item.expiresAt - Date.now()) / 1000)) : null;
    return (
      <div className="flex min-h-0 flex-col gap-2">
        {revealed !== null ? (
          <span className="font-mono text-[14px] leading-5 font-semibold break-all">{revealed}</span>
        ) : (
          <span className="flex flex-wrap gap-1.5" aria-label="Hidden">
            <span className="h-3 w-14 rounded-[3px] bg-ink/30" />
            <span className="h-3 w-9 rounded-[3px] bg-ink/30" />
            {!compact && <span className="h-3 w-20 rounded-[3px] bg-ink/30" />}
          </span>
        )}
        <span className="flex gap-1.5 text-[11px] leading-[15px] text-ink/70">
          <LockLine className="mt-px size-3 shrink-0" />
          {revealed !== null ? "Hides in 5s" : left !== null ? compact && height < 90 ? `Gone in ${left}s` : `Click to reveal. Gone in ${left}s` : "Click to show"}
        </span>
      </div>
    );
  }

  switch (item.kind) {
    case "image":
      return item.thumb ? null : <span className="text-ink/65">No preview</span>;
    case "link": {
      const path = item.meta.title || item.snippet.replace(/^https?:\/\/[^/]+\/?/, "");
      return (
        <div className="flex min-h-0 flex-col gap-1">
          <span style={clampLines(compact ? 1 : 3)} className={`font-semibold tracking-tight wrap-anywhere ${compact ? "text-[14px] leading-[18px]" : "text-[17px] leading-[21px]"}`}>
            {(item.meta.domain ?? item.preview).replace(/^www\./, "")}
          </span>
          {path && (
            <span style={clampLines(compact ? 1 : 3)} className="text-[11px] leading-[15px] break-all text-ink/65">
              {path}
            </span>
          )}
        </div>
      );
    }
    case "file": {
      const name = item.files[0]?.name ?? item.preview;
      const dot = name.lastIndexOf(".");
      const more = item.files.length > 1 ? `and ${item.files.length - 1} more` : null;
      if (thumb && !thumb.icon) {
        return (
          <div className="relative mt-auto flex flex-col">
            <span style={clampLines(compact ? 1 : 2)} className="font-semibold wrap-anywhere">
              {name}
            </span>
            {more && <span className="text-[11px] opacity-85">{more}</span>}
          </div>
        );
      }
      const ext = dot > 0 && name.length - dot <= 6 ? name.slice(dot + 1) : "";
      return (
        <div className="flex min-h-0 flex-col gap-1">
          {thumb && !compact ? (
            <img src={thumb.src} alt="" className="mb-1 size-16 object-contain" draggable={false} />
          ) : (
            ext && <span className={`font-bold tracking-tight text-[var(--accent)] uppercase ${compact ? "text-[14px] leading-[18px]" : "text-[26px] leading-7"}`}>{ext}</span>
          )}
          <span style={clampLines(compact ? 1 : 3)} className={`font-medium ${compact ? "break-all" : "wrap-anywhere"}`}>
            {ext && (!thumb || compact) ? name.slice(0, dot) : name}
          </span>
          {!compact && (item.files.length > 1 || item.meta.size !== undefined) && (
            <span className="text-[11px] text-ink/65">{more ?? bytes(item.meta.size)}</span>
          )}
        </div>
      );
    }
    case "reply":
      return (
        <div className="flex min-h-0 flex-col gap-0.5">
          {item.meta.title && (
            <span style={clampLines(compact ? 1 : 2)} className="text-[14px] leading-[18px] font-semibold wrap-anywhere">
              {item.meta.title}
            </span>
          )}
          <span style={clampLines(compact ? (item.meta.title ? 3 : 4) : 7)} className={`wrap-anywhere whitespace-pre-line ${item.meta.title ? "text-[11px] leading-[15px] text-ink/75" : ""}`}>
            {item.snippet}
          </span>
        </div>
      );
    case "color": {
      const hex = item.meta.hex ?? item.preview;
      return (
        <span className={`truncate font-semibold tracking-tight ${compact ? "text-[15px] leading-5" : "text-[20px] leading-6"}`} style={{ color: onColor(hex) }}>
          {hex}
        </span>
      );
    }
    case "code":
      return (
        <pre style={clampLines(compact ? Math.floor((height - 38) / 14) : 11)} className="m-0 font-mono text-[10px] leading-[14px] whitespace-pre">
          {item.snippet}
        </pre>
      );
    case "task": {
      const size = item.snippet.trim().includes("\n") ? { className: "text-[12px] leading-4" } : textSize(item.snippet, true);
      return (
        <div className="flex min-h-0 items-start gap-2">
          <label className="-m-1.5 shrink-0 p-1.5" aria-label="Done" onMouseDown={(e) => e.stopPropagation()} onMouseUp={(e) => e.stopPropagation()}>
            <input type="checkbox" checked={item.done} onChange={onToggleTask} className="peer sr-only" />
            <span className={`mt-px flex size-4 shrink-0 items-center justify-center rounded-[5px] border-[1.5px] transition-colors ${item.done ? "border-[var(--accent)] bg-[var(--accent)]" : "border-ink/50"}`}>
              <svg viewBox="0 0 16 16" className="size-3 text-[var(--on-accent)]" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <motion.path d="m3 8.5 3.2 3.2L13 4.6" initial={false} animate={{ pathLength: item.done ? 1 : 0, opacity: item.done ? 1 : 0 }} transition={{ duration: 0.2 }} />
              </svg>
            </span>
          </label>
          <span style={clampLines(compact ? 3 : 8)} className={`whitespace-pre-line wrap-anywhere ${size.className} transition-opacity ${item.done ? "line-through opacity-55" : ""}`}>
            {item.snippet}
          </span>
        </div>
      );
    }
    default: {
      const text = item.snippet || item.preview;
      const size = textSize(text, compact);
      return (
        <span style={clampLines(compact && size.lines > 3 ? Math.floor((height - 38) / 16) : size.lines)} className={`wrap-anywhere whitespace-pre-line ${size.className}`}>
          {text}
        </span>
      );
    }
  }
}

export default memo(Card);
