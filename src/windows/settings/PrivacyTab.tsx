import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import type { RunningApp, Settings } from "../../lib/types";
import { Button, Row, Section, Select, SwitchRow } from "./controls";
import type { TabProps } from "./types";

type PatternKey = keyof Settings["privacy"]["patterns"];
const PATTERNS: { key: PatternKey; label: string; hint?: string }[] = [
  { key: "otp", label: "One-time codes", hint: "Codes from Messages, Mail and Outlook, or text like “Your OTP is 482913”" },
  { key: "card", label: "Card numbers", hint: "Checked with the Luhn checksum" },
  { key: "pan", label: "PAN numbers" },
  { key: "aadhaar", label: "Aadhaar numbers", hint: "Checked with the Verhoeff checksum" },
  { key: "apiKeys", label: "API keys", hint: "Stripe, AWS, GitHub, Slack, Google, OpenAI and Anthropic keys" },
  { key: "jwt", label: "JWT tokens" },
  { key: "privateKey", label: "Private keys", hint: "-----BEGIN … PRIVATE KEY-----" },
  { key: "entropy", label: "Anything that looks like a random password", hint: "Can catch harmless strings too" },
];

export default function PrivacyTab({ s, update, pro }: TabProps) {
  const p = s.privacy;
  const [apps, setApps] = useState<RunningApp[]>([]);
  const [pick, setPick] = useState("");

  useEffect(() => {
    api.runningApps().then(setApps);
  }, []);

  const name = (bundle: string) => apps.find((a) => a.bundle === bundle)?.name ?? bundle;
  const addable = apps.filter((a) => !p.ignoreApps.includes(a.bundle));

  return (
    <>
      <Section title="Sensitive copies">
        <SwitchRow label="Detect sensitive copies" hint="Passwords, codes and keys get a 🔒 confirmation instead of a preview." checked={p.detectSensitive} onChange={(v) => update((d) => void (d.privacy.detectSensitive = v))} />
        <SwitchRow
          label="Never read copies from password managers"
          hint="Copies that password managers mark as private are never stored."
          checked={p.ignorePasswordManagers}
          onChange={(v) => update((d) => void (d.privacy.ignorePasswordManagers = v))}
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
        <Row label="Clear after" disabled={!p.detectSensitive || !p.autoClear}>
          <Select
            value={p.autoClearSec}
            disabled={!p.detectSensitive || !p.autoClear}
            options={[10, 30, 60, 120].map((n) => ({ value: n, label: `${n} seconds` }))}
            onChange={(v) => update((d) => void (d.privacy.autoClearSec = v))}
          />
        </Row>
      </Section>

      <Section title="What counts as sensitive">
        {PATTERNS.map((pt) => (
          <SwitchRow
            key={pt.key}
            label={pt.label}
            hint={pt.hint}
            checked={p.patterns[pt.key]}
            disabled={!p.detectSensitive}
            onChange={(v) => update((d) => void (d.privacy.patterns[pt.key] = v))}
          />
        ))}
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

      <Section title="Screen sharing and storage">
        <SwitchRow
          label="Hide Notchboard from screenshots and screen sharing"
          hint="Some recording tools ignore this; check with yours before a call."
          checked={p.hideFromCapture}
          onChange={(v) => update((d) => void (d.privacy.hideFromCapture = v))}
        />
        <SwitchRow
          label="Encrypt history on disk"
          hint="AES-256 with a key kept in your Keychain. Existing items are re-written in the background."
          pro
          locked={!pro}
          checked={p.encryptHistory}
          onChange={(v) => update((d) => void (d.privacy.encryptHistory = v))}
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
    </>
  );
}
