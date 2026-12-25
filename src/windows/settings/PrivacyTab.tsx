import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import type { RunningApp } from "../../lib/types";
import PrivacyReport from "./PrivacyReport";
import { Button, Row, Section, Select, SwitchRow, Advanced } from "./controls";
import type { Settings } from "../../lib/types";
import { shortcutLabel } from "../../lib/format";
import type { TabProps } from "./types";

const ALL_ON = { otp: true, card: true, pan: true, aadhaar: true, apiKeys: true, jwt: true, privateKey: true };

export default function PrivacyTab({ s, update }: TabProps) {
  const p = s.privacy;
  const [apps, setApps] = useState<RunningApp[]>([]);
  const [pick, setPick] = useState("");
  const [lockNote, setLockNote] = useState<string | null>(null);
  const [password, setPassword] = useState(true);

  /** Try the fingerprint first, so nobody locks what they can't open. */
  async function setLock(change: (d: Settings) => void) {
    setLockNote(null);
    try {
      await api.unlock();
      await update(change);
    } catch (e) {
      if (e !== "cancelled") setLockNote(api.errorText(e));
    }
  }

  useEffect(() => {
    api.runningApps().then(setApps);
    api.lockState().then((l) => setPassword(l.password));
  }, []);

  const name = (bundle: string) => apps.find((a) => a.bundle === bundle)?.name ?? bundle;
  const addable = apps.filter((a) => !p.ignoreApps.includes(a.bundle));

  return (
    <>
      <Section title="Lock" note={lockNote}>
        {!password && (
          <Row
            label={<span className="font-semibold text-red-600 dark:text-red-400">Your Mac has no password</span>}
            hint="Anyone can unlock Notchboard until you set one in System Settings → Users & Groups."
          />
        )}
        <Row label="Ask for Touch ID" hint="Or your Mac password. It also locks when your Mac does, or after a few minutes without use. Right-click a card to make just that one private.">
          <Select
            value={p.lock}
            options={[
              { value: "off", label: "Never" },
              { value: "private", label: "For private cards" },
              { value: "all", label: "To open Notchboard" },
            ]}
            onChange={(v) => void setLock((d) => void (d.privacy.lock = v))}
          />
        </Row>
        {p.lock !== "off" && (
          <Row label="Lock again">
            <Select
              value={p.lockAfterMin}
              options={[
                { value: 0, label: "When it closes" },
                { value: 1, label: "1 minute after" },
                { value: 5, label: "5 minutes after" },
                { value: 15, label: "15 minutes after" },
                { value: 60, label: "1 hour after" },
              ]}
              onChange={(v) => void setLock((d) => void (d.privacy.lockAfterMin = v))}
            />
          </Row>
        )}
        <Row
          label="Hide everything"
          hint={`Clears the clipboard, closes Notchboard and asks for Touch ID next time. Nothing is deleted.${s.shortcuts.hide ? ` Press ${shortcutLabel(s.shortcuts.hide)} in any app.` : ""}`}
        >
          <Button onClick={() => void api.hideEverything()}>Hide now</Button>
        </Row>
      </Section>

      <Section title="Sensitive copies">
        <SwitchRow
          label="Protect sensitive copies"
          hint="Login codes, card numbers, PAN, Aadhaar, API keys and private keys show a 🔒 instead of a preview."
          checked={p.detectSensitive}
          onChange={(v) =>
            update((d) => {
              d.privacy.detectSensitive = v;
              if (v) Object.assign(d.privacy.patterns, ALL_ON);
            })
          }
        />
        <Row label="When something sensitive is copied" disabled={!p.detectSensitive}>
          <Select
            value={p.sensitiveMode}
            disabled={!p.detectSensitive}
            options={[
              { value: "dont_store", label: "Don't save it" },
              { value: "masked", label: "Save it hidden" },
              { value: "expiry", label: "Save it for a while" },
            ]}
            onChange={(v) => update((d) => void (d.privacy.sensitiveMode = v))}
          />
        </Row>
        {p.detectSensitive && p.sensitiveMode !== "dont_store" && (
          <Row label="Remove it from history after">
            <Select
              value={p.maskedExpirySec}
              options={[30, 60, 120, 300, 900, 3600].map((n) => ({ value: n, label: n < 60 ? `${n} seconds` : n < 3600 ? `${n / 60} minutes` : "1 hour" }))}
              onChange={(v) => update((d) => void (d.privacy.maskedExpirySec = v))}
            />
          </Row>
        )}
        <SwitchRow label="Clear the clipboard after a sensitive copy" hint="Only if you haven't copied something else since." checked={p.autoClear} disabled={!p.detectSensitive} onChange={(v) => update((d) => void (d.privacy.autoClear = v))} />
      </Section>

      <Section title="Ignored apps" note="Nothing copied in these apps is confirmed or saved.">
        {p.ignoreApps.map((b) => (
          <Row key={b} label={name(b)} hint={name(b) !== b ? b : undefined}>
            <Button kind="danger" onClick={() => update((d) => void (d.privacy.ignoreApps = d.privacy.ignoreApps.filter((x) => x !== b)))}>
              Remove
            </Button>
          </Row>
        ))}
        <Row label="Add an app">
          <select
            value={pick}
            onChange={(e) => setPick(e.target.value)}
            className="w-48 rounded-md border border-black/10 bg-white px-2 py-1 text-[12px] dark:border-white/10 dark:bg-white/10"
          >
            <option value="">Choose a running app…</option>
            {addable.map((a) => (
              <option key={a.bundle} value={a.bundle}>
                {a.name}
              </option>
            ))}
          </select>
          <Button
            disabled={!pick}
            onClick={() => {
              const b = pick;
              setPick("");
              void update((d) => void (d.privacy.ignoreApps = [...d.privacy.ignoreApps, b]));
            }}
          >
            Add
          </Button>
        </Row>
      </Section>

      <Section title="Screen sharing">
        <SwitchRow
          label="Hide Notchboard from screenshots and screen sharing"
          hint="Some recording tools ignore this; check with yours before a call."
          checked={p.hideFromCapture}
          onChange={(v) => update((d) => void (d.privacy.hideFromCapture = v))}
        />
      </Section>

      <Section title="Pause recording" note={s.state.paused ? "Recording is paused: copies are not confirmed or saved." : undefined}>
        <Row label={s.state.paused ? "Paused" : "Pause for a while"}>
          {s.state.paused ? (
            <Button kind="primary" onClick={() => void api.setPaused(false)}>
              Resume now
            </Button>
          ) : (
            <>
              <Button onClick={() => void api.setPaused(true, 15)}>15 minutes</Button>
              <Button onClick={() => void api.setPaused(true, 60)}>1 hour</Button>
              <Button onClick={() => void api.setPaused(true)}>Until I resume</Button>
            </>
          )}
        </Row>
      </Section>

      <PrivacyReport s={s} />

      <Advanced>
        <Section>
          <SwitchRow
            label="Never read copies from password managers"
            hint="Copies that password managers mark as private are never stored."
            checked={p.ignorePasswordManagers}
            onChange={(v) => update((d) => void (d.privacy.ignorePasswordManagers = v))}
          />
          <SwitchRow
            label="Also protect text that looks like a random password"
            hint="Catches more, but can hide harmless text too."
            checked={p.patterns.entropy}
            disabled={!p.detectSensitive}
            onChange={(v) => update((d) => void (d.privacy.patterns.entropy = v))}
          />
          <Row label="Clear after" disabled={!p.detectSensitive || !p.autoClear}>
            <Select
              value={p.autoClearSec}
              disabled={!p.detectSensitive || !p.autoClear}
              options={[10, 30, 60, 120].map((n) => ({ value: n, label: `${n} seconds` }))}
              onChange={(v) => update((d) => void (d.privacy.autoClearSec = v))}
            />
          </Row>
        </Section>
      </Advanced>
    </>
  );
}
