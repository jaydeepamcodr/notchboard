import { useState } from "react";
import * as api from "../../lib/api";
import type { LicenseStatus } from "../../lib/types";
import { CheckCircle } from "../../components/icons";
import { Button, Row, Section } from "./controls";

const FEATURES = [
  "Unlimited history and search",
  "Copy text from images, paste in order, text fixes",
  "Unlimited reminders and saved replies",
  "Collections, ⌘1–9 paste and plain-text paste",
  "Send captures to Notes, Reminders, Markdown or Notion",
  "Encrypted history, backups",
  "Themes, accent colours, all displays",
  "Clean links, trim spaces, keep full-size images and formatting",
];

export default function ProTab({ license }: { license: LicenseStatus | null }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setKey("");
    } catch (e) {
      setError(api.errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const pro = license?.valid ?? false;
  return (
    <>
      <div className="mb-5 on-dark rounded-xl bg-denim p-6 text-white outline-[1.5px] -outline-offset-[9px] outline-brand/80 outline-dashed">
        <div className="text-[18px] font-bold tracking-tight">{pro ? "Notchboard Pro is active" : "Notchboard Pro"}</div>
        <div className="mt-0.5 text-[12px] text-white/80">
          {pro ? (license?.devOverride ? "Developer override (debug build)." : `Licensed to ${license?.email ?? "you"}.`) : "One payment, yours forever. Free updates for version 1."}
        </div>
        <ul className="mt-4 grid grid-cols-2 gap-x-5 gap-y-2 text-[12px]">
          {FEATURES.map((f) => (
            <li key={f} className="flex gap-2">
              <CheckCircle className="mt-0.5 size-3.5 shrink-0 text-brand" />
              {f}
            </li>
          ))}
        </ul>
      </div>

      {license?.needsReconnect && (
        <p className="mb-4 rounded-lg bg-amber-500/15 px-3 py-2 text-[12px] text-amber-700 dark:text-amber-300">
          Notchboard couldn't check your licence for 30 days. Connect to the internet to keep Pro features on.
        </p>
      )}

      <Section title="Licence" note={error && <span className="text-red-500">{error}</span>}>
        {pro && !license?.devOverride ? (
          <>
            <Row label="Licence key" hint={license?.keyHint} />
            <Row label="Move to another Mac" hint="Deactivate here first, then enter the key on the other Mac.">
              <Button kind="danger" disabled={busy} onClick={() => void run(api.licenseDeactivate)}>
                Deactivate
              </Button>
            </Row>
          </>
        ) : (
          <>
            <Row label="Licence key">
              <input
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder="XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX"
                className="w-72 rounded-md border border-black/10 bg-white px-2 py-1 font-mono text-[12px] outline-none focus:ring-2 focus:ring-brand/40 dark:border-white/10 dark:bg-white/10"
              />
              <Button kind="primary" disabled={busy || !key.trim()} onClick={() => void run(() => api.licenseActivate(key))}>
                {busy ? "Checking…" : "Activate"}
              </Button>
            </Row>
            <Row label="Don't have a key yet?">
              <Button onClick={() => void api.openBuyPage()}>Buy Notchboard Pro</Button>
            </Row>
          </>
        )}
      </Section>
    </>
  );
}
