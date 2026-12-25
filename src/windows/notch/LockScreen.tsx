import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import * as api from "../../lib/api";
import type { Settings } from "../../lib/types";
import { accentStyle, POCKET } from "../../components/brand";

/** Stands in for the shelf until Touch ID or the Mac password opens it. */
export default function LockScreen({ settings, ask, openCount, opened }: { settings: Settings; ask: boolean; openCount: number; opened: boolean }) {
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
    if (ask) unlock();
  }, [ask, openCount, unlock]);

  return (
    <div
      ref={root}
      tabIndex={-1}
      className="flex h-full items-center justify-center gap-5 outline-none"
      style={accentStyle(settings.notch.accentColor)}
      onKeyDown={(e) => {
        if (e.key === "Escape") void api.shelfClose(true);
        else if (e.key === "Enter" && !asking && !opened && !(e.target instanceof HTMLButtonElement)) unlock();
      }}
    >
      <motion.svg viewBox="0 0 24 24" className="size-24 text-[var(--accent)]" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden initial={{ y: -10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 16 }}>
        <mask id="unpick" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
          <motion.path d={POCKET} stroke="#fff" strokeWidth="2" initial={false} animate={{ pathLength: opened ? 0 : 1 }} transition={{ duration: 0.34, ease: "easeInOut" }} />
        </mask>
        <path d={POCKET} strokeWidth="0.7" strokeDasharray="1.6 1.2" mask="url(#unpick)" />
        <motion.g strokeWidth="0.75" animate={{ opacity: opened ? 0 : 1 }} transition={{ delay: opened ? 0.22 : 0, duration: 0.12 }}>
          <rect x="9.4" y="12.6" width="5.2" height="4" rx="0.9" />
          <motion.path d="M10.4 12.6v-1.2a1.6 1.6 0 0 1 3.2 0v1.2" initial={false} animate={{ y: opened ? -1.3 : 0 }} transition={{ type: "spring", stiffness: 600, damping: 18 }} />
        </motion.g>
      </motion.svg>
      <span className={`flex flex-col items-start gap-1 transition-opacity duration-150 ${opened ? "opacity-0" : ""}`}>
        <span className="text-[15px] font-semibold">Your pocket is locked</span>
        <span className="text-[12px] text-ink/70">{problem ?? "Use Touch ID or your Mac password. New copies are still saved."}</span>
        <button className="btn btn-primary mt-2" disabled={asking || opened} onClick={unlock}>
          {asking ? "Waiting for you…" : "Unlock"}
        </button>
      </span>
    </div>
  );
}
