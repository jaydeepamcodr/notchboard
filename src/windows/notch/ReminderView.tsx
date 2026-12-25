import { useState } from "react";
import { motion } from "motion/react";
import * as api from "../../lib/api";
import { whenLabel } from "../../lib/format";
import type { Reminder, Settings } from "../../lib/types";
import { accentStyle } from "../../components/brand";
import { Bell, Close } from "../../components/icons";

export const REMINDER_W = 400;
export const REMINDER_H = 78;

function minutesToTomorrow(): number {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return Math.max(1, Math.round((d.getTime() - Date.now()) / 60_000));
}

export default function ReminderView({ reminder, top, settings }: { reminder: Reminder; top: number; settings: Settings }) {
  const [busy, setBusy] = useState(false);
  const run = (action: "done" | "snooze" | "dismiss", minutes?: number) => {
    setBusy(true);
    api.reminderAction(reminder.id, action, minutes).finally(() => setBusy(false));
  };
  return (
    <motion.div
      role="alertdialog"
      aria-label="Reminder"
      className="on-dark absolute inset-x-0 flex flex-col justify-center gap-2 px-5 pb-1 text-ink"
      style={{ top, height: REMINDER_H, ...accentStyle(settings.notch.accentColor) }}
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
    >
      <div className="flex items-center gap-2 text-[13px]">
        <motion.span className="shrink-0 origin-top text-[var(--accent)]" animate={{ rotate: [0, 16, -13, 8, -4, 0] }} transition={{ duration: 0.8, delay: 0.25 }}>
          <Bell className="size-4" />
        </motion.span>
        <span className="min-w-0 truncate font-semibold" title={reminder.text}>
          {reminder.text}
        </span>
        <span className="ml-auto shrink-0 pl-2 text-[11px] text-ink/60">{whenLabel(reminder.at)}</span>
      </div>
      <div className="flex items-center gap-1.5">
        <button disabled={busy} className="btn btn-sm btn-primary px-3" onClick={() => run("done")}>
          Done
        </button>
        <button disabled={busy} className="btn btn-sm" onClick={() => run("snooze", 10)}>
          Snooze 10 min
        </button>
        <button disabled={busy} className="btn btn-sm" onClick={() => run("snooze", 60)}>
          1 hour
        </button>
        <button disabled={busy} className="btn btn-sm" onClick={() => run("snooze", minutesToTomorrow())}>
          Tomorrow
        </button>
        <button disabled={busy} title="Dismiss and keep the task" aria-label="Dismiss and keep the task" className="btn btn-sm btn-icon btn-quiet ml-auto" onClick={() => run("dismiss")}>
          <Close className="size-2.5" />
        </button>
      </div>
    </motion.div>
  );
}
