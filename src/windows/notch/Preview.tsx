import { useEffect, useState } from "react";
import { getItemFull } from "../../lib/api";
import { useFileThumb } from "../../lib/hooks";
import type { FullView, Item } from "../../lib/types";
import { canEdit, canOpen, isKeptPrivate } from "./ContextMenu";

export default function Preview({ item, onOpen, onEdit, onClose }: { item: Item; onOpen: () => void; onEdit?: () => void; onClose: () => void }) {
  const [full, setFull] = useState<FullView | null | undefined>(undefined);

  const files = item.sensitive ? full?.files ?? [] : item.files;
  const thumb = useFileThumb({ ...item, files }, true);

  useEffect(() => {
    let live = true;
    getItemFull(item.id).then(
      (f) => live && setFull(f),
      () => live && onClose(),
    );
    return () => {
      live = false;
    };
  }, [item.id, onClose]);

  return (
    <div className="absolute inset-0 z-40 flex flex-col bg-(--popover) p-3" onMouseDown={(e) => e.stopPropagation()}>
      <div className="mb-2 flex items-center gap-2 text-[11px] text-ink/60">
        <span className="font-semibold text-ink/80 capitalize">{item.kind}</span>
        {item.sourceName && <span>· {item.sourceName}</span>}
        {item.meta.chars !== undefined && <span>· {item.meta.chars} chars</span>}
        {item.meta.width !== undefined && (
          <span>
            · {item.meta.width}×{item.meta.height}
          </span>
        )}
        <span className="flex-1" />
        {onEdit && canEdit(item) && (
          <button className="btn btn-sm" title="⌘E" onClick={onEdit}>
            Edit and paste
          </button>
        )}
        {canOpen(item) && (
          <button className="btn btn-sm btn-primary" title="⌘O" onClick={onOpen}>
            Open
          </button>
        )}
        <button className="btn btn-sm" onClick={onClose}>
          Close (Space)
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto rounded-md bg-(--well) p-2 text-[12px] text-ink/90 select-text">
        {full === undefined && <span className="text-ink/55">Loading…</span>}
        {full === null && <span className="text-ink/55">This item is no longer available.</span>}
        {full?.image ? (
          <img src={full.image} alt="" className="mx-auto max-h-full object-contain" />
        ) : full && full.text != null ? (
          <pre className={`m-0 break-words whitespace-pre-wrap ${item.kind === "code" ? "font-mono text-[11px]" : "font-sans"}`}>
            {item.sensitive && !isKeptPrivate(item) ? "••••••  (click the card to reveal)" : full.text}
          </pre>
        ) : files.length > 0 ? (
          <div className="flex h-full gap-3">
            {thumb && <img src={thumb.src} alt="" className={`h-full min-w-0 object-contain ${thumb.icon ? "max-w-[120px]" : "max-w-[60%] rounded"}`} />}
            <ul className="m-0 min-w-0 flex-1 list-none space-y-1 overflow-y-auto p-0 wrap-anywhere">
              {files.map((f) => (
                <li key={f.path} className={f.exists ? "" : "text-bad"}>
                  {f.path} {f.exists ? "" : "(missing)"}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}
