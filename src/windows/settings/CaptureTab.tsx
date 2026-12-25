import { useEffect, useState } from "react";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import * as api from "../../lib/api";
import { shortcutLabel } from "../../lib/format";
import { isTauri } from "../../lib/tauri";
import { Button, Row, Section, Select, SwitchRow, TextInput, Advanced } from "./controls";
import type { TabProps } from "./types";

export default function CaptureTab({ s, update, pro }: TabProps) {
  const c = s.capture;
  const off = !c.enabled;
  const [hasToken, setHasToken] = useState(false);
  const [token, setToken] = useState("");
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    api.hasNotionToken().then(setHasToken);
  }, []);

  async function pickMarkdown() {
    if (!isTauri) return;
    const path = await saveDialog({ defaultPath: "Notchboard.md", filters: [{ name: "Markdown", extensions: ["md"] }] });
    if (path) await update((d) => void (d.capture.markdownPath = path));
  }

  async function runTest() {
    setTesting(true);
    setTest(null);
    try {
      await api.testExport();
      setTest({ ok: true, text: "Test note saved." });
    } catch (e) {
      const m = api.errorText(e);
      setTest({ ok: false, text: m === "pro_required" ? "Exports are a Pro feature." : m });
    } finally {
      setTesting(false);
    }
  }

  return (
    <>
      <Section title="Notes and tasks">
        <SwitchRow label="Notepad" hint="Write, edit and tick off notes and tasks in the shelf, under Notes." checked={c.enabled} onChange={(v) => update((d) => void (d.capture.enabled = v))} />
        <SwitchRow
          label="Reminders"
          hint={<span>Write a time in a task, like “call bank 5pm” or “in 20 min check the oven”, and the notch reminds you. {pro ? "" : "Free keeps 3 at a time."}</span>}
          checked={c.reminders}
          disabled={off}
          onChange={(v) => update((d) => void (d.capture.reminders = v))}
        />
        <SwitchRow label="Play a sound with reminders" checked={c.reminderSound} disabled={off || !c.reminders} onChange={(v) => update((d) => void (d.capture.reminderSound = v))} />
      </Section>

      <Section title="Send captures to" note={pro ? "The note is always kept in Notchboard too. If sending fails, the notch shows a warning." : undefined}>
        <Row label="Destination" pro locked={!pro} disabled={off}>
          <Select
            value={c.export}
            disabled={off || !pro}
            options={[
              { value: "none", label: "Only Notchboard" },
              { value: "notes", label: "Apple Notes" },
              { value: "reminders", label: "Reminders" },
              { value: "markdown", label: "Markdown file" },
              { value: "notion", label: "Notion" },
            ]}
            onChange={(v) => update((d) => void (d.capture.export = v))}
          />
        </Row>
        {pro && c.export === "notes" && (
          <Row label="Folder" hint="Notes go into a folder called “Notchboard”. macOS asks once for permission to control Notes." />
        )}
        {pro && c.export === "reminders" && (
          <Row label="List" hint="Leave empty for your default Reminders list.">
            <TextInput value={c.remindersList} placeholder="Default list" onCommit={(v) => update((d) => void (d.capture.remindersList = v))} />
          </Row>
        )}
        {pro && c.export === "markdown" && (
          <Row label="File" hint="Tasks are added as “- [ ] …”, notes as “- …”, each with the time.">
            <TextInput value={c.markdownPath} onCommit={(v) => update((d) => void (d.capture.markdownPath = v))} />
            <Button onClick={() => void pickMarkdown()}>Choose…</Button>
          </Row>
        )}
        {pro && c.export === "notion" && (
          <>
            <Row
              label="Integration token"
              hint={hasToken ? "Saved in your Keychain. Enter a new one to replace it, or clear it." : "Create an internal integration at notion.so/my-integrations and share the database with it."}
            >
              <input
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={hasToken ? "••••••••" : "secret_…"}
                className="w-48 rounded-md border border-black/10 bg-white px-2 py-1 text-[12px] outline-none dark:border-white/10 dark:bg-white/10"
              />
              <Button
                onClick={() =>
                  void api.setNotionToken(token).then(() => {
                    setToken("");
                    return api.hasNotionToken().then(setHasToken);
                  })
                }
              >
                {token ? "Save" : "Clear"}
              </Button>
            </Row>
            <Row label="Database ID" hint="The 32-character ID from the database link. Needs a title column; “Tags” and “Type” columns are filled if present.">
              <TextInput value={c.notionDatabaseId} placeholder="a1b2c3…" onCommit={(v) => update((d) => void (d.capture.notionDatabaseId = v))} />
            </Row>
          </>
        )}
        {pro && c.export !== "none" && (
          <Row label="Test" hint={test && <span className={test.ok ? "text-green-600" : "text-red-500"}>{test.text}</span>}>
            <Button disabled={testing} onClick={() => void runTest()}>
              {testing ? "Sending…" : "Send a test note"}
            </Button>
          </Row>
        )}
      </Section>

      <Advanced>
        <Section>
          <SwitchRow label="Show the quick note field under your cards" checked={c.inShelf} disabled={off} onChange={(v) => update((d) => void (d.capture.inShelf = v))} />
          <SwitchRow
            label="Open the notepad with a shortcut"
            hint={`Currently ${shortcutLabel(s.shortcuts.capture)}. Change it in Shortcuts.`}
            checked={c.hotkeyEnabled}
            disabled={off}
            onChange={(v) => update((d) => void (d.capture.hotkeyEnabled = v))}
          />
          <SwitchRow
            label="Typing shortcuts"
            hint={<span>“t buy milk” makes a task, “n …” a note, “l https://…” a link, #tag adds a tag and “!” at the end pins it.</span>}
            checked={c.prefixes}
            disabled={off}
            onChange={(v) => update((d) => void (d.capture.prefixes = v))}
          />
          <SwitchRow label="Also copy the note to the clipboard" checked={c.copyAfterCapture} disabled={off} onChange={(v) => update((d) => void (d.capture.copyAfterCapture = v))} />
        </Section>
      </Advanced>
    </>
  );
}
