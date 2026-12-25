import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import * as api from "../../lib/api";
import type { OpenVia, Settings } from "../../lib/types";
import { accentStyle, Logo } from "../../components/brand";
import { LockLine } from "../../components/icons";

/** Stands in for the shelf until Touch ID or the Mac password opens it. */
export default function LockScreen({ settings, via, openCount }: { settings: Settings; via: OpenVia; openCount: number }) {
  const root = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const unlock = useCallback(() => {
    setAsking(true);
    setProblem(null);
    api
      .unlock()
      .catch((e) => {
        if (e !== "cancelled") setProblem(api.errorText(e));
      })
      .finally(() => setAsking(false));
  }, []);

  // Opened on purpose: ask right away. Resting on the notch must not bring up a window.
  useEffect(() => {
    root.current?.focus();
    if (via !== "hover" && via !== "drop") unlock();
  }, [via, openCount, unlock]);

  return (
    <div
      ref={root}
      tabIndex={-1}
      className="flex h-full items-center justify-center gap-5 outline-none"
      style={accentStyle(settings.notch.accentColor)}
      onKeyDown={(e) => {
        if (e.key === "Escape") void api.shelfClose(true);
        else if (e.key === "Enter" && !asking && !(e.target instanceof HTMLButtonElement)) unlock();
      }}
    >
      <motion.span className="relative text-[var(--accent)]" initial={{ y: -10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 16 }}>
        <Logo outline className="size-24" />
        <LockLine className="absolute top-[46px] left-1/2 size-6 -translate-x-1/2" />
      </motion.span>
      <span className="flex flex-col items-start gap-1">
        <span className="text-[15px] font-semibold">Your pocket is locked</span>
        <span className="text-[12px] text-ink/70">{problem ?? "Use Touch ID or your Mac password. New copies are still saved."}</span>
        <button className="btn btn-primary mt-2" disabled={asking} onClick={unlock}>
          {asking ? "Waiting for you…" : "Unlock"}
        </button>
      </span>
    </div>
  );
}
