import { memo, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { startDrag } from "@crabnebula/tauri-plugin-drag";
import { errorText, getItemFull, prepareDrag, shelfSetInteractive } from "../../lib/api";
import { ago, bytes } from "../../lib/format";
import { isTauri } from "../../lib/tauri";
import type { Item } from "../../lib/types";
import { FileIcon, Lock, Pin } from "../../components/icons";
import { KINDS } from "./kinds";

export const CARD_W = 140;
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

  const kind = item.sensitive ? { label: "Sensitive", color: "var(--kind-sensitive)", icon: Lock } : KINDS[item.kind];
  const picture = item.kind === "image" && !item.sensitive && !!item.thumb;

  return (
    <div
      role="option"
      aria-selected={selected}
      className={`group relative flex shrink-0 flex-col overflow-hidden rounded-xl p-2.5 text-[11px] leading-[15px] text-ink/90 transition-[filter] hover:brightness-[0.97] dark:hover:brightness-125 ${picture ? "on-dark" : ""}`}
      style={{
        width,
        height,
        background: `linear-gradient(color-mix(in srgb, ${kind.color} 15%, var(--card)), var(--card-end) 75%)`,
        boxShadow: selected ? `0 0 0 2px ${accent}` : "inset 0 0 0 0.5px var(--card-line)",
      }}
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
          <img src={item.thumb} alt="" className="absolute inset-0 size-full object-cover" draggable={false} />
          <span className="absolute inset-0 bg-[linear-gradient(rgba(0,0,0,0.6),transparent_40%,transparent_60%,rgba(0,0,0,0.65))]" />
        </>
      )}
      <div className={`relative flex shrink-0 items-center gap-1 text-[10px] leading-3 ${compact ? "mb-1" : "mb-1.5"}`}>
        <kind.icon className="size-3 shrink-0" style={{ color: kind.color }} />
        <span className="truncate font-medium text-ink/75">{kind.label}</span>
        {compact && missing && <span className="text-bad">Missing</span>}
        {compact && item.pinned && <Pin className="size-2.5 shrink-0 text-ink/70" />}
        <span className={`ml-auto shrink-0 tabular-nums ${picture ? "text-ink/80" : "text-ink/60"}`}>{ago(item.lastUsedAt)}</span>
      </div>
      <Body item={item} revealed={revealed} compact={compact} onToggleTask={onToggleTask} />
      {!compact && (
        <div className={`relative mt-auto flex items-center gap-1 pt-1.5 text-[10px] leading-3 ${picture ? "text-ink/80" : "text-ink/60"}`}>
          {item.sourceIcon && <img src={item.sourceIcon} alt="" className="size-3.5 shrink-0" draggable={false} />}
          {missing ? <span className="text-bad">Missing</span> : item.sourceName && <span className="truncate">{item.sourceName}</span>}
          {item.tags.slice(0, 1).map((t) => (
            <span key={t} className="truncate">
              #{t}
            </span>
          ))}
          {item.pinned && <Pin className="ml-auto size-3 shrink-0 text-ink/75" />}
        </div>
      )}
      {number !== undefined && (
        <span className="absolute top-1.5 right-1.5 flex size-[18px] items-center justify-center rounded-md bg-ink text-[10px] font-bold text-(--card) shadow">
          {number}
        </span>
      )}
    </div>
  );
}

function Body({ item, revealed, compact, onToggleTask }: { item: Item; revealed: string | null; compact: boolean; onToggleTask: () => void }) {
  const lines = compact ? 2 : 7;
  const clamp = { display: "-webkit-box", WebkitLineClamp: lines, WebkitBoxOrient: "vertical" as const, overflow: "hidden" };

  if (item.sensitive) {
    const left = item.expiresAt ? Math.max(0, Math.ceil((item.expiresAt - Date.now()) / 1000)) : null;
    return (
      <div className="flex min-h-0 flex-col gap-1">
        <span className="truncate font-mono text-[13px] tracking-wider">{revealed ?? "••••••"}</span>
        {!compact && (
          <span className="text-[10px] leading-[13px] text-ink/60">
            {revealed ? "Hides in 5s" : left !== null ? `Click to reveal. Expires in ${left}s` : "Click to reveal"}
          </span>
        )}
      </div>
    );
  }

  switch (item.kind) {
    case "image":
      return (
        <div className="relative flex min-h-0 flex-1 items-end text-[10px] text-ink/85">
          {!item.thumb && <span className="text-ink/60">No preview</span>}
          {item.meta.width && !compact && (
            <span className="tabular-nums">
              {item.meta.width}×{item.meta.height}
            </span>
          )}
        </div>
      );
    case "link":
      return (
        <div className="flex min-h-0 flex-col gap-0.5">
          <span className={`truncate font-semibold text-ink ${compact ? "" : "text-[13px] leading-[18px]"}`}>{item.meta.domain ?? "Link"}</span>
          <span style={{ ...clamp, WebkitLineClamp: compact ? 1 : 4 }} className="break-all text-ink/60">
            {item.meta.title || item.snippet.replace(/^https?:\/\/[^/]+/, "") || item.preview}
          </span>
        </div>
      );
    case "file": {
      const first = item.files[0];
      const name = first?.name ?? item.preview;
      const ext = /\.([a-z0-9]{1,4})$/i.exec(name)?.[1];
      return (
        <div className="flex min-h-0 flex-col gap-1.5">
          {!compact && (
            <span className="relative -ml-1.5 w-9 shrink-0" style={{ color: KINDS.file.color }}>
              <FileIcon className="size-9" />
              {ext && <span className="absolute inset-x-0 bottom-[7px] text-center text-[8px] leading-none font-bold text-(--card) uppercase">{ext}</span>}
            </span>
          )}
          <span style={{ ...clamp, WebkitLineClamp: compact ? 1 : 2 }} className={`font-semibold ${compact ? "break-all" : "wrap-anywhere"}`}>
            {name}
          </span>
          {(item.files.length > 1 || item.meta.size !== undefined) && (
            <span className="text-ink/60">{item.files.length > 1 ? `+${item.files.length - 1} more` : bytes(item.meta.size)}</span>
          )}
        </div>
      );
    }
    case "color": {
      const hex = item.meta.hex ?? item.preview;
      return (
        <div className={`flex min-h-0 flex-1 gap-1.5 ${compact ? "items-center" : "flex-col"}`}>
          <span className={`rounded-lg ring-1 ring-ink/15 ring-inset ${compact ? "size-7 shrink-0" : "min-h-0 flex-1"}`} style={{ background: hex }} />
          <span className="truncate font-mono text-[12px] font-semibold">{hex}</span>
        </div>
      );
    }
    case "code":
      return (
        <pre style={{ ...clamp, WebkitLineClamp: compact ? 2 : 7 }} className="m-0 font-mono text-[10px] leading-[14px] whitespace-pre text-ink/85">
          {item.snippet}
        </pre>
      );
    case "task":
      return (
        <label className="flex min-h-0 items-start gap-1.5" onMouseDown={(e) => e.stopPropagation()} onMouseUp={(e) => e.stopPropagation()}>
          <input type="checkbox" checked={item.done} onChange={onToggleTask} className="mt-px size-3.5 shrink-0 appearance-none rounded-full border-[1.5px] border-ink/45 checked:border-emerald-400 checked:bg-emerald-400" />
          <span style={clamp} className={item.done ? "text-ink/55 line-through" : ""}>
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
