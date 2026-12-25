import { useEffect, useState } from "react";
import { motion } from "motion/react";
import type { ConfirmPayload, Settings } from "../../lib/types";
import { accentStyle, Stitch } from "../../components/brand";
import { Lock, Warning } from "../../components/icons";

interface Props {
  payload: ConfirmPayload;
  top: number;
  height: number;
  settings: Settings;
}

export default function ConfirmView({ payload, top, height, settings }: Props) {
  const left = useCountdown(payload.clearsIn);
  const label = payload.kind === "sensitive" && left !== null ? `${payload.label} · clears in ${left}s` : payload.label;
  const preview = payload.kind === "sensitive" && left !== null ? undefined : payload.preview;

  return (
    <motion.div
      className="on-dark absolute inset-x-0 flex items-center gap-2.5 px-5 pb-1 text-[13px]"
      style={{ top, height, ...accentStyle(settings.notch.accentColor) }}
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
    >
      <Mark payload={payload} />
      <span className="shrink-0 font-semibold whitespace-nowrap">{label}</span>
      {settings.confirm.showPreview && preview && <span className="min-w-0 truncate text-white/60">{preview}</span>}
      {settings.confirm.showSourceIcon && payload.sourceName && (
        <span className="ml-auto shrink-0 pl-2 text-[11px] text-white/55">{payload.sourceName}</span>
      )}
      {payload.kind !== "warning" && payload.kind !== "cleared" && (
        <Stitch className="absolute inset-x-5 bottom-[5px] text-[var(--accent)]" sew={!payload.clearsIn} unpick={payload.clearsIn} />
      )}
    </motion.div>
  );
}

function useCountdown(seconds?: number): number | null {
  const [left, setLeft] = useState(seconds ?? null);
  useEffect(() => {
    if (seconds == null) return;
    const end = Date.now() + seconds * 1000;
    setLeft(seconds);
    const id = window.setInterval(() => setLeft(Math.max(0, Math.ceil((end - Date.now()) / 1000))), 250);
    return () => window.clearInterval(id);
  }, [seconds]);
  return left;
}

function Mark({ payload }: { payload: ConfirmPayload }) {
  if (payload.kind === "sensitive") return <Lock className="size-4 shrink-0 text-[var(--accent)]" />;
  if (payload.kind === "warning") return <Warning className="size-4 shrink-0 text-alert" />;
  if (payload.kind === "color" && payload.hex) {
    return (
      <motion.span
        className="size-[18px] shrink-0 rounded-[5px] ring-1 ring-white/25"
        style={{ background: payload.hex }}
        initial={{ y: -16, rotate: -20 }}
        animate={{ y: 0, rotate: 0 }}
        transition={{ type: "spring", stiffness: 420, damping: 17 }}
      />
    );
  }
  return (
    <svg viewBox="0 0 16 16" className="size-4 shrink-0 text-[var(--accent)]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <motion.path d="m2.5 8.6 3.6 3.6 7.4-8" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.28, ease: "easeOut", delay: 0.06 }} />
    </svg>
  );
}
