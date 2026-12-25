import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { useAppearance } from "../../lib/appearance";
import * as bus from "../../lib/bus";
import { onSettingsTab, subscribeAll } from "../../lib/events";
import { useLicense, useSettings } from "../../lib/hooks";
import type { Permissions } from "../../lib/types";
import { Clipboard, Command, Gear, IconTile, Info, Lock, NotchPanel, Pencil, Star } from "../../components/icons";
import AboutTab from "./AboutTab";
import CaptureTab from "./CaptureTab";
import ClipboardTab from "./ClipboardTab";
import GeneralTab from "./GeneralTab";
import NotchTab from "./NotchTab";
import PrivacyTab from "./PrivacyTab";
import ProTab from "./ProTab";
import ShortcutsTab from "./ShortcutsTab";

const TABS = [
  { id: "general", label: "General", icon: Gear, color: "#8E8E93" },
  { id: "notch", label: "Notch", icon: NotchPanel, color: "#1C1C1E" },
  { id: "clipboard", label: "Clipboard", icon: Clipboard, color: "#0A84FF" },
  { id: "capture", label: "Capture", icon: Pencil, color: "#F09A00" },
  { id: "privacy", label: "Privacy", icon: Lock, color: "#30A14E" },
  { id: "shortcuts", label: "Shortcuts", icon: Command, color: "#5E5CE6" },
  { id: "pro", label: "Pro", icon: Star, color: "#E0457B" },
  { id: "about", label: "About", icon: Info, color: "#8E8E93" },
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
  const current = TABS.find((t) => t.id === tab)!;

  return (
    <div className="flex h-full text-[#1d1d1f] dark:text-white/90">
      <nav className="flex w-[180px] shrink-0 flex-col gap-0.5 border-r border-black/[0.06] bg-black/[0.03] p-2 pt-4 dark:border-white/[0.06] dark:bg-white/[0.03]">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] ${
              tab === t.id ? "bg-[#0A84FF] text-white" : "hover:bg-black/[0.05] dark:hover:bg-white/[0.06]"
            }`}
          >
            <IconTile icon={t.icon} color={t.color} />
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
        <h1 className="mb-4 text-[22px] font-bold tracking-tight">{current.label}</h1>
        {tab === "general" && <GeneralTab {...props} />}
        {tab === "notch" && <NotchTab {...props} />}
        {tab === "clipboard" && <ClipboardTab {...props} perms={perms} />}
        {tab === "capture" && <CaptureTab {...props} />}
        {tab === "privacy" && <PrivacyTab {...props} />}
        {tab === "shortcuts" && <ShortcutsTab {...props} />}
        {tab === "pro" && <ProTab license={license} />}
        {tab === "about" && <AboutTab {...props} />}
      </main>
    </div>
  );
}
