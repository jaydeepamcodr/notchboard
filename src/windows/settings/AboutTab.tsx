import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import type { AppInfo, UpdateInfo } from "../../lib/types";
import { Button, Row, Section, SwitchRow } from "./controls";
import type { TabProps } from "./types";

export default function AboutTab({ s, update }: TabProps) {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [upd, setUpd] = useState<UpdateInfo | null>(null);
  const [state, setState] = useState<"idle" | "checking" | "installing" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.appInfo().then(setInfo);
  }, []);

  async function check() {
    setState("checking");
    setError(null);
    try {
      setUpd(await api.checkUpdate());
      setState("idle");
    } catch (e) {
      setError(api.errorText(e));
      setState("error");
    }
  }

  async function install() {
    setState("installing");
    try {
      await api.installUpdate();
    } catch (e) {
      setError(api.errorText(e));
      setState("error");
    }
  }

  return (
    <>
      <div className="mb-5 flex items-center gap-3">
        <img src="/app-icon.png" alt="" className="size-14 rounded-xl" />
        <div>
          <div className="text-[16px] font-semibold">Notchboard</div>
          <div className="text-[12px] text-black/60 dark:text-white/60">Version {info?.version ?? "…"}</div>
        </div>
      </div>

      <Section title="Updates" note={error && <span className="text-red-500">{error}</span>}>
        <SwitchRow label="Check for updates automatically" checked={s.general.autoCheckUpdates} onChange={(v) => update((d) => void (d.general.autoCheckUpdates = v))} />
        <Row
          label={upd?.available ? `Version ${upd.version} is available` : upd ? "You're up to date" : "Check now"}
          hint={upd?.notes}
        >
          {upd?.available ? (
            <Button kind="primary" disabled={state === "installing"} onClick={() => void install()}>
              {state === "installing" ? "Installing…" : "Install and restart"}
            </Button>
          ) : (
            <Button disabled={state === "checking"} onClick={() => void check()}>
              {state === "checking" ? "Checking…" : "Check for updates"}
            </Button>
          )}
        </Row>
      </Section>

      <Section title="Privacy">
        <Row
          label="Your clipboard never leaves your Mac"
          hint="History is stored only on this Mac. Notchboard connects to the internet only to check your licence and updates, to fetch link titles if you turn that on, and to send captures to Notion if you set that up."
        />
        <Row label="Data folder" hint={info?.dataDir} />
      </Section>

      <Section title="Help">
        <Row label="Support" hint="support@notchboard.app" />
        <Row label="Built with" hint="Tauri, React, SQLite and open-source Rust crates. Thank you to their authors." />
      </Section>
    </>
  );
}
