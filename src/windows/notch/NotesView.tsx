import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import * as api from "../../lib/api";
import { onLock, subscribeAll } from "../../lib/events";
import { ago, whenLabel } from "../../lib/format";
import { useAutoGrow } from "../../lib/hooks";
import type { Item } from "../../lib/types";
import { Logo } from "../../components/brand";
import { Bell, Close, Copy, LockLine, Pencil, Pin, PinLine, TaskCheck, Trash } from "../../components/icons";

interface Draft {
  id?: string;
  /** Text as last saved, to notice unsaved edits. */
  saved?: string;
  /** A private note. */
  secret?: boolean;
  task: boolean;
  text: string;
  tags: string[];
  pinned: boolean;
  remindAt?: number;
  /** The user removed the time we found in the text. */
  noTime?: boolean;
}

const EMPTY: Draft = { task: false, text: "", tags: [], pinned: false };
/** Kept while the app runs, so closing the shelf never loses what was being written. */
let kept: Draft = EMPTY;

type Show = "all" | "todo" | "notes";

interface Props {
  items: Item[];
  /** Understand "t ", "#tag" and a final "!" while typing. */
  shortcuts: boolean;
  pinsEnabled: boolean;
  reminders: boolean;
  animated: boolean;
  searching: boolean;
  /** Changes each time the shelf opens for writing. */
  focusKey: number;
  editId: string | null;
  onEditStarted: () => void;
  onBusy: (busy: boolean) => void;
  onError: (e: unknown) => void;
  say: (text: string, action?: { label: string; run: () => void }) => void;
}

export default function NotesView({ items, shortcuts, pinsEnabled, reminders, animated, searching, focusKey, editId, onEditStarted, onBusy, onError, say }: Props) {
  const [draft, setDraftState] = useState<Draft>(() => {
    // A private note is only open while it is unlocked; writing that isn't saved stays.
    if (kept.secret && kept.text === kept.saved) kept = EMPTY;
    return kept;
  });
  const [tagText, setTagText] = useState("");
  const [focused, setFocused] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sheet, setSheet] = useState(0);
  const [show, setShow] = useState<Show>("all");
  const [found, setFound] = useState<number | null>(null);
  const [picking, setPicking] = useState(false);
  const pad = useRef<HTMLTextAreaElement>(null);
  const lookForTime = reminders && draft.task && !draft.id && !draft.remindAt && !draft.noTime;
  const remindAt = draft.task && reminders ? draft.remindAt ?? (lookForTime ? found : null) : null;

  useEffect(() => {
    if (!lookForTime || draft.text.trim().includes("\n")) return setFound(null);
    let live = true;
    const t = window.setTimeout(() => void api.parseReminder(draft.text).then((f) => live && setFound(f?.at ?? null)), 150);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [lookForTime, draft.text]);

  const setDraft = useCallback((d: Draft) => {
    kept = d;
    setDraftState(d);
  }, []);

  useEffect(
    () =>
      subscribeAll([
        onLock((l) => {
          if (l.private && kept.secret && kept.text === kept.saved) setDraft(EMPTY);
        }),
      ]),
    [setDraft],
  );

  useAutoGrow(pad, `${sheet}${draft.text}`);

  useEffect(() => {
    if (searching) return;
    requestAnimationFrame(() => {
      const el = pad.current;
      el?.focus();
      el?.setSelectionRange(el.value.length, el.value.length);
    });
  }, [focusKey, sheet, searching]);

  useEffect(() => {
    onBusy(focused && draft.text.trim() !== "");
    return () => onBusy(false);
  }, [focused, draft.text, onBusy]);

  const edit = useCallback(
    async (item: Item) => {
      if (kept.id === item.id) return pad.current?.focus();
      if (kept.text.trim() && kept.text !== kept.saved) return say("Save or clear the note you're writing first.");
      try {
        const text = await api.getItemText(item.id);
        // A locked note is listed without its tags.
        const tags = item.sensitive ? (await api.getItems({ filter: "notes", limit: 5000, offset: 0 })).find((i) => i.id === item.id)?.tags ?? [] : item.tags;
        setDraft({ id: item.id, saved: text, secret: item.sensitive, task: item.kind === "task", text, tags, pinned: item.pinned, remindAt: item.remindAt });
        setPicking(false);
        setTagText("");
        setSheet((n) => n + 1);
      } catch (e) {
        onError(e);
      }
    },
    [onError, say, setDraft],
  );

  useEffect(() => {
    if (!editId) return;
    const item = items.find((i) => i.id === editId);
    if (!item) return;
    onEditStarted();
    void edit(item);
  }, [editId, items, edit, onEditStarted]);

  function clear() {
    setDraft(EMPTY);
    setPicking(false);
    setTagText("");
    setSheet((n) => n + 1);
  }

  function type(text: string) {
    let next = { ...draft, text };
    if (shortcuts && !draft.id && text.length > draft.text.length) {
      if (!draft.task && /^t /i.test(text)) next = { ...next, task: true, text: text.slice(2) };
      const tag = /(^|\s)#([\p{L}\p{N}_-]+)\s$/u.exec(next.text);
      if (tag) next = { ...next, text: next.text.slice(0, tag.index) + tag[1], tags: addTag(next.tags, tag[2]) };
    }
    setDraft(next);
  }

  function commitTag(raw: string) {
    setDraft({ ...draft, tags: addTag(draft.tags, raw) });
    setTagText("");
  }

  async function save() {
    let { text, tags, pinned } = draft;
    if (shortcuts && !draft.id) {
      if (pinsEnabled && / !$/.test(text)) {
        pinned = true;
        text = text.slice(0, -2);
      }
      const tag = /(^|\s)#([\p{L}\p{N}_-]+)$/u.exec(text);
      if (tag) {
        tags = addTag(tags, tag[2]);
        text = text.slice(0, tag.index);
      }
    }
    tags = addTag(tags, tagText);
    if (!text.trim() || saving) return;
    setSaving(true);
    try {
      let at = draft.task ? draft.remindAt : undefined;
      if (lookForTime) {
        const f = await api.parseReminder(text.trim());
        if (f) ({ at, text } = f);
      }
      const saved = await api.saveNote({ id: draft.id, task: draft.task, text: text.trim(), tags, pinned, remindAt: at });
      if (at && saved && !saved.remindAt) onError("reminder_limit");
      if (pinned && saved && !saved.pinned) onError("pin_limit");
      setShow("all");
      clear();
    } catch (e) {
      onError(e);
    } finally {
      setSaving(false);
    }
  }

  const lines = draft.task && !draft.id ? listLines(draft.text) : [];

  async function saveEach() {
    if (saving) return;
    setSaving(true);
    try {
      const tags = addTag(draft.tags, tagText);
      // Newest is listed first, so save from the bottom to keep the order.
      let full = false;
      for (const line of [...lines].reverse()) {
        const f = reminders ? await api.parseReminder(line) : null;
        const saved = await api.saveNote({ task: true, text: f?.text ?? line, tags, pinned: false, remindAt: f?.at });
        full ||= !!f && !saved?.remindAt;
      }
      if (full) onError("reminder_limit");
      setShow("all");
      clear();
    } catch (e) {
      onError(e);
    } finally {
      setSaving(false);
    }
  }

  async function remove(item: Item) {
    try {
      await api.deleteItem(item.id);
      if (draft.id === item.id) clear();
      say(item.kind === "task" ? "Task deleted." : "Note deleted.", {
        label: "Undo",
        run: () => void api.restoreItem(item.id).catch(onError),
      });
    } catch (e) {
      onError(e);
    }
  }

  async function run(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (e) {
      onError(e);
    }
  }

  function onPadKey(e: KeyboardEvent) {
    if (e.key === "Enter" && e.metaKey) {
      e.preventDefault();
      void save();
    }
  }

  const todo = items.filter((i) => i.kind === "task" && !i.done).length;
  const visible = useMemo(
    () =>
      items
        .filter((i) => show === "all" || (show === "todo" ? i.kind === "task" : i.kind === "note"))
        .sort((a, b) => Number(a.done) - Number(b.done)),
    [items, show],
  );
  const suggestions = useMemo(() => {
    const all = new Set(items.flatMap((i) => (i.sensitive ? [] : i.tags)));
    return [...all].filter((t) => !draft.tags.includes(t)).slice(0, 2);
  }, [items, draft.tags]);
  const ready = draft.text.trim() !== "";

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.section
          key={sheet}
          aria-label={draft.id ? "Edit note" : "New note"}
          className="relative flex max-h-[calc(100%-56px)] w-full shrink-0 flex-col paper rounded-[10px] bg-[#ffc54d]"
          initial={animated ? { opacity: 0, y: 16 } : false}
          animate={{ opacity: 1, y: 0, x: 0, rotate: 0 }}
          exit={animated ? { opacity: 0, x: 70, rotate: 5, scale: 0.85 } : { opacity: 0 }}
          transition={{ duration: animated ? 0.22 : 0 }}
        >
          <textarea
            ref={pad}
            rows={1}
            value={draft.text}
            onChange={(e) => type(e.target.value)}
            onKeyDown={onPadKey}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder={draft.task ? "What needs doing?" : "Write a note"}
            className="pad-scroll mr-1 min-h-0 resize-none motion-safe:transition-[height] motion-safe:duration-150 bg-transparent pt-2.5 pb-1.5 pr-2 pl-3 text-[13px] leading-[18px] outline-none placeholder:text-[#2a1d00]/60"
          />

          {picking && (
            <TimePicker
              value={draft.remindAt ?? found ?? undefined}
              onPick={(at) => {
                setDraft({ ...draft, remindAt: at });
                setPicking(false);
                pad.current?.focus();
              }}
              onClose={() => setPicking(false)}
            />
          )}
          {(ready || draft.id || draft.tags.length > 0) && (
            <div className="no-scrollbar flex h-7 shrink-0 items-center gap-1 overflow-x-auto px-3 text-[11px]">
              {remindAt && (
                <button
                  title="Remove the reminder"
                  className="mr-1 flex h-5 shrink-0 items-center gap-1.5 rounded bg-ink/15 px-1.5 font-semibold hover:bg-ink/25"
                  onClick={() => setDraft({ ...draft, remindAt: undefined, noTime: true })}
                >
                  <Bell className="size-3" />
                  {whenLabel(remindAt)}
                  <Close className="size-2" />
                </button>
              )}
              {draft.tags.map((t) => (
                <button
                  key={t}
                  title={`Remove #${t}`}
                  className="flex shrink-0 items-center gap-1 rounded bg-[#2a1d00]/15 px-1.5 py-0.5 font-medium hover:bg-[#2a1d00]/25"
                  onClick={() => setDraft({ ...draft, tags: draft.tags.filter((x) => x !== t) })}
                >
                  #{t}
                  <Close className="size-2" />
                </button>
              ))}
              <input
                value={tagText}
                onChange={(e) => (/[\s,]$/.test(e.target.value) ? commitTag(e.target.value) : setTagText(e.target.value))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.metaKey && tagText.trim()) {
                    e.preventDefault();
                    commitTag(tagText);
                  } else if (e.key === "Enter" && e.metaKey) {
                    e.preventDefault();
                    void save();
                  } else if (e.key === "Backspace" && !tagText) {
                    setDraft({ ...draft, tags: draft.tags.slice(0, -1) });
                  }
                }}
                placeholder="Add a tag"
                aria-label="Add a tag"
                className="w-[60px] min-w-[60px] flex-1 bg-transparent outline-none placeholder:text-[#2a1d00]/65"
              />
              {!tagText &&
                suggestions.map((t) => (
                  <button key={t} className="shrink-0 rounded border border-dashed border-[#2a1d00]/45 px-1.5 hover:bg-[#2a1d00]/10" onClick={() => commitTag(t)}>
                    #{t}
                  </button>
                ))}
            </div>
          )}

          <div className="flex shrink-0 items-center gap-1.5 p-2 pt-0.5">
            <div role="radiogroup" aria-label="Type" className="seg">
              {[false, true].map((task) => (
                <button
                  key={String(task)}
                  role="radio"
                  aria-checked={draft.task === task}
                  className={draft.task === task ? "is-on" : ""}
                  onClick={() => {
                    setDraft({ ...draft, task });
                    pad.current?.focus();
                  }}
                >
                  {task ? <TaskCheck className="size-3" /> : <Pencil className="size-3" />}
                  {task ? "Task" : "Note"}
                </button>
              ))}
            </div>
            {draft.task && reminders && (
              <button
                aria-expanded={picking}
                aria-label="Remind me"
                title="Remind me"
                className={`btn btn-sm btn-icon ${remindAt ? "btn-primary" : ""}`}
                onClick={() => setPicking(!picking)}
              >
                <Bell className="size-3.5" />
              </button>
            )}
            {pinsEnabled && (
              <button
                aria-pressed={draft.pinned}
                title={draft.pinned ? "Unpin" : "Keep at the front of the shelf"}
                className={`btn btn-sm ${draft.pinned ? "btn-primary" : ""}`}
                onClick={() => setDraft({ ...draft, pinned: !draft.pinned })}
              >
                <PinLine className="size-3" />
                {draft.pinned ? "Pinned" : "Pin"}
              </button>
            )}
            <span className="flex-1" />
            {(draft.id || ready) && (
              <button className="btn btn-quiet px-2" onClick={clear}>
                {draft.id ? "Cancel" : "Clear"}
              </button>
            )}
            {lines.length > 1 && (
              <button title="Save every line as its own task" className="btn px-2" onClick={() => void saveEach()}>
                Add {lines.length} tasks
              </button>
            )}
            <button
              disabled={!ready || saving}
              className={`btn btn-primary ${lines.length > 1 ? "px-2" : ""}`}
              onClick={() => void save()}
            >
              {draft.id ? "Save changes" : draft.task ? (lines.length > 1 ? "Add as one" : "Add task") : "Save note"}
              {lines.length < 2 && <span className="font-normal opacity-80">{"⌘↩\u{FE0E}"}</span>}
            </button>
          </div>
        </motion.section>
      </AnimatePresence>

      <section aria-label="Saved notes" className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="seg seg-soft mb-1 shrink-0 self-start">
          {(
            [
              ["all", "Everything"],
              ["todo", todo ? `To do (${todo})` : "To do"],
              ["notes", "Just notes"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} aria-pressed={show === id} className={show === id ? "is-on" : ""} onClick={() => setShow(id)}>
              {label}
            </button>
          ))}
        </div>
        {visible.length === 0 ? (
          <div className="flex flex-1 items-center gap-3 text-[12px] leading-4 text-ink/75">
            <Logo outline className="size-12 shrink-0 text-[var(--accent)]" />
            {searching ? "No notes match your search." : show === "todo" ? "Nothing to do. Switch the pad to Task to add one." : "Notes you save will be listed here."}
          </div>
        ) : (
          <ul className="notes-scroll -mr-2 min-h-0 flex-1 overflow-y-auto pr-2">
            <AnimatePresence initial={false}>
              {visible.map((item) => (
                <motion.li
                  key={item.id}
                  layout={animated ? "position" : false}
                  initial={animated ? { opacity: 0, x: -24 } : false}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className={`group relative flex items-start gap-2 rounded-lg py-1.5 pr-1 pl-1.5 ${draft.id === item.id ? "bg-ink/[0.12]" : "hover:bg-ink/[0.07]"}`}
                >
                  {item.kind === "task" ? (
                    <button
                      role="checkbox"
                      aria-checked={item.done}
                      aria-label={item.done ? "Mark as not done" : "Mark as done"}
                      className={`mt-px flex size-4 shrink-0 items-center justify-center rounded-[5px] border-[1.5px] transition-colors ${item.done ? "border-[var(--accent)] bg-[var(--accent)]" : "border-ink/50 hover:border-[var(--accent)]"}`}
                      onClick={() => void run(() => api.toggleTask(item.id))}
                    >
                      <svg viewBox="0 0 16 16" className="size-3 text-[var(--on-accent)]" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                        <motion.path d="m3 8.5 3.2 3.2L13 4.6" initial={false} animate={{ pathLength: item.done ? 1 : 0, opacity: item.done ? 1 : 0 }} transition={{ duration: 0.2 }} />
                      </svg>
                    </button>
                  ) : (
                    <span className="mx-0.5 mt-0.5 h-3.5 w-3 shrink-0 rounded-[3px] bg-[#ffc54d] shadow-[var(--card-shadow)]" />
                  )}
                  <button className="min-w-0 flex-1 text-left" title="Click to edit" onClick={() => void edit(item)}>
                    <span className={`line-clamp-2 text-[12px] leading-[17px] font-medium wrap-anywhere ${item.done ? "text-ink/60 line-through" : "text-ink"}`}>
                      {item.sensitive ? (
                        <span className="flex items-center gap-1.5">
                          <LockLine className="size-3 shrink-0" />
                          Private {item.kind}
                        </span>
                      ) : (
                        title(item)
                      )}
                    </span>
                    {!item.sensitive && rest(item) && <span className={`text-[11px] leading-[15px] wrap-anywhere whitespace-pre-line text-ink/70 ${draft.id === item.id ? "line-clamp-1" : "line-clamp-4"}`}>{rest(item)}</span>}
                    <span className="flex items-center gap-1.5 text-[10px] leading-[14px] text-ink/60">
                      {item.pinned && <Pin className="size-2.5" />}
                      {item.remindAt && !item.done ? (
                        <span className={`flex items-center gap-1 font-medium ${item.remindAt < Date.now() ? "text-alert" : "text-ink/80"}`}>
                          <Bell className="size-3" />
                          {whenLabel(item.remindAt)}
                        </span>
                      ) : (
                        ago(item.lastUsedAt)
                      )}
                      {!item.sensitive && item.tags.map((t) => (
                        <span key={t} className="truncate">
                          #{t}
                        </span>
                      ))}
                    </span>
                  </button>
                  <span className="flex shrink-0 gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                    <RowButton
                      label="Copy"
                      onClick={() =>
                        void run(async () => {
                          await api.copyItem(item.id);
                          say("Copied. Press ⌘V to paste it.");
                        })
                      }
                    >
                      <Copy className="size-3.5" />
                    </RowButton>
                    <RowButton label="Delete" danger onClick={() => void remove(item)}>
                      <Trash className="size-3.5" />
                    </RowButton>
                  </span>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </section>
    </div>
  );
}

const title = (i: Item) => (i.snippet || i.preview).split("\n")[0];
const rest = (i: Item) => (i.snippet || i.preview).split("\n").slice(1).join("\n").trim();

/** "- a", "2. b" and "[ ] c" lines become plain task texts. */
const listLines = (text: string) =>
  text
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)?(?:\[[ x]?\]\s+)?/i, "").trim())
    .filter(Boolean);

function addTag(tags: string[], raw: string): string[] {
  const t = raw.toLowerCase().replace(/[^\p{L}\p{N}_-]/gu, "");
  return t && !tags.includes(t) ? [...tags, t] : tags;
}

function TimePicker({ value, onPick, onClose }: { value?: number; onPick: (at: number) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [custom, setCustom] = useState(() => localInput(value ?? Date.now() + 60 * 60_000));
  useEffect(() => {
    const away = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (!box.current?.contains(el) && !el.closest("[aria-expanded]")) onClose();
    };
    window.addEventListener("mousedown", away, true);
    return () => window.removeEventListener("mousedown", away, true);
  }, [onClose]);
  const at = (days: number, hour: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    d.setHours(hour, 0, 0, 0);
    return d.getTime();
  };
  const evening = at(0, 18) > Date.now() + 60_000 ? at(0, 18) : null;
  const options: [string, number][] = [
    ["In 10 minutes", Date.now() + 10 * 60_000],
    ["In 1 hour", Date.now() + 60 * 60_000],
    ...(evening ? ([["This evening", evening]] as [string, number][]) : []),
    ["Tomorrow morning", at(1, 9)],
  ];
  const time = new Date(custom).getTime();
  return (
    <div ref={box} role="dialog" aria-label="Remind me" className="absolute top-2 right-2 z-30 w-[250px] rounded-lg bg-[#fff1cc] p-1 text-[12px] shadow-[0_4px_16px_rgba(0,0,0,0.35)]">
      {options.map(([label, ms]) => (
        <button key={label} className="flex w-full items-center rounded-[5px] px-2 py-1 text-left hover:bg-ink hover:text-[#ffc54d]" onClick={() => onPick(ms)}>
          {label}
          <span className="ml-auto text-[11px] opacity-70">{whenLabel(ms).replace(/^(Today|Tomorrow) /, "")}</span>
        </button>
      ))}
      <form
        className="mt-1 flex items-center gap-1 border-t border-ink/15 px-1 pt-1.5 pb-0.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (time > Date.now()) onPick(time);
        }}
      >
        <input type="datetime-local" aria-label="Date and time" value={custom} min={localInput(Date.now())} onChange={(e) => setCustom(e.target.value)} className="min-w-0 flex-1 bg-transparent text-[11px] outline-none" style={{ colorScheme: "light" }} />
        <button disabled={!(time > Date.now())} className="btn btn-sm btn-primary">
          Set
        </button>
      </form>
    </div>
  );
}

function localInput(ms: number): string {
  const d = new Date(ms);
  return new Date(ms - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function RowButton({ label, danger, onClick, children }: { label: string; danger?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button title={label} aria-label={label} className={`btn btn-sm btn-icon ${danger ? "btn-delete" : ""}`} onClick={onClick}>
      {children}
    </button>
  );
}
