import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import * as api from "../../lib/api";
import { useAutoGrow } from "../../lib/hooks";
import type { Item } from "../../lib/types";
import { Logo } from "../../components/brand";
import { Copy, Trash } from "../../components/icons";
import { RowButton } from "./NotesView";

interface Draft {
  id?: string;
  saved?: string;
  name: string;
  text: string;
}

const EMPTY: Draft = { name: "", text: "" };
/** Kept while the app runs, so closing the shelf never loses what was being written. */
let kept: Draft = EMPTY;
const key = (d: Draft) => `${d.name}\n${d.text}`;

interface Props {
  items: Item[];
  searching: boolean;
  editId: string | null;
  onEditStarted: () => void;
  onPaste: (item: Item) => void;
  onBusy: (busy: boolean) => void;
  onError: (e: unknown) => void;
  say: (text: string, action?: { label: string; run: () => void }) => void;
}

export default function RepliesView({ items, searching, editId, onEditStarted, onPaste, onBusy, onError, say }: Props) {
  const [draft, setDraftState] = useState<Draft>(kept);
  const [focused, setFocused] = useState(false);
  const [saving, setSaving] = useState(false);
  const pad = useRef<HTMLTextAreaElement>(null);
  useAutoGrow(pad, draft.text);

  const setDraft = useCallback((d: Draft) => {
    kept = d;
    setDraftState(d);
  }, []);
  const replies = items.filter((i) => i.kind === "reply");
  const ready = draft.text.trim() !== "";

  useEffect(() => {
    onBusy(focused && ready);
    return () => onBusy(false);
  }, [focused, ready, onBusy]);

  async function edit(item: Item) {
    if (kept.id === item.id) return pad.current?.focus();
    if (kept.text.trim() && key(kept) !== kept.saved) return say("Save or clear the reply you're writing first.");
    try {
      const text = await api.getItemText(item.id);
      const d = { id: item.id, name: item.meta.title ?? "", text };
      setDraft({ ...d, saved: key(d) });
      pad.current?.focus();
    } catch (e) {
      onError(e);
    }
  }

  useEffect(() => {
    const item = editId && items.find((i) => i.id === editId);
    if (!item) return;
    onEditStarted();
    void edit(item);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId, items]);

  async function save() {
    if (!ready || saving) return;
    setSaving(true);
    try {
      await api.saveReply({ id: draft.id, name: draft.name, text: draft.text });
      setDraft(EMPTY);
    } catch (e) {
      onError(e);
    } finally {
      setSaving(false);
    }
  }

  async function remove(item: Item) {
    try {
      const text = await api.getItemText(item.id);
      await api.deleteItem(item.id);
      if (draft.id === item.id) setDraft(EMPTY);
      say("Reply deleted.", { label: "Undo", run: () => void api.saveReply({ name: item.meta.title ?? "", text }).catch(onError) });
    } catch (e) {
      onError(e);
    }
  }

  function insert(token: string) {
    const el = pad.current;
    const at = el?.selectionStart ?? draft.text.length;
    setDraft({ ...draft, text: draft.text.slice(0, at) + token + draft.text.slice(el?.selectionEnd ?? at) });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + token.length, at + token.length);
    });
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Enter" && e.metaKey) {
      e.preventDefault();
      void save();
    }
  }
  const focus = { onFocus: () => setFocused(true), onBlur: () => setFocused(false), onKeyDown: onKey };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      <section aria-label={draft.id ? "Edit reply" : "New reply"} className="paper flex max-h-[calc(100%-56px)] w-full shrink-0 flex-col rounded-[10px] bg-[#ffc54d]">
        <input
          {...focus}
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          placeholder="Name, like “My address”"
          aria-label="Name"
          className="mx-3 shrink-0 border-b border-ink/20 bg-transparent pt-2.5 pb-1.5 text-[13px] font-semibold outline-none placeholder:font-normal placeholder:text-ink/60"
        />
        <textarea
          {...focus}
          ref={pad}
          rows={1}
          value={draft.text}
          onChange={(e) => setDraft({ ...draft, text: e.target.value })}
          placeholder="Text you use often"
          aria-label="Text"
          className="pad-scroll mr-1 min-h-0 resize-none bg-transparent py-2 pr-2 pl-3 text-[13px] leading-[18px] outline-none placeholder:text-ink/60 motion-safe:transition-[height] motion-safe:duration-150"
        />
        <div className="flex shrink-0 items-center gap-1.5 p-2 pt-0.5">
          {(ready || draft.id) && (
            <div className="flex shrink-0 items-center gap-1 pl-1 text-[11px]">
              <span className="mr-1 text-ink/75">Add today's</span>
              {["date", "time"].map((t) => (
                <button key={t} title={`Adds {${t}}, filled in when you paste`} className="rounded border border-dashed border-ink/45 px-1.5 hover:bg-ink/10" onMouseDown={(e) => e.preventDefault()} onClick={() => insert(`{${t}}`)}>
                  {t}
                </button>
              ))}
            </div>
          )}
          <span className="flex-1" />
          {(draft.id || ready || draft.name) && (
            <button className="btn btn-quiet px-2" onClick={() => setDraft(EMPTY)}>
              {draft.id ? "Cancel" : "Clear"}
            </button>
          )}
          <button disabled={!ready || saving} className="btn btn-primary" onClick={() => void save()}>
            {draft.id ? "Save changes" : "Save reply"}
            <span className="font-normal opacity-80">{"⌘↩\u{FE0E}"}</span>
          </button>
        </div>
      </section>

      <section aria-label="Saved replies" className="flex min-h-0 min-w-0 flex-1 flex-col">
        {replies.length === 0 ? (
          <div className="flex flex-1 items-center gap-3 text-[12px] leading-4 text-ink/75">
            <Logo outline className="size-12 shrink-0 text-[var(--accent)]" />
            {searching ? "No replies match your search." : "Keep your address, bank details or email answers here and paste them with one click."}
          </div>
        ) : (
          <ul className="notes-scroll -mr-2 min-h-0 flex-1 overflow-y-auto pr-2">
            {replies.map((item) => (
              <li key={item.id} className={`group flex items-center gap-2 rounded-lg py-1.5 pr-1 pl-1.5 ${draft.id === item.id ? "bg-ink/[0.12]" : "hover:bg-ink/[0.07]"}`}>
                <button className="min-w-0 flex-1 text-left" title="Click to edit" onClick={() => void edit(item)}>
                  {item.meta.title && <span className="block truncate text-[12px] leading-[17px] font-semibold text-ink">{item.meta.title}</span>}
                  <span className={`line-clamp-2 text-[11px] leading-[15px] wrap-anywhere whitespace-pre-line ${item.meta.title ? "text-ink/70" : "text-ink"}`}>{item.snippet}</span>
                </button>
                <span className="flex shrink-0 gap-1">
                  <button className="btn btn-sm btn-tint" title="Paste into the app you were using" onClick={() => onPaste(item)}>
                    Paste
                  </button>
                  <RowButton
                    label="Copy"
                    onClick={() =>
                      void api
                        .copyItem(item.id)
                        .then(() => say("Copied. Press ⌘V to paste it."))
                        .catch(onError)
                    }
                  >
                    <Copy className="size-3.5" />
                  </RowButton>
                  <RowButton label="Delete" danger onClick={() => void remove(item)}>
                    <Trash className="size-3.5" />
                  </RowButton>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
