import { useEffect, useState } from "react";
import { getItemFull } from "../../lib/api";
import type { FullView, Item } from "../../lib/types";

export default function Preview({ item, onClose }: { item: Item; onClose: () => void }) {
  const [full, setFull] = useState<FullView | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    getItemFull(item.id).then((f) => live && setFull(f));
    return () => {
      live = false;
    };
  }, [item.id]);

  return (
    <div className="absolute inset-0 z-40 flex flex-col bg-[#111113]/97 p-3" onMouseDown={(e) => e.stopPropagation()}>
      <div className="mb-2 flex items-center gap-2 text-[11px] text-white/50">
        <span className="font-semibold text-white/80 capitalize">{item.kind}</span>
        {item.sourceName && <span>· {item.sourceName}</span>}
        {item.meta.chars !== undefined && <span>· {item.meta.chars} chars</span>}
        {item.meta.width !== undefined && (
          <span>
            · {item.meta.width}×{item.meta.height}
          </span>
        )}
        <button className="ml-auto rounded px-2 py-0.5 text-white/70 hover:bg-white/10" onClick={onClose}>
          Close (Space)
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto rounded-md bg-black/40 p-2 text-[12px] text-white/90 select-text">
        {full === undefined && <span className="text-white/40">Loading…</span>}
        {full === null && <span className="text-white/40">This item is no longer available.</span>}
        {full?.image ? (
          <img src={full.image} alt="" className="mx-auto max-h-full object-contain" />
        ) : full?.text !== undefined ? (
          <pre className={`m-0 break-words whitespace-pre-wrap ${item.kind === "code" ? "font-mono text-[11px]" : "font-sans"}`}>
            {item.sensitive ? "••••••  (click the card to reveal)" : full.text}
          </pre>
        ) : item.files.length > 0 ? (
          <ul className="m-0 list-none space-y-1 p-0">
            {item.files.map((f) => (
              <li key={f.path} className={f.exists ? "" : "text-red-300"}>
                {f.path} {f.exists ? "" : "(missing)"}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
