import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import * as api from "../../lib/api";
import { useAppearance } from "../../lib/appearance";
import { onConfirm, onItemsChanged, onShelfOpen, subscribeAll } from "../../lib/events";
import { shortcutLabel } from "../../lib/format";
import { useSettings } from "../../lib/hooks";
import type { Permissions } from "../../lib/types";
import { Stitch } from "../../components/brand";
import { CheckCircle, Copy, PasteIn } from "../../components/icons";

const SAMPLE = "Hello, Notchboard";
const LAST = 2;
/** Time to look at the notch before the next step comes in. */
const LOOK_MS = [1900, 1100];

export default function OnboardingApp() {
  const { settings } = useSettings();
  useAppearance(settings?.general.appearance);
  const [step, setStep] = useState(0);
  const [done, setDone] = useState(false);
  const [perms, setPerms] = useState<Permissions | null>(null);
  const [notch, setNotch] = useState(true);
  const [asked, setAsked] = useState(false);
  const [later, setLater] = useState(false);
  const [pasted, setPasted] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const canPaste = perms?.accessibility ?? false;

  const go = (n: number) => {
    setDone(false);
    setPasted("");
    setStep(n);
  };

  useEffect(() => {
    api.getGeometry().then((g) => g && setNotch(g.hasNotch));
    const check = () => void api.checkPermissions().then(setPerms);
    check();
    const id = window.setInterval(check, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (step === 0) return subscribeAll([onConfirm((p) => p.kind !== "warning" && p.kind !== "cleared" && setDone(true)), onItemsChanged(() => setDone(true))]);
    if (step === 1) return subscribeAll([onShelfOpen(() => setDone(true))]);
  }, [step]);

  useEffect(() => {
    if (!done || step === LAST) return;
    const t = window.setTimeout(() => go(step + 1), LOOK_MS[step]);
    return () => window.clearTimeout(t);
  }, [done, step]);

  // Allowed in System Settings: come back to the front.
  useEffect(() => {
    if (asked && canPaste) void api.openWelcome();
  }, [asked, canPaste]);

  const ready = step === LAST && (canPaste || later);
  useEffect(() => {
    if (!ready) return;
    const focus = () => field.current?.focus();
    focus();
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, [ready]);

  if (!settings) return null;
  const place = notch ? "your notch" : "the top of your screen";
  const keys = settings.shortcuts.toggleShelf && <Key>{shortcutLabel(settings.shortcuts.toggleShelf)}</Key>;
  const hover = settings.notch.openOnHover;

  const steps = [
    <Step key="copy" title={`${notch ? "Your notch" : "The top of your screen"} is now a pocket.`} text={`Copy this, and watch ${place}.`}>
      <button
        className="group flex h-11 items-center gap-3 rounded-xl border-[1.5px] border-dashed border-brand/60 bg-black/[0.03] pr-3 pl-4 text-[15px] font-medium hover:border-brand hover:bg-brand/10 dark:bg-white/[0.05]"
        onClick={() => {
          void api.copyText(SAMPLE);
          window.setTimeout(() => setDone(true), 600);
        }}
      >
        {SAMPLE}
        <Copy className="size-4 text-brand" />
      </button>
      {perms?.clipboard === "denied" ? (
        <p className="text-[12px] text-red-600 dark:text-red-400">
          macOS doesn't let Notchboard see your copies yet.{" "}
          <button className="font-semibold underline" onClick={() => void api.openSystemSettings("clipboard")}>
            Allow it in System Settings
          </button>
        </p>
      ) : (
        <Status done={done} waiting="Click it, or copy anything else with ⌘C.">
          Copied. It's in your pocket.
        </Status>
      )}
    </Step>,
    <Step
      key="open"
      title="Everything you copy is in there."
      text={
        <>
          {hover && `Move your pointer to ${place}`}
          {hover && keys && ", or press "}
          {!hover && keys && "Press "}
          {keys}
          {!hover && !keys && "Click the pocket in the menu bar, then Open Shelf"}.
        </>
      }
    >
      <Status done={done} waiting="Waiting for you to open it…">
        That's your pocket.
      </Status>
    </Step>,
    <Step
      key="paste"
      title="Click a card to paste it."
      text={
        canPaste
          ? "Open your pocket again and click the card. It lands here:"
          : later
            ? "Your copy is ready. Press ⌘V in this box:"
            : asked
              ? "Switch on Notchboard under Accessibility. Already on? Switch it off and on again."
              : "macOS needs your OK once, so Notchboard can paste for you."
      }
    >
      {ready ? (
        <>
          <input
            ref={field}
            value={pasted}
            aria-label="Paste here"
            placeholder="Paste here"
            className="h-11 w-[300px] rounded-xl border border-black/15 bg-white px-4 text-[15px] outline-none focus:border-brand focus:ring-3 focus:ring-brand/25 dark:border-white/15 dark:bg-white/[0.07]"
            onChange={(e) => setPasted(e.target.value)}
          />
          <Status done={pasted !== ""} waiting="">
            That's all. Notchboard shows you the rest as you go.
          </Status>
        </>
      ) : (
        <div className="flex gap-2">
          <button
            className="btn btn-primary h-9 px-4 text-[13px]"
            onClick={() => {
              setAsked(true);
              void api.requestAccessibility();
            }}
          >
            <PasteIn className="size-4" />
            {asked ? "Open System Settings again" : "Allow pasting"}
          </button>
          <button className="btn h-9 px-4 text-[13px]" onClick={() => setLater(true)}>
            Not now
          </button>
        </div>
      )}
    </Step>,
  ];

  return (
    <div className="relative flex h-full flex-col text-[#1d1d1f] dark:text-white/90">
      <Picture step={step} />
      <motion.div key={step} className="flex min-h-0 flex-1 flex-col px-10 pt-7" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2 }}>
        {steps[step]}
      </motion.div>
      <div className="flex h-16 shrink-0 items-center px-10 pb-2">
        <div className="-ml-1 flex">
          {steps.map((_, i) => (
            <button key={i} aria-label={`Step ${i + 1} of ${steps.length}`} aria-current={i === step ? "step" : undefined} className="px-1 py-2" onClick={() => go(i)}>
              <span className={`block h-1.5 rounded-full transition-all ${i === step ? "w-5 bg-brand" : "w-1.5 bg-black/20 dark:bg-white/25"}`} />
            </button>
          ))}
        </div>
        {step === LAST ? (
          <button className="btn btn-primary ml-auto h-8 px-4 text-[13px]" onClick={() => void api.finishOnboarding()}>
            Start using Notchboard
          </button>
        ) : (
          <button className="btn btn-quiet -mr-3 ml-auto h-8 px-3 text-[13px]" onClick={() => void api.finishOnboarding()}>
            Skip
          </button>
        )}
      </div>
    </div>
  );
}

function Step({ title, text, children }: { title: string; text: ReactNode; children: ReactNode }) {
  return (
    <>
      <h1 className="text-[26px] leading-8 font-semibold tracking-tight">{title}</h1>
      <p className="mt-1.5 mb-4 text-[14px] leading-5 text-black/65 dark:text-white/65">{text}</p>
      <div className="flex flex-col items-start gap-3">{children}</div>
    </>
  );
}

function Key({ children }: { children: ReactNode }) {
  return <kbd className="mx-0.5 rounded-md bg-black/[0.07] px-1.5 py-0.5 font-sans text-[13px] font-semibold text-black/85 dark:bg-white/[0.12] dark:text-white/90">{children}</kbd>;
}

function Status({ done, waiting, children }: { done: boolean; waiting: string; children: ReactNode }) {
  return (
    <p role="status" className="flex h-5 items-center gap-1.5 text-[13px] text-black/60 dark:text-white/60">
      {done ? (
        <motion.span className="flex items-center gap-1.5 font-medium text-green-700 dark:text-green-400" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
          <CheckCircle className="size-4" />
          {children}
        </motion.span>
      ) : (
        waiting
      )}
    </p>
  );
}

const CARDS = [
  { bg: "#f3f3f8", color: "#12131c", text: SAMPLE },
  { bg: "#1d1f2a", color: "#f3f3f8", text: "github.com" },
  { bg: "#ff5733", color: "#fff", text: "#FF5733" },
  { bg: "#ffc54d", color: "#2a1d00", text: "Call the bank" },
];
const TIMES = [0, 0.22, 0.34, 0.86, 1];

/** Shows the move of each step, over and over. */
function Picture({ step }: { step: number }) {
  const still = useReducedMotion() ?? false;
  const loop = { duration: 4.5, times: TIMES, repeat: Infinity, repeatDelay: 0.3, ease: "easeInOut" as const };
  // Closed at the start and the end, open in between.
  const play = <T,>(closed: T, open: T) => (still ? { value: open } : { value: [closed, closed, open, open, closed] });
  const size = step === 0 ? { width: 330, height: 58, radius: 16 } : { width: 440, height: 134, radius: 24 };
  const pointer = step === 1 ? { left: [430, 300, 300, 300, 430], top: [170, 12, 12, 12, 170] } : { left: [430, 130, 130, 130, 430], top: [170, 84, 84, 84, 170] };
  const move = still ? { duration: 0 } : loop;
  return (
    <div className="on-dark relative h-[210px] shrink-0 overflow-hidden bg-denim" aria-hidden>
      <motion.div
        key={step}
        className="absolute top-0 left-1/2 -translate-x-1/2 overflow-hidden bg-black"
        initial={{ width: 130, height: 24, borderBottomLeftRadius: 9, borderBottomRightRadius: 9 }}
        animate={{
          width: play(130, size.width).value,
          height: play(24, size.height).value,
          borderBottomLeftRadius: play(9, size.radius).value,
          borderBottomRightRadius: play(9, size.radius).value,
        }}
        transition={move}
      >
        <motion.div className="absolute bottom-0 left-1/2 -translate-x-1/2" initial={{ opacity: 0 }} animate={{ opacity: play(0, 1).value }} transition={move} style={{ width: size.width }}>
          {step === 0 ? (
            <span className="flex h-[34px] items-center gap-2 px-5 pb-1 text-[13px] text-white">
              <CheckCircle className="size-4 shrink-0 text-brand" />
              <b className="font-semibold whitespace-nowrap">Text copied</b>
              <span className="truncate text-white/60">{SAMPLE}</span>
              <Stitch className="absolute inset-x-5 bottom-[5px] text-brand" />
            </span>
          ) : (
            <span className="flex gap-2.5 px-4 pb-4">
              {CARDS.map((c, i) => (
                <span
                  key={c.text}
                  className={`flex h-[88px] flex-1 items-start rounded-[10px] p-2.5 text-[13px] leading-[17px] font-semibold tracking-tight wrap-anywhere ${step === LAST && i === 0 ? "outline-2 outline-offset-2 outline-brand" : ""}`}
                  style={{ background: c.bg, color: c.color }}
                >
                  {c.text}
                </span>
              ))}
            </span>
          )}
        </motion.div>
      </motion.div>
      {step === LAST && (
        <span className="absolute bottom-6 left-1/2 flex h-8 w-[240px] -translate-x-1/2 items-center rounded-lg bg-white/12 px-3 text-[13px] text-white">
          <motion.span
            initial={{ opacity: 0, y: -26 }}
            animate={still ? { opacity: 1, y: 0 } : { opacity: [0, 0, 1, 1, 0], y: [-26, -26, 0, 0, 0] }}
            transition={still ? { duration: 0 } : { ...loop, times: [0, 0.46, 0.56, 0.93, 1] }}
          >
            {SAMPLE}
          </motion.span>
        </span>
      )}
      {step > 0 && !still && (
        <motion.svg key={`p${step}`} viewBox="0 0 16 20" className="absolute w-4 drop-shadow" initial={{ left: 430, top: 170 }} animate={pointer} transition={loop}>
          <path d="M1.5 1.2v14.6l3.7-3.3 2.4 5.6 2.5-1.1-2.4-5.4h5Z" fill="#fff" stroke="#12131c" strokeWidth="1.2" strokeLinejoin="round" />
        </motion.svg>
      )}
      <Stitch className="absolute inset-x-0 bottom-2 text-brand" />
    </div>
  );
}
