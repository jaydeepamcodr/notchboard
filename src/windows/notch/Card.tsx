import { memo, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { startDrag } from "@crabnebula/tauri-plugin-drag";
import { errorText, getItemFull, prepareDrag, shelfSetInteractive } from "../../lib/api";
import { ago, bytes } from "../../lib/format";
import { isTauri } from "../../lib/tauri";
import type { Item } from "../../lib/types";
import { FileIcon, Globe, Lock, Pin } from "../../components/icons";

export const CARD_W = 132;
export const GRID_W = 124;

interface Props {
  item: Item;
  selected: boolean;
  number?: number;
  compact: boolean;
  width: number;
  height: number;
  accent: string;
  onSelect: () => void;
  onActivate: (e: ReactMouseEvent) => void;
  onMenu: (e: ReactMouseEvent) => void;
  onToggleTask: () => void;
  onError: (msg: string) => void;
}

const DRAG_THRESHOLD = 5;

function Card({ item, selected, number, compact, width, height, accent, onSelect, onActivate, onMenu, onToggleTask, onError }: Props) {
  const [revealed, setRevealed] = useState<string | null>(null);
  const down = useRef<{ x: number; y: number } | null>(null);
  const dragging = useRef(false);
  const missing = item.kind === "file" && item.files.length > 0 && item.files.every((f) => !f.exists);

  useEffect(() => {
    if (!revealed) return;
    const t = window.setTimeout(() => setRevealed(null), 5000);
    return () => window.clearTimeout(t);
  }, [revealed]);

  async function beginDrag() {
    dragging.current = true;
    await shelfSetInteractive(true);
    try {
      const p = await prepareDrag(item.id);
      if (!isTauri) throw "Drag-out works only in the Mac app";
      if (p.paths.length > 0) {
        await startDrag({ item: p.paths, icon: p.icon });
      } else if (p.text) {
        const types = item.kind === "link" ? ["public.url", "public.utf8-plain-text"] : ["public.utf8-plain-text"];
        await startDrag({ item: { data: p.text, types }, icon: p.icon });
      }
    } catch (e) {
      onError(errorText(e));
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
    if (!d || dragging.current || missing || (item.sensitive && !revealed)) return;
    if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > DRAG_THRESHOLD) {
      down.current = null;
      void beginDrag();
    }
  }

  function onMouseUp(e: ReactMouseEvent) {
    if (!down.current) return;
    down.current = null;
    if (item.sensitive && !revealed && !e.metaKey) {
      getItemFull(item.id).then((f) => setRevealed(f?.text ?? ""));
      return;
    }
    onActivate(e);
  }

  const tint =
    item.kind === "note" ? "bg-amber-300/15" : item.kind === "task" ? "bg-emerald-400/15" : "bg-white/[0.07]";

  return (
    <div
      role="option"
      aria-selected={selected}
      className={`group relative flex shrink-0 flex-col overflow-hidden rounded-[10px] ${tint} p-2 text-[11px] leading-[14px] text-white/90 transition-colors hover:bg-white/[0.12]`}
      style={{ width, height, boxShadow: selected ? `0 0 0 2px ${accent}` : undefined }}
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
      <Body item={item} revealed={revealed} compact={compact} onToggleTask={onToggleTask} />
      <div className="mt-auto flex items-center gap-1 pt-1 text-[10px] text-white/40">
        {item.sourceIcon && <img src={item.sourceIcon} alt="" className="size-3 shrink-0" draggable={false} />}
        {item.pinned && <Pin className="size-2.5 shrink-0 text-white/60" />}
        {item.tags.slice(0, 1).map((t) => (
          <span key={t} className="truncate rounded bg-white/10 px-1">#{t}</span>
        ))}
        {missing && <span className="rounded bg-red-500/30 px-1 text-red-200">Missing</span>}
        <span className="ml-auto shrink-0">{ago(item.lastUsedAt)}</span>
      </div>
      {number !== undefined && (
        <span className="absolute top-1 right-1 flex size-4 items-center justify-center rounded bg-white/90 text-[10px] font-bold text-black">
          {number}
        </span>
      )}
    </div>
  );
}

function Body({ item, revealed, compact, onToggleTask }: { item: Item; revealed: string | null; compact: boolean; onToggleTask: () => void }) {
  const lines = compact ? 2 : 6;
  const clamp = { display: "-webkit-box", WebkitLineClamp: lines, WebkitBoxOrient: "vertical" as const, overflow: "hidden" };

  if (item.sensitive) {
    const left = item.expiresAt ? Math.max(0, Math.ceil((item.expiresAt - Date.now()) / 1000)) : null;
    return (
      <div className="flex min-h-0 flex-col gap-1">
        <span className="flex items-center gap-1 text-amber-300">
          <Lock className="size-3" /> Sensitive
        </span>
        <span className="truncate font-mono tracking-wider">{revealed ?? "••••••"}</span>
        <span className="text-[10px] text-white/40">{revealed ? "Hides in 5s" : left !== null ? `Expires in ${left}s · click to reveal` : "Click to reveal"}</span>
      </div>
    );
  }

  switch (item.kind) {
    case "image":
      return (
        <div className="-m-2 mb-0 flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black/30">
          {item.thumb ? (
            <img src={item.thumb} alt="" className="max-h-full max-w-full object-contain" draggable={false} />
          ) : (
            <span className="text-white/40">Image</span>
          )}
          {item.meta.width && !compact && (
            <span className="absolute top-1.5 left-1.5 rounded bg-black/60 px-1 text-[9px] text-white/80">
              {item.meta.width}×{item.meta.height}
            </span>
          )}
        </div>
      );
    case "link":
      return (
        <div className="flex min-h-0 flex-col gap-0.5">
          <span className="flex items-center gap-1 font-semibold text-white">
            <Globe className="size-3 shrink-0 text-sky-300" />
            <span className="truncate">{item.meta.domain ?? "Link"}</span>
          </span>
          <span style={{ ...clamp, WebkitLineClamp: compact ? 1 : 4 }} className="break-all text-white/60">
            {item.meta.title || item.snippet.replace(/^https?:\/\/[^/]+/, "") || item.preview}
          </span>
        </div>
      );
    case "file": {
      const first = item.files[0];
      return (
        <div className="flex min-h-0 flex-col gap-0.5">
          <span className="flex items-center gap-1">
            <FileIcon className="size-3.5 shrink-0 text-white/70" />
            <span className="truncate font-semibold">{first?.name ?? item.preview}</span>
          </span>
          <span className="text-white/50">
            {item.files.length > 1 ? `+${item.files.length - 1} more` : bytes(item.meta.size)}
          </span>
        </div>
      );
    }
    case "color": {
      const hex = item.meta.hex ?? item.preview;
      return (
        <div className="flex min-h-0 flex-1 items-center gap-2">
          <span className="size-8 shrink-0 rounded-md ring-1 ring-white/20" style={{ background: hex }} />
          <span className="font-mono font-semibold">{hex}</span>
        </div>
      );
    }
    case "code":
      return (
        <pre style={{ ...clamp, WebkitLineClamp: compact ? 2 : 7 }} className="m-0 font-mono text-[10px] leading-[13px] whitespace-pre text-emerald-200/90">
          {item.snippet}
        </pre>
      );
    case "task":
      return (
        <label className="flex min-h-0 items-start gap-1.5" onMouseDown={(e) => e.stopPropagation()} onMouseUp={(e) => e.stopPropagation()}>
          <input type="checkbox" checked={item.done} onChange={onToggleTask} className="mt-0.5 accent-emerald-400" />
          <span style={clamp} className={item.done ? "text-white/40 line-through" : ""}>
            {item.snippet}
          </span>
        </label>
      );
    default:
      return (
        <span style={clamp} className="break-words whitespace-pre-line">
          {item.snippet || item.preview}
        </span>
      );
  }
}

export default memo(Card);
