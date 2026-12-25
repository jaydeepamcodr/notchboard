import { useEffect, useState } from "react";
import { motion } from "motion/react";
import type { ConfirmPayload, Settings } from "../../lib/types";
import { CheckCircle, Lock, Note, Warning } from "../../components/icons";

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
      className="absolute inset-x-0 flex items-center gap-2 px-4 text-[13px] leading-none"
      style={{ top, height }}
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
    >
      <motion.span
        className="flex shrink-0"
        initial={{ scale: 0.4 }}
        animate={{ scale: 1 }}
        transition={{ type: "spring", stiffness: 600, damping: 18, delay: 0.05 }}
      >
        <KindIcon payload={payload} />
      </motion.span>
      <span className="shrink-0 font-semibold whitespace-nowrap">{label}</span>
      {settings.confirm.showPreview && preview && <span className="min-w-0 truncate leading-normal text-white/60">{preview}</span>}
      {settings.confirm.showSourceIcon && payload.sourceName && (
        <span className="ml-auto shrink-0 pl-2 text-[11px] text-white/50">{payload.sourceName}</span>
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

function KindIcon({ payload }: { payload: ConfirmPayload }) {
  switch (payload.kind) {
    case "color":
      return payload.hex ? (
        <span className="size-[18px] shrink-0 rounded-[5px] ring-1 ring-white/30" style={{ background: payload.hex }} />
      ) : (
        <CheckCircle className="size-[18px] shrink-0 text-green-400" />
      );
    case "sensitive":
      return <Lock className="size-[18px] shrink-0 text-amber-400" />;
    case "warning":
      return <Warning className="size-[18px] shrink-0 text-amber-400" />;
    case "note":
      return <Note className="size-[18px] shrink-0 text-amber-300" />;
    case "cleared":
      return <CheckCircle className="size-[18px] shrink-0 text-white/50" />;
    default:
      return <CheckCircle className="size-[18px] shrink-0 text-green-400" />;
  }
}
