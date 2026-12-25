import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { onShortcutErrors, subscribeAll } from "../../lib/events";
import { DEFAULT_SETTINGS } from "../../lib/defaults";
import type { Settings } from "../../lib/types";
import { Row, Section, ShortcutRecorder } from "./controls";
import type { TabProps } from "./types";

type Key = keyof Settings["shortcuts"];
const ROWS: { key: Key; label: string; hint?: string }[] = [
  { key: "toggleShelf", label: "Open or close the shelf" },
  { key: "capture", label: "Quick capture", hint: "Opens the shelf with the note field focused." },
  { key: "hide", label: "Hide everything", hint: "Clears the clipboard and locks Notchboard." },
  { key: "pause", label: "Pause or resume recording" },
  { key: "pasteLast", label: "Paste the last item", hint: "Needs Accessibility permission." },
  { key: "pasteNext", label: "Paste the next item in order", hint: "Only used while items are waiting. Needs Accessibility permission." },
];

const shelfKeys = (pastes: boolean): [string, string][] => [
  ["← → ↑ ↓", "Move between cards"],
  ["↩", pastes ? "Paste into the previous app" : "Copy"],
  ["⌘↩", pastes ? "Copy" : "Paste into the previous app"],
  ["⌥↩", pastes ? "Paste as plain text" : "Copy as plain text"],
  ["⌘1–9", "Paste item 1–9 (Pro)"],
  ["Space", "Preview"],
  ["⌘[ / ⌘]", "Previous or next pocket"],
  ["⌘E", "Edit, then paste"],
  ["⌘O", "Open the link, image or file"],
  ["⌘P", "Pin or unpin"],
  ["⌘Z", "Undo a delete"],
  ["⌘← ⌘→", "Move a pinned card"],
  ["⌫", "Delete"],
  ["⌘F", "Search"],
  ["Just type", "Search. ↩ saves it as a note when nothing matches"],
  ["⌘↩ while typing", "Save it as a note"],
  ["⇧Tab", "Write on the blank note"],
  ["Tab", "Switch between cards and pockets"],
  ["Esc", "Clear search, then close"],
];

export default function ShortcutsTab({ s, update }: TabProps) {
  const [errors, setErrors] = useState<string[]>([]);
  useEffect(() => {
    api.shortcutErrors().then(setErrors);
    return subscribeAll([onShortcutErrors(setErrors)]);
  }, []);

  return (
    <>
      <Section
        title="Global shortcuts"
        note={
          errors.length > 0 ? (
            <span className="text-red-500">Some shortcuts could not be registered (another app may use them): {errors.join("; ")}</span>
          ) : (
            "Click a shortcut and press the new keys. Backspace clears it, Esc cancels."
          )
        }
      >
        {ROWS.map((r) => (
          <Row key={r.key} label={r.label} hint={r.hint}>
            <ShortcutRecorder value={s.shortcuts[r.key]} fallback={DEFAULT_SETTINGS.shortcuts[r.key]} onChange={(v) => update((d) => void (d.shortcuts[r.key] = v))} />
          </Row>
        ))}
      </Section>
      <Section title="Inside the shelf">
        {shelfKeys(s.history.clickPastes).map(([k, label]) => (
          <Row key={k} label={label}>
            <kbd className="rounded bg-black/[0.06] px-1.5 py-0.5 font-sans text-[11px] dark:bg-white/10">{k}</kbd>
          </Row>
        ))}
      </Section>
    </>
  );
}
