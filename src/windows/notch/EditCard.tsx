import { useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import type { Item } from "../../lib/types";

interface Props {
  item: Item;
  onPaste: (text: string) => void;
  onCopy: (text: string) => void;
  onClose: () => void;
  onError: (e: unknown) => void;
}

export default function EditCard({ item, onPaste, onCopy, onClose, onError }: Props) {
  const [text, setText] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const ready = text !== null && text.trim() !== "";

  useEffect(() => {
    api.getItemText(item.id).then(setText, (e) => {
      onClose();
      onError(e);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);

  const loaded = text !== null;
  useEffect(() => {
    if (!loaded) return;
    const el = area.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  }, [loaded]);

  return (
    <div role="dialog" aria-label="Edit before pasting" className="absolute inset-0 z-40 flex flex-col gap-2 bg-(--popover) px-4 pt-3 pb-3.5">
      <textarea
        ref={area}
        aria-label="Text"
        value={text ?? ""}
        disabled={!loaded}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.metaKey && ready) {
            e.preventDefault();
            e.stopPropagation();
            onPaste(text);
          }
        }}
        className={`notes-scroll min-h-0 flex-1 resize-none rounded-lg bg-(--well) px-3 py-2 text-ink outline-none ${item.kind === "code" ? "font-mono text-[11px] leading-[16px]" : "text-[13px] leading-[18px]"}`}
      />
      <div className="flex shrink-0 items-center gap-1.5">
        <span className="mr-auto text-[11px] text-ink/70">The original card stays as it is.</span>
        <button className="btn btn-quiet" onClick={onClose}>
          Cancel
        </button>
        <button className="btn" disabled={!ready} onClick={() => ready && onCopy(text)}>
          Copy
        </button>
        <button className="btn btn-primary" disabled={!ready} onClick={() => ready && onPaste(text)}>
          Paste
          <span className="font-normal opacity-80">{"⌘↩\u{FE0E}"}</span>
        </button>
      </div>
    </div>
  );
}
