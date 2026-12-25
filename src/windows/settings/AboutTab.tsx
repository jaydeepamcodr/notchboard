import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import type { AppInfo } from "../../lib/types";
import { Button, Row, Section } from "./controls";

export default function AboutTab() {
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    api.appInfo().then(setInfo);
  }, []);

  return (
    <>
      <div className="mb-5 flex items-center gap-3">
        <img src="/app-icon.png" alt="" className="size-14 rounded-xl" />
        <div>
          <div className="text-[16px] font-semibold">Notchboard</div>
          <div className="text-[12px] text-black/60 dark:text-white/60">Version {info?.version ?? "…"}</div>
        </div>
      </div>

      <Section title="Privacy">
        <Row
          label="Your clipboard never leaves your Mac"
          hint="History is encrypted and stored only on this Mac. Notchboard connects to the internet only to check your licence, and to fetch link titles if you turn that on."
        />
        <Row label="Data folder" hint={info?.dataDir} />
      </Section>

      <Section title="Help">
        <Row label="Welcome tour" hint="A quick look at what Notchboard can do.">
          <Button onClick={() => void api.openWelcome()}>Show again</Button>
        </Row>
        <Row label="Support" hint="support@notchboard.app" />
        <Row label="Built with" hint="Tauri, React, SQLite and open-source Rust crates. Thank you to their authors." />
      </Section>
    </>
  );
}
