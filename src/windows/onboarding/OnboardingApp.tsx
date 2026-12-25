import { useEffect, useState } from "react";
import { motion } from "motion/react";
import * as api from "../../lib/api";
import { useAppearance } from "../../lib/appearance";
import { useSettings } from "../../lib/hooks";
import type { Permissions } from "../../lib/types";
import { Logo, Stitch } from "../../components/brand";
import { Clipboard, LockLine, Pencil, Pointer, TaskCheck } from "../../components/icons";
import { Toggle } from "../settings/controls";

const SAMPLE = "Hello from Notchboard 👋";

export default function OnboardingApp() {
  const { settings } = useSettings();
  useAppearance(settings?.general.appearance);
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
        className="rounded-lg bg-brand px-4 py-1.5 text-[13px] font-semibold text-on-brand hover:brightness-110"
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
      <p className="text-[12px] text-black/60 dark:text-white/60">
        Notes and Reminders permissions are asked only if you choose to send captures there.
      </p>
    </div>,
    <div key="f" className="flex flex-col gap-3">
      <h2 className="text-center text-[20px] font-semibold">Choose what you want</h2>
      {(
        [
          ["confirm", "Copy confirmation", "A quick ✓ in the notch every time you copy.", TaskCheck],
          ["history", "Clipboard history", "Your recent copies in the notch, ready to drag or paste.", Clipboard],
          ["capture", "Quick capture", "Type notes and tasks straight into the notch.", Pencil],
          ["sensitive", "Sensitive protection", "Passwords, codes and keys are hidden and cleared.", LockLine],
          ["hover", "Open on hover", "Rest the pointer on the notch to open the shelf.", Pointer],
        ] as const
      ).map(([k, title, text, Icon]) => (
        <div key={k} className="flex items-center gap-3 rounded-lg bg-black/[0.04] px-3 py-2 dark:bg-white/[0.06]">
          <Icon className="size-[18px] text-brand" />
          <div className="flex-1">
            <div className="text-[13px] font-medium">{title}</div>
            <div className="text-[11px] text-black/60 dark:text-white/60">{text}</div>
          </div>
          <Toggle checked={choices[k]} onChange={(v) => setChoices((c) => ({ ...c, [k]: v }))} />
        </div>
      ))}
    </div>,
  ];

  const last = step === steps.length - 1;
  return (
    <div className="relative flex h-full flex-col px-10 pt-8 pb-6 text-[#1d1d1f] dark:text-white/90">
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <motion.div key={step} className="w-full" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2 }}>
          {steps[step]}
        </motion.div>
      </div>
      <div className="flex items-center gap-3 pt-4">
        <div className="flex gap-1.5">
          {steps.map((_, i) => (
            <span key={i} className={`h-1.5 rounded-full transition-all ${i === step ? "w-4 bg-brand" : "w-1.5 bg-black/15 dark:bg-white/20"}`} />
          ))}
        </div>
        <div className="ml-auto flex gap-2">
          {step > 0 && (
            <button className="rounded-lg px-3 py-1.5 text-[13px] hover:bg-black/[0.05] dark:hover:bg-white/10" onClick={() => setStep(step - 1)}>
              Back
            </button>
          )}
          <button
            className="rounded-lg bg-brand px-4 py-1.5 text-[13px] font-semibold text-on-brand hover:brightness-110"
            onClick={() => (last ? void api.finishOnboarding(choices) : setStep(step + 1))}
          >
            {last ? "Done" : step === 2 ? "Continue" : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}

const DEMO = [
  { bg: "#1d1f2a", color: "#f3f3f8", text: "github.com" },
  { bg: "#ff5733", color: "#fff", text: "#FF5733" },
  { bg: "#ffc54d", color: "#2a1d00", text: "Call the bank" },
  { bg: "#f3f3f8", color: "#12131c", text: "482 913" },
];
const LOOP = { duration: 5, repeat: Infinity, repeatDelay: 0.5 };

function Welcome() {
  return (
    <div>
      <div className="on-dark absolute inset-x-0 top-0 h-[250px] overflow-hidden bg-denim">
        <motion.div
          className="absolute top-0 left-1/2 -translate-x-1/2 overflow-hidden bg-black"
          initial={{ width: 130, height: 24, borderBottomLeftRadius: 9, borderBottomRightRadius: 9 }}
          animate={{ width: [130, 130, 440, 440, 130], height: [24, 24, 164, 164, 24], borderBottomLeftRadius: [9, 9, 24, 24, 9], borderBottomRightRadius: [9, 9, 24, 24, 9] }}
          transition={{ ...LOOP, times: [0, 0.08, 0.17, 0.9, 1], ease: "easeInOut" }}
        >
          <div className="absolute bottom-5 left-1/2 flex w-[404px] -translate-x-1/2 gap-2.5">
            {DEMO.map((c, i) => (
              <motion.span
                key={c.text}
                className="flex h-[104px] flex-1 items-start rounded-[10px] p-2.5 text-[14px] leading-[18px] font-semibold tracking-tight wrap-anywhere"
                style={{ background: c.bg, color: c.color }}
                initial={{ opacity: 0, y: -30 }}
                animate={{ opacity: [0, 0, 1, 1, 0], y: [-30, -30, 0, 0, -30], rotate: [-4, -4, 0, 0, 0] }}
                transition={{ ...LOOP, times: [0, 0.15 + i * 0.025, 0.21 + i * 0.025, 0.87, 0.92] }}
              >
                {c.text}
              </motion.span>
            ))}
          </div>
        </motion.div>
        <Stitch className="absolute inset-x-0 bottom-2.5 text-brand" sew />
      </div>
      <div className="pt-[232px]">
        <Logo className="mb-3 size-9" />
        <h1 className="text-[30px] leading-9 font-semibold tracking-tight">Your notch is now a pocket.</h1>
        <p className="mt-2 max-w-[440px] text-[14px] leading-5 text-black/65 dark:text-white/65">
          Everything you copy drops into it. Hover to look inside, drag things out, or jot down a note. It all stays on your Mac.
        </p>
      </div>
    </div>
  );
}

function Perm({ title, text, granted, onAllow }: { title: string; text: string; granted: boolean; onAllow: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-lg bg-black/[0.04] px-3 py-2.5 dark:bg-white/[0.06]">
      <div className="flex-1">
        <div className="text-[13px] font-medium">{title}</div>
        <div className="text-[11px] leading-snug text-black/60 dark:text-white/60">{text}</div>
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
