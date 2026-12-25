import { useEffect, useRef, useState } from "react";
import { ask, open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import * as api from "../../lib/api";
import { onCollectionsChanged, subscribeAll } from "../../lib/events";
import { isTauri } from "../../lib/tauri";
import type { Collection } from "../../lib/types";
import { Button, Row, Section, Select, SwitchRow, TextInput, Advanced } from "./controls";
import type { TabProps } from "./types";

const SIZES = [10, 50, 100, 500, 1000, 5000, 0];
const RETENTION = [1, 7, 30, 90, 365, 0];

export default function ClipboardTab({ s, update, pro }: TabProps) {
  const h = s.history;
  const off = !h.enabled;
  const [msg, setMsg] = useState<string | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const undoTimer = useRef<number | undefined>(undefined);

  async function clear(keepPinned: boolean) {
    const what = keepPinned ? "everything except pinned items" : "everything, including pinned items";
    const question = `Delete ${what} from your history? You can undo this for a minute.`;
    const ok = isTauri ? await ask(question, { title: "Clear History", kind: "warning", okLabel: "Delete", cancelLabel: "Cancel" }) : window.confirm(question);
    if (!ok) return;
    const n = await api.clearHistory(keepPinned);
    setMsg(`Deleted ${n} ${n === 1 ? "item" : "items"}.`);
    setCanUndo(n > 0);
    window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setCanUndo(false), 58_000);
  }

  async function undo() {
    setCanUndo(false);
    try {
      const n = await api.undoClear();
      setMsg(`Put back ${n} ${n === 1 ? "item" : "items"}.`);
    } catch (e) {
      setMsg(api.errorText(e));
    }
  }

  async function backup() {
    if (!isTauri) return setMsg("Export works in the Mac app.");
    const path = await saveDialog({ defaultPath: "Notchboard-backup.json", filters: [{ name: "JSON", extensions: ["json"] }] });
    if (!path) return;
    try {
      await api.exportHistory(path);
      setMsg("Backup saved.");
    } catch (e) {
      setMsg(api.errorText(e));
    }
  }

  async function restore() {
    if (!isTauri) return setMsg("Import works in the Mac app.");
    const path = await openDialog({ multiple: false, filters: [{ name: "JSON", extensions: ["json"] }] });
    if (!path || Array.isArray(path)) return;
    try {
      const n = await api.importHistory(path);
      setMsg(`Imported ${n} items.`);
    } catch (e) {
      setMsg(api.errorText(e));
    }
  }

  return (
    <>
      <Section title="History">
        <SwitchRow label="Keep a clipboard history" hint="When off, copies are still confirmed but nothing is saved." checked={h.enabled} onChange={(v) => update((d) => void (d.history.enabled = v))} />
        <Row label="Keep up to" pro locked={!pro} disabled={off} hint={pro ? undefined : "Free keeps the last 50 items."}>
          <Select
            value={h.maxItems}
            disabled={off || !pro}
            options={SIZES.map((n) => ({ value: n, label: n === 0 ? "Unlimited" : `${n} items` }))}
            onChange={(v) => update((d) => void (d.history.maxItems = v))}
          />
        </Row>
        <Row label="Delete items older than" disabled={off} hint="Pinned items, notes and tasks are never deleted automatically.">
          <Select
            value={h.retentionDays}
            disabled={off}
            options={RETENTION.map((n) => ({ value: n, label: n === 0 ? "Never" : n === 1 ? "1 day" : `${n} days` }))}
            onChange={(v) => update((d) => void (d.history.retentionDays = v))}
          />
        </Row>
      </Section>

      <Section title="Organise">
        <SwitchRow label="Pins" hint={pro ? undefined : "Free keeps up to 3 pins."} checked={h.pinsEnabled} disabled={off} onChange={(v) => update((d) => void (d.history.pinsEnabled = v))} />
        <SwitchRow label="Search" hint="Start typing in the shelf. “images today” and “safari links” work too. It also finds your saved replies." checked={h.search} disabled={off} onChange={(v) => update((d) => void (d.history.search = v))} />
        <SwitchRow label="Collections" hint="Group items, e.g. per client. Capture with #name adds to a collection." pro locked={!pro} checked={h.collections} disabled={off} onChange={(v) => update((d) => void (d.history.collections = v))} />
        {pro && h.collections && !off && <Collections />}
      </Section>

      <Section title="Tools">
        <SwitchRow label="Last screenshot and download" hint="A button in the shelf to paste or keep them. macOS asks once before Notchboard can look in the folders." checked={h.latestFiles} disabled={off} onChange={(v) => update((d) => void (d.history.latestFiles = v))} />
        <SwitchRow label="Saved replies" hint={`Keep text you use often and paste it with one click.${pro ? "" : " Free keeps 3."}`} checked={h.replies} disabled={off} onChange={(v) => update((d) => void (d.history.replies = v))} />
        <SwitchRow label="Copy text from images" hint="Reads the words in a screenshot or photo. Nothing leaves your Mac." pro locked={!pro} checked={h.imageText} disabled={off} onChange={(v) => update((d) => void (d.history.imageText = v))} />
        <SwitchRow label="Fix Text menu" hint="Right-click a card to change capitals, join lines or tidy JSON." pro locked={!pro} checked={h.textFixes} disabled={off} onChange={(v) => update((d) => void (d.history.textFixes = v))} />
      </Section>

      <Section title="Pasting">
        <Row label="Clicking a card" hint={`Hold ⌘ while you click to ${h.clickPastes ? "only copy" : "paste"} instead. ↩ does the same as a click.`} disabled={off}>
          <Select
            value={h.clickPastes ? "paste" : "copy"}
            disabled={off}
            options={[
              { value: "paste", label: "Pastes it" },
              { value: "copy", label: "Copies it" },
            ]}
            onChange={(v) => update((d) => void (d.history.clickPastes = v === "paste"))}
          />
        </Row>
        <SwitchRow
          label="Paste the first nine items with ⌘1–9"
          hint="Works while the shelf is open."
          pro
          locked={!pro}
          checked={h.numberPaste}
          disabled={off}
          onChange={(v) => update((d) => void (d.history.numberPaste = v))}
        />
        <SwitchRow label="Paste in order" hint="Copy several things, then paste them one by one. You choose the keys in Shortcuts." pro locked={!pro} checked={h.queue} disabled={off} onChange={(v) => update((d) => void (d.history.queue = v))} />
        <SwitchRow label="Edit before pasting" hint="Right-click a card, or press ⌘E, to change its text first." checked={h.editBeforePaste} disabled={off} onChange={(v) => update((d) => void (d.history.editBeforePaste = v))} />
        <SwitchRow label="Put my last copy back after pasting a card" hint="Private copies are never put back." checked={h.restoreClipboard} disabled={off} onChange={(v) => update((d) => void (d.history.restoreClipboard = v))} />
      </Section>

      <Section title="Data" note={msg}>
        <Row label="Clear history" hint={h.replies ? "Saved replies always stay." : undefined}>
          {canUndo && <Button onClick={() => void undo()}>Undo</Button>}
          <Button kind="danger" onClick={() => void clear(true)}>
            Keep pinned
          </Button>
          <Button kind="danger" onClick={() => void clear(false)}>
            Delete all
          </Button>
        </Row>
        <Row label="Backup" pro locked={!pro} hint="Export or import the whole history as a JSON file.">
          <Button disabled={!pro} onClick={() => void backup()}>
            Export…
          </Button>
          <Button disabled={!pro} onClick={() => void restore()}>
            Import…
          </Button>
        </Row>
      </Section>

      <Advanced>
        <Section title="What to save">
          <SwitchRow label="Images" checked={h.saveImages} disabled={off} onChange={(v) => update((d) => void (d.history.saveImages = v))} />
          <SwitchRow label="Keep full-size images" hint="Otherwise large images are scaled down to save space." pro locked={!pro} checked={h.keepOriginalImages} disabled={off || !h.saveImages} onChange={(v) => update((d) => void (d.history.keepOriginalImages = v))} />
          <SwitchRow label="Files copied in Finder" checked={h.saveFiles} disabled={off} onChange={(v) => update((d) => void (d.history.saveFiles = v))} />
          <SwitchRow label="Formatting (rich text)" pro locked={!pro} checked={h.saveRichText} disabled={off} onChange={(v) => update((d) => void (d.history.saveRichText = v))} />
          <SwitchRow label="Fetch page titles for links" hint="Notchboard downloads the page title once. Turn off to keep everything offline." checked={h.fetchLinkTitles} disabled={off} onChange={(v) => update((d) => void (d.history.fetchLinkTitles = v))} />
        </Section>
        <Section title="Behaviour">
          <SwitchRow label="Remove duplicates" hint="Copying the same thing again moves it to the front." checked={h.dedupe} disabled={off} onChange={(v) => update((d) => void (d.history.dedupe = v))} />
          <SwitchRow label="Close the shelf after copying an item" checked={h.closeShelfOnCopy} disabled={off} onChange={(v) => update((d) => void (d.history.closeShelfOnCopy = v))} />
          <SwitchRow label="Paste as plain text by default" pro locked={!pro} checked={h.plainTextDefault} disabled={off} onChange={(v) => update((d) => void (d.history.plainTextDefault = v))} />
          <SwitchRow label="Remove tracking from links" hint="Strips utm_*, fbclid, gclid and similar." pro locked={!pro} checked={h.cleanUrls} disabled={off} onChange={(v) => update((d) => void (d.history.cleanUrls = v))} />
          <SwitchRow label="Trim spaces around text" pro locked={!pro} checked={h.trimWhitespace} disabled={off} onChange={(v) => update((d) => void (d.history.trimWhitespace = v))} />
        </Section>
      </Advanced>
    </>
  );
}

function Collections() {
  const [list, setList] = useState<Collection[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = () => api.getCollections().then(setList);
    void load();
    return subscribeAll([onCollectionsChanged(() => void load())]);
  }, []);

  async function save(c: Collection) {
    try {
      setError(null);
      await api.saveCollection(c);
    } catch (e) {
      setError(api.errorText(e));
    }
  }

  return (
    <div className="space-y-1.5 px-3.5 py-2.5">
      {list.map((c) => (
        <div key={c.id} className="flex items-center gap-2">
          <TextInput width="w-12" value={c.emoji ?? ""} placeholder="🙂" onCommit={(v) => void save({ ...c, emoji: v.trim() || null })} />
          <TextInput width="w-48" value={c.name} onCommit={(v) => void save({ ...c, name: v })} />
          <Button kind="danger" onClick={() => void api.deleteCollection(c.id)}>
            Delete
          </Button>
        </div>
      ))}
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          void save({ id: "", name: name.trim(), emoji: null, sort: list.length }).then(() => setName(""));
        }}
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New collection name"
          className="w-[248px] rounded-md border border-black/10 bg-white px-2 py-1 text-[12px] outline-none dark:border-white/10 dark:bg-white/10"
        />
        <button type="submit" className="btn">
          Add
        </button>
      </form>
      {error && <p className="text-[11px] text-red-500">{error}</p>}
    </div>
  );
}
