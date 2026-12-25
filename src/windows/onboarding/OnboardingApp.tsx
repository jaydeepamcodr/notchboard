import { useEffect, useState } from "react";
import { motion } from "motion/react";
import * as api from "../../lib/api";
import type { Permissions } from "../../lib/types";
import { Toggle } from "../settings/controls";

const SAMPLE = "Hello from Notchboard 👋";

export default function OnboardingApp() {
  const [step, setStep] = useState(0);
  const [perms, setPerms] = useState<Permissions | null>(null);
  const [tried, setTried] = useState(false);
  const [choices, setChoices] = useState({ confirm: true, history: true, capture: true, sensitive: true, hover: true });

  useEffect(() => {
    if (step !== 2 && step !== 1) return;
    const check = () => api.checkPermissions().then(setPerms);
    void check();
    const id = window.setInterval(check, 2000);
    return () => window.clearInterval(id);
  }, [step]);

  const steps = [
    <Welcome key="w" />,
    <div key="t" className="flex flex-col items-center gap-4 text-center">
      <h2 className="text-[20px] font-semibold">Try it</h2>
      <p className="max-w-[400px] text-[13px] text-black/60 dark:text-white/60">
        Press the button (or select the text and press ⌘C). Look at the notch: it confirms the copy.
      </p>
      <div className="rounded-lg bg-black/[0.05] px-4 py-2 font-mono text-[13px] select-text dark:bg-white/10">{SAMPLE}</div>
      <button
        className="rounded-lg bg-[#0A84FF] px-4 py-1.5 text-[13px] font-medium text-white hover:bg-[#0077ed]"
        onClick={() => {
          void api.copyText(SAMPLE);
          setTried(true);
        }}
      >
        Copy this text
      </button>
      {tried && <p className="text-[12px] text-green-600">Did the notch show “Text copied”? Then you're all set.</p>}
      {perms?.clipboard === "denied" && (
        <p className="max-w-[420px] text-[12px] text-red-500">
          macOS is blocking clipboard access.{" "}
          <button className="underline" onClick={() => void api.openSystemSettings("clipboard")}>
            Open System Settings
          </button>{" "}
          and allow Notchboard.
        </p>
      )}
    </div>,
    <div key="p" className="flex flex-col gap-4">
      <h2 className="text-center text-[20px] font-semibold">Permissions</h2>
      <p className="text-center text-[13px] text-black/60 dark:text-white/60">All optional. You can change them later in Settings.</p>
      <Perm
        title="Accessibility"
        text="Lets Notchboard paste straight into the app you were using (⌘↩ and ⌘1–9). Without it, items are copied and you press ⌘V yourself."
        granted={perms?.accessibility ?? false}
        onAllow={() => void api.requestAccessibility()}
      />
      <Perm
        title="Clipboard access"
        text="Newer versions of macOS ask before an app reads the clipboard. Allow it, or Notchboard can't see your copies."
        granted={perms ? perms.clipboard !== "denied" : false}
        onAllow={() => void api.openSystemSettings("clipboard")}
      />
      <p className="text-[12px] text-black/50 dark:text-white/50">
        Notes and Reminders permissions are asked only if you choose to send captures there.
      </p>
    </div>,
    <div key="f" className="flex flex-col gap-3">
      <h2 className="text-center text-[20px] font-semibold">Choose what you want</h2>
      {(
        [
          ["confirm", "Copy confirmation", "A quick ✓ in the notch every time you copy."],
          ["history", "Clipboard history", "Your recent copies in the notch, ready to drag or paste."],
          ["capture", "Quick capture", "Type notes and tasks straight into the notch."],
          ["sensitive", "Sensitive protection", "Passwords, codes and keys are hidden and cleared."],
          ["hover", "Open on hover", "Rest the pointer on the notch to open the shelf."],
        ] as const
      ).map(([k, title, text]) => (
        <div key={k} className="flex items-center gap-3 rounded-lg bg-black/[0.04] px-3 py-2 dark:bg-white/[0.06]">
          <div className="flex-1">
            <div className="text-[13px] font-medium">{title}</div>
            <div className="text-[11px] text-black/50 dark:text-white/50">{text}</div>
          </div>
          <Toggle checked={choices[k]} onChange={(v) => setChoices((c) => ({ ...c, [k]: v }))} />
        </div>
      ))}
    </div>,
  ];

  const last = step === steps.length - 1;
  return (
    <div className="flex h-full flex-col px-10 pt-8 pb-6 text-[#1d1d1f] dark:text-white/90">
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <motion.div key={step} className="w-full" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2 }}>
          {steps[step]}
        </motion.div>
      </div>
      <div className="flex items-center gap-3 pt-4">
        <div className="flex gap-1.5">
          {steps.map((_, i) => (
            <span key={i} className={`size-1.5 rounded-full ${i === step ? "bg-[#0A84FF]" : "bg-black/15 dark:bg-white/20"}`} />
          ))}
        </div>
        <div className="ml-auto flex gap-2">
          {step > 0 && (
            <button className="rounded-lg px-3 py-1.5 text-[13px] hover:bg-black/[0.05] dark:hover:bg-white/10" onClick={() => setStep(step - 1)}>
              Back
            </button>
          )}
          <button
            className="rounded-lg bg-[#0A84FF] px-4 py-1.5 text-[13px] font-medium text-white hover:bg-[#0077ed]"
            onClick={() => (last ? void api.finishOnboarding(choices) : setStep(step + 1))}
          >
            {last ? "Done" : step === 2 ? "Continue" : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Welcome() {
  return (
    <div className="flex flex-col items-center gap-5 text-center">
      <div className="relative h-[120px] w-[320px] overflow-hidden rounded-t-xl bg-gradient-to-b from-sky-200 to-indigo-200 dark:from-sky-900 dark:to-indigo-900">
        <motion.div
          className="absolute left-1/2 top-0 -translate-x-1/2 bg-black"
          initial={{ width: 90, height: 22, borderBottomLeftRadius: 8, borderBottomRightRadius: 8 }}
          animate={{ width: [90, 90, 230, 230, 90], height: [22, 22, 80, 80, 22], borderBottomLeftRadius: [8, 8, 16, 16, 8], borderBottomRightRadius: [8, 8, 16, 16, 8] }}
          transition={{ duration: 3.2, times: [0, 0.2, 0.35, 0.8, 1], repeat: Infinity, repeatDelay: 0.6 }}
        >
          <motion.div
            className="absolute inset-x-3 bottom-2 flex gap-1.5"
            animate={{ opacity: [0, 0, 1, 1, 0] }}
            transition={{ duration: 3.2, times: [0, 0.3, 0.4, 0.75, 0.85], repeat: Infinity, repeatDelay: 0.6 }}
          >
            {["bg-white/20", "bg-amber-300/40", "bg-sky-300/40", "bg-white/20"].map((c, i) => (
              <span key={i} className={`h-9 flex-1 rounded-md ${c}`} />
            ))}
          </motion.div>
        </motion.div>
      </div>
      <h1 className="text-[24px] font-semibold">Your notch is now a pocket.</h1>
      <p className="max-w-[420px] text-[13px] text-black/60 dark:text-white/60">
        Everything you copy shows up in the notch. Hover to see it, drag it out, or jot down a note. Nothing ever leaves your Mac.
      </p>
    </div>
  );
}

function Perm({ title, text, granted, onAllow }: { title: string; text: string; granted: boolean; onAllow: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-lg bg-black/[0.04] px-3 py-2.5 dark:bg-white/[0.06]">
      <div className="flex-1">
        <div className="text-[13px] font-medium">{title}</div>
        <div className="text-[11px] leading-snug text-black/55 dark:text-white/55">{text}</div>
      </div>
      {granted ? (
        <span className="text-[12px] font-medium text-green-600">✓ Allowed</span>
      ) : (
        <button className="rounded-md bg-black/[0.07] px-2.5 py-1 text-[12px] font-medium hover:bg-black/10 dark:bg-white/10" onClick={onAllow}>
          Allow…
        </button>
      )}
    </div>
  );
}
