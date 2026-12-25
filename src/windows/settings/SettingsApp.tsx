import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { useAppearance } from "../../lib/appearance";
import * as bus from "../../lib/bus";
import { onSettingsTab, subscribeAll } from "../../lib/events";
import { useLicense, useSettings } from "../../lib/hooks";
import type { Permissions } from "../../lib/types";
import { Logo } from "../../components/brand";
import { Clipboard, Command, Info, LockLine, NotchPanel, Pencil, Sliders, StarLine } from "../../components/icons";
import AboutTab from "./AboutTab";
import CaptureTab from "./CaptureTab";
import ClipboardTab from "./ClipboardTab";
import GeneralTab from "./GeneralTab";
import NotchTab from "./NotchTab";
import PrivacyTab from "./PrivacyTab";
import ProTab from "./ProTab";
import ShortcutsTab from "./ShortcutsTab";

const TABS = [
  { id: "general", label: "General", icon: Sliders, about: "How Notchboard starts, looks and gives feedback." },
  { id: "notch", label: "Notch", icon: NotchPanel, about: "How the panel opens and what it looks like." },
  { id: "clipboard", label: "Clipboard", icon: Clipboard, about: "What goes in your pocket, and for how long." },
  { id: "capture", label: "Capture", icon: Pencil, about: "Notes and tasks typed straight into the notch." },
  { id: "privacy", label: "Privacy", icon: LockLine, about: "What is hidden, cleared or never saved." },
  { id: "shortcuts", label: "Shortcuts", icon: Command, about: "Open, capture and pause from any app." },
  { id: "pro", label: "Pro", icon: StarLine, about: "Everything Notchboard can do." },
  { id: "about", label: "About", icon: Info, about: "Version, privacy and help." },
] as const;
type TabId = (typeof TABS)[number]["id"];

function tabFromHash(): TabId {
  const t = window.location.hash.split("/")[2] as TabId | undefined;
  return TABS.some((x) => x.id === t) ? (t as TabId) : "general";
}

export default function SettingsApp() {
  const { settings: s, update } = useSettings();
  const license = useLicense();
  useAppearance(s?.general.appearance);
  const [tab, setTab] = useState<TabId>(tabFromHash);
  const [perms, setPerms] = useState<Permissions | null>(null);
  const [asked, setAsked] = useState(false);

  useEffect(() => {
    const go = (t: unknown) => TABS.some((x) => x.id === t) && setTab(t as TabId);
    const off = bus.on("settings:goto", go);
    const unsub = subscribeAll([onSettingsTab(go)]);
    return () => {
      off();
      unsub();
    };
  }, []);

  // Permissions can change in System Settings while this window is open.
  useEffect(() => {
    const check = () => api.checkPermissions().then(setPerms);
    void check();
    const id = window.setInterval(check, 5000);
    window.addEventListener("focus", check);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", check);
    };
  }, []);

  if (!s) return null;
  const pro = license?.valid ?? false;
  const props = { s, update, pro };
  const pastes = s.history.enabled && (s.history.clickPastes || s.history.numberPaste || s.shortcuts.pasteLast !== "");
  const current = TABS.find((t) => t.id === tab)!;

  return (
    <div className="flex h-full text-[#1d1d1f] dark:text-white/90">
      <nav className="flex w-[180px] shrink-0 flex-col gap-0.5 border-r border-black/[0.06] bg-black/[0.03] p-2 pt-4 dark:border-white/[0.06] dark:bg-white/[0.03]">
        <div className="mb-3 flex items-center gap-2 px-2 text-[14px] font-semibold tracking-tight">
          <Logo className="size-6" />
          Notchboard
        </div>
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] ${
              tab === t.id ? "bg-white font-semibold shadow-[0_0_0_0.5px_rgba(28,34,74,0.14),0_1px_2px_rgba(28,34,74,0.08)] dark:bg-white/10 dark:shadow-none" : "hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
            }`}
          >
            <t.icon className={`size-4 shrink-0 ${tab === t.id ? "text-brand" : "opacity-65"}`} />
            {t.label}
            {t.id === "pro" && pro && <span className="ml-auto text-[10px] opacity-70">Active</span>}
          </button>
        ))}
        {s.state.paused && (
          <button
            onClick={() => void api.setPaused(false)}
            className="mt-auto rounded-md bg-amber-500/15 px-2.5 py-1.5 text-left text-[12px] text-amber-700 dark:text-amber-300"
          >
            Recording paused · Resume
          </button>
        )}
      </nav>
      <main className="min-w-0 flex-1 overflow-y-auto px-7 pt-5 pb-8">
        {pastes && perms && !perms.accessibility && (
          <div role="status" className="mb-5 flex items-center gap-4 rounded-xl bg-amber-500/15 px-3.5 py-2.5">
            <span className="min-w-0 flex-1">
              <b className="block text-[13px] font-semibold">Pasting is off</b>
              <span className="text-[12px] text-black/70 dark:text-white/70">
                {asked
                  ? "Switch on Notchboard under Accessibility. Already on? Switch it off and on again."
                  : "macOS needs your OK once. Until then, clicking a card only copies it."}
              </span>
            </span>
            <button
              className="btn btn-primary shrink-0"
              onClick={() => {
                setAsked(true);
                void api.requestAccessibility();
              }}
            >
              Turn it on
            </button>
          </div>
        )}
        <h1 className="text-[24px] leading-7 font-semibold tracking-tight">{current.label}</h1>
        <p className="mt-1 mb-6 text-[13px] text-black/60 dark:text-white/60">{current.about}</p>
        {tab === "general" && <GeneralTab {...props} />}
        {tab === "notch" && <NotchTab {...props} />}
        {tab === "clipboard" && <ClipboardTab {...props} />}
        {tab === "capture" && <CaptureTab {...props} />}
        {tab === "privacy" && <PrivacyTab {...props} />}
        {tab === "shortcuts" && <ShortcutsTab {...props} />}
        {tab === "pro" && <ProTab license={license} />}
        {tab === "about" && <AboutTab />}
      </main>
    </div>
  );
}
